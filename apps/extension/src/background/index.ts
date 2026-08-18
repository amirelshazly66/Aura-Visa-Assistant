import { AccountSession, type AccountSessionOptions } from './account';
import { BridgeManager } from './bridge';
import { storageGet, storageSet } from '../common/storage';
import type { Envelope, ResponsePayload } from '@aura/validation';
import { errResponse, okResponse } from '@aura/validation';
import type {
  BackgroundToPanel,
  ContentPing,
  ContentToBackground,
  PanelSnapshot,
  PanelToBackground,
} from '../common/messages';
import type {
  AccountStatus,
  AvailabilityResult,
  DiagnosticsReport,
  PreflightReport,
} from '@aura/shared-types';
import { simpleStatusFrom } from '@aura/shared-types';
import { ADAPTER_VERSION } from '@aura/almaviva-adapter';
import { ALMAVIVA_DEFAULT_CONFIG } from '@aura/selector-config';
import { buildPanelSnapshot } from './snapshot';

/**
 * Manifest V3 service worker.
 * Owns: IPC to desktop, message routing, safe state persistence,
 * lifecycle, commands, notifications.
 * Scheduling is owned by the DESKTOP, never here.
 */

let installationId = '';
let label = '';
let bridge: BridgeManager;
let session: AccountSession;
let startedAt = Date.now();

let lastProtocolEvent = '';
let lastProtocolEventAt = '';
let lastErrorCode = '';
let lastContentMessageAt = '';
let lastState = '';
let lastStateChangeAt = '';
let lastOperation = '';
let lastError = '';
let lastAvailabilityAt = '';

const nowIso = (): string => new Date().toISOString();

const ensureInstallationId = async (): Promise<string> => {
  const stored = await storageGet(['aura.installationId']);
  const existing = stored['aura.installationId'];
  if (typeof existing === 'string' && existing.length >= 8) return existing;
  const fresh = crypto.randomUUID();
  await storageSet({ 'aura.installationId': fresh });
  return fresh;
};

const noteProtocolEvent = (kind: string): void => {
  lastProtocolEvent = kind;
  lastProtocolEventAt = nowIso();
};

const noteError = (code: string, message: string): void => {
  lastErrorCode = code;
  lastError = message;
  emitLog('error', `${code}: ${message}`);
};

const buildSnapshot = (): PanelSnapshot => {
  const s = session.engine.getState();
  return buildPanelSnapshot({
    bridgeConnected: bridge.isConnected(),
    awaitingPairingCode: bridge.awaitingPairingCode,
    installationId,
    accountId: session.accountId,
    bound: installationId.length > 0,
    lastProtocolEvent,
    lastProtocolEventAt,
    lastErrorCode,
    detection: session.lastDetection,
    route: session.route,
    contentScriptActive: lastContentMessageAt.length > 0,
    lastContentMessageAt,
    label: session.getLabel(),
    center: session.center,
    visaType: session.visaType,
    humanGate: s.humanGate,
    workflowState: s.state,
    lastState,
    lastOperation,
    lastResult: s.lastResult,
    lastError,
    lastStateChangeAt,
    availabilityCheckedAt: lastAvailabilityAt,
    diagnosticsEnabled: __SITE_DIAGNOSTICS__,
    adapterVersion: ADAPTER_VERSION,
    configVersion: ALMAVIVA_DEFAULT_CONFIG.configVersion,
    swStartedAt: new Date(startedAt).toISOString(),
  });
};

const pushPanelState = (): void => {
  try {
    void chrome.runtime.sendMessage({ type: 'panel_state', snapshot: buildSnapshot() } satisfies BackgroundToPanel);
  } catch {
    // no panel open
  }
};

const emitStatus = (status: AccountStatus): void => {
  const payload: Record<string, unknown> = { status };
  if (session.lastDetection) payload.detection = session.lastDetection;
  void bridge.send('state_changed', payload).catch(() => undefined);
  pushPanelState();
};

const emitHuman = (gate: Parameters<AccountSessionOptions['onHumanRequired']>[0], message: string): void => {
  void bridge.send('human_required', { gate, message }).catch(() => undefined);
  pushPanelState();
};

const emitWarning = (severity: 'info' | 'warning' | 'critical', code: string, message: string): void => {
  void bridge.send('warning', { severity, code, message }).catch(() => undefined);
  pushPanelState();
};

const emitLog = (level: 'debug' | 'info' | 'warning' | 'error', message: string): void => {
  void bridge.send('log', { level, message }).catch(() => undefined);
};

const emitAvailability = (result: AvailabilityResult, attemptId?: string): void => {
  void bridge
    .send('availability_result', { accountId: session.accountId, result, attemptId })
    .catch(() => undefined);
  lastAvailabilityAt = nowIso();
  pushPanelState();
  if (result.status === 'slots_available') {
    try {
      void chrome.notifications.create(`aura-slot-${Date.now()}`, {
        type: 'basic',
        iconUrl: 'icons/icon128.png',
        title: 'تم العثور على موعد متاح',
        message: `${session.getLabel()} — ${session.center}`,
      });
    } catch {
      // notifications unavailable
    }
  }
};

/* ---- routing content-script messages ---- */

let sessionReady = false;

const onContentMessage = (message: ContentToBackground, sender: chrome.runtime.MessageSender): void => {
  lastContentMessageAt = nowIso();
  if (!sessionReady) return; // SW still booting; the tab re-reports via sw_ready
  switch (message.type) {
    case 'content_ready':
      pushPanelState();
      break;
    case 'page_detected':
      session.onDetection(message.detection, sender.tab?.id);
      break;
    case 'availability_result':
      session.onCheckCompleted(message.result, message.attemptId);
      break;
    case 'check_completed': {
      session.onCheckCompleted(message.result, message.attemptId);
      const pending = pendingChecks.get(message.attemptId ?? '');
      if (pending) {
        pendingChecks.delete(message.attemptId ?? '');
        const payload: ResponsePayload = message.ok
          ? okResponse({ result: message.result, attemptId: message.attemptId })
          : errResponse('CHECK_FAILED', 'لم يتم تنفيذ الفحص');
        void bridge.sendResponse(pending, payload);
      }
      break;
    }
    case 'prepared': {
      session.onPrepared(message.filled);
      const payload: ResponsePayload = message.ok
        ? okResponse({ filled: message.filled })
        : errResponse('PREPARE_FAILED', 'لا يمكن التجهيز في هذه الصفحة');
      if (pendingPrepares.length > 0) {
        const reqId = pendingPrepares.shift()!;
        void bridge.sendResponse(reqId, payload);
      }
      break;
    }
    case 'focused': {
      if (pendingFocuses.length > 0) {
        const reqId = pendingFocuses.shift()!;
        void bridge.sendResponse(reqId, okResponse({ ok: message.ok }));
      }
      break;
    }
    case 'diag_report':
      emitLog('debug', `diagnostics captured (${message.report.route})`);
      break;
    case 'log':
      emitLog(message.level, message.message);
      break;
  }
};

const pendingChecks = new Map<string, string>();
const pendingPrepares: string[] = [];
const pendingFocuses: string[] = [];

const sendToTab = (message: import('../common/messages').BackgroundToContent): Promise<unknown> => {
  const tabId = session.tabId;
  if (tabId === null || tabId === undefined) return Promise.resolve(null);
  return chrome.tabs.sendMessage(tabId, message).catch(() => null);
};

/** Broadcast to every tab (content scripts on non-matching origins reject silently). */
const broadcastToContent = async (message: import('../common/messages').BackgroundToContent): Promise<void> => {
  const tabs = await chrome.tabs.query({}).catch(() => []);
  for (const tab of tabs) {
    if (!tab.id) continue;
    void chrome.tabs.sendMessage(tab.id, message).catch(() => undefined);
  }
};

/** Probe the content script directly (heartbeat + live page data). */
const pingContent = async (): Promise<ContentPing | null> => {
  const res = await sendToTab({ type: 'get_diag' });
  if (!res || typeof res !== 'object' || !('report' in res)) return null;
  const report = (res as { report: DiagnosticsReport }).report;
  return {
    ok: true,
    host: report.host || new URL(report.urlPath, 'http://x').host,
    urlPath: report.urlPath,
    route: report.route,
    state: report.detectedState,
    explanation: report.explanation,
  };
};

/* ---- preflight (فحص الجاهزية) ---- */

/** Hosts the single-account journey runs on (dev simulator + target site). */
const SUPPORTED_HOSTS = ['127.0.0.1', 'localhost', 'egy.almavisa-visa.it'];

/** True when the engine state proves the user is NOT signed in (or no page). */
const isSignedOutState = (state: string): boolean =>
  state === 'SIGNED_OUT' ||
  state === 'OUTSIDE_TARGET_SITE' ||
  state === 'UNKNOWN_PAGE' ||
  state === 'NETWORK_ERROR';

/** Protective states: preflight must NOT force-refresh (never self-resume). */
const PROTECTIVE_STATES = [
  'STOPPED',
  'RATE_LIMITED',
  'SECURITY_WARNING',
  'UNKNOWN_PAGE',
  'CAPTCHA_HANDOFF',
  'PAYMENT_HANDOFF',
  'SESSION_EXPIRED',
];

/** Build a fresh preflight report from live signals. Never guesses. */
const runPreflight = async (): Promise<PreflightReport> => {
  const checkedAt = nowIso();
  const connected = bridge.isConnected();
  const before = session.engine.getState();
  // Force a fresh detection so the report reflects the live page - UNLESS the
  // engine is in a protective state, where a refresh would re-adopt the page
  // and silently undo an operator STOP.
  if (!PROTECTIVE_STATES.includes(before.state)) {
    sendToTab({ type: 'command', command: 'refresh_state' });
    await new Promise((r) => setTimeout(r, 900));
  }
  const ping = await pingContent();
  const s = session.engine.getState();
  const status = session.getStatus();
  const host = ping?.host ?? '';
  const hostOk = SUPPORTED_HOSTS.some((h) => host === h || host.startsWith(`${h}:`));
  const pageAccessible = ping !== null;
  const pageKnown = ping !== null && ping.route.length > 0 && ping.state !== 'UNKNOWN_PAGE';
  const signedIn = !isSignedOutState(s.state);

  const items: PreflightReport['items'] = [
    { id: 'backend', labelAr: 'تطبيق سطح المكتب يعمل', ok: connected },
    { id: 'extension', labelAr: 'الامتداد نشط في المتصفح', ok: true },
    { id: 'page', labelAr: 'صفحة المتصفح متاحة للفحص', ok: pageAccessible },
    { id: 'host', labelAr: 'الموقع المفتوح هو الموقع المستهدف', ok: hostOk, detail: host || undefined },
    {
      id: 'auth',
      labelAr: 'مسجل الدخول إلى الموقع',
      ok: signedIn,
      detail: signedIn ? undefined : 'يحتاج تسجيل دخول',
    },
    {
      id: 'page-known',
      labelAr: 'الصفحة الحالية معروفة للنظام',
      ok: pageKnown,
      detail: pageKnown ? ping.route : 'تعذر التعرف على الصفحة',
    },
    {
      id: 'human',
      labelAr: 'لا يوجد إجراء بشري مطلوب',
      ok: s.humanGate === 'none',
      detail: s.humanGate === 'none' ? undefined : 'مطلوب تدخل بشري',
    },
    {
      id: 'ready',
      labelAr: 'الحساب في مرحلة فحص المواعيد',
      ok: s.state === 'READY_FOR_AVAILABILITY',
      detail: s.state === 'READY_FOR_AVAILABILITY' ? undefined : 'ليس في صفحة المواعيد بعد',
    },
  ];

  return {
    checkedAt,
    eligible: items.every((i) => i.ok),
    items,
    workflowState: s.state,
    loginState: status.loginState,
    humanGate: s.humanGate,
    route: ping?.route ?? '',
    host,
    simpleStatus: simpleStatusFrom({
      connected,
      workflowState: s.state,
      humanGate: s.humanGate,
      loginState: status.loginState,
    }),
  };
};

/* ---- routing desktop commands ---- */

const handleCommand = async (env: Envelope): Promise<void> => {
  noteProtocolEvent(env.kind);
  const respond = (payload: ResponsePayload): Promise<void> => bridge.sendResponse(env.requestId, payload);

  switch (env.kind) {
    case 'ping':
      await respond(okResponse({ ts: new Date().toISOString() }));
      return;
    case 'get_state':
      await respond(okResponse({ status: session.getStatus() }));
      return;
    case 'refresh_state':
      sendToTab({ type: 'command', command: 'refresh_state' });
      await new Promise((r) => setTimeout(r, 700));
      await respond(okResponse({ status: session.engine.getState() }));
      return;
    case 'preflight':
      await respond(okResponse({ report: await runPreflight() }));
      return;
    case 'prepare': {
      const payload = (env.payload ?? {}) as Record<string, unknown>;
      if (session.engine.getState().state === 'STOPPED' || session.engine.getState().state === 'UNKNOWN_PAGE') {
        noteError('NOT_PREPARABLE', 'الحالة الحالية لا تسمح بالتجهيز');
        await respond(errResponse('NOT_PREPARABLE', 'الحالة الحالية لا تسمح بالتجهيز'));
        return;
      }
      pendingPrepares.push(env.requestId ?? '');
      sendToTab({ type: 'command', command: 'prepare', payload });
      return;
    }
    case 'check_once': {
      const attemptId = ((env.payload as { attemptId?: string } | undefined)?.attemptId) ?? '';
      const decision = session.engine.beginCheck();
      if (!decision.allowed) {
        const code = `CHECK_BLOCKED_${(decision.reason ?? 'UNKNOWN').toUpperCase()}`;
        noteError(code, 'الفحص غير مسموح حاليًا');
        await respond(errResponse(code, 'الفحص غير مسموح حاليًا'));
        return;
      }
      pendingChecks.set(attemptId, env.requestId ?? '');
      sendToTab({ type: 'command', command: 'check_once', attemptId });
      return;
    }
    case 'stop':
      session.stop();
      sendToTab({ type: 'command', command: 'stop' });
      await respond(okResponse({ ok: true }));
      return;
    case 'focus_page':
      pendingFocuses.push(env.requestId ?? '');
      sendToTab({ type: 'command', command: 'focus_page' });
      return;
    case 'set_label': {
      const payload = env.payload as { label: string };
      session.setLabel(payload.label);
      await respond(okResponse({ label: payload.label }));
      pushPanelState();
      return;
    }
    default:
      noteError('UNKNOWN_COMMAND', `أمر غير معروف: ${env.kind}`);
      await respond(errResponse('UNKNOWN_COMMAND', `أمر غير معروف: ${env.kind}`));
  }
};

/* ---- routing side panel messages ---- */

const onPanelMessage = (message: PanelToBackground): void => {
  switch (message.type) {
    case 'panel_get_state':
      pushPanelState();
      break;
    case 'panel_command':
      switch (message.command) {
        case 'check_once':
          sendToTab({ type: 'command', command: 'check_once' });
          break;
        case 'prepare':
          sendToTab({ type: 'command', command: 'prepare' });
          break;
        case 'stop':
          session.stop();
          sendToTab({ type: 'command', command: 'stop' });
          break;
        case 'refresh_state':
          sendToTab({ type: 'command', command: 'refresh_state' });
          break;
        case 'focus_page':
          sendToTab({ type: 'command', command: 'focus_page' });
          break;
        case 'preflight':
          void (async () => {
            const report = await runPreflight();
            try {
              void chrome.runtime.sendMessage({ type: 'panel_preflight', report } satisfies BackgroundToPanel);
            } catch {
              // panel closed
            }
          })();
          break;
      }
      break;
    case 'panel_set_label':
      session.setLabel(message.label);
      break;
    case 'panel_set_bridge_url':
      void storageSet({ 'aura.bridge.url': message.url });
      break;
    case 'panel_submit_pairing_code':
      bridge.submitPairingCode(message.code);
      break;
    case 'panel_get_diag': {
      void (async () => {
        const ping = await pingContent();
        const report = ping ? (await sendToTab({ type: 'get_diag' }) as { report: DiagnosticsReport } | null)?.report ?? null : null;
        try {
          void chrome.runtime.sendMessage({ type: 'panel_diag', report } satisfies BackgroundToPanel);
        } catch {
          // panel closed
        }
      })();
      break;
    }
  }
};

/* ---- boot ---- */

chrome.runtime.onMessage.addListener((message: unknown, sender: chrome.runtime.MessageSender) => {
  if (!message || typeof message !== 'object') return;
  const msg = message as Record<string, unknown>;
  if (typeof msg.type !== 'string') return;

  if (msg.type.startsWith('panel_')) {
    onPanelMessage(msg as unknown as PanelToBackground);
    return;
  }
  if (['page_detected', 'availability_result', 'check_completed', 'prepared', 'focused', 'diag_report', 'content_ready', 'log'].includes(msg.type)) {
    onContentMessage(msg as unknown as ContentToBackground, sender);
    return;
  }
  if (msg.type === 'get_diag') {
    // handled by content script directly
  }
});

const registerSidePanelAction = (): void => {
  try {
    void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  } catch (e) {
    emitLog('warning', `side panel action unavailable: ${String(e)}`);
  }
};

const boot = async (): Promise<void> => {
  installationId = await ensureInstallationId();
  const stored = await storageGet(['aura.label']);
  label = typeof stored['aura.label'] === 'string' ? stored['aura.label'] : 'حساب بدون تسمية';

  const accountId = `acc-${installationId.slice(0, 8)}`;

  session = new AccountSession(
    installationId,
    accountId,
    'القاهرة',
    'tourism-c',
    {
      installationId,
      accountId,
      center: 'القاهرة',
      visaType: 'tourism-c',
      onStatusChange: (status) => {
        lastState = status.workflowState;
        lastStateChangeAt = nowIso();
        emitStatus(status);
      },
      onHumanRequired: emitHuman,
      onWarning: emitWarning,
      onLog: emitLog,
      onAvailability: emitAvailability,
    },
    label,
  );

  bridge = new BridgeManager({
    installationId,
    label: () => session.getLabel(),
    onCommand: (env) => handleCommand(env),
    onConnectionChange: (connected) => {
      if (connected) noteProtocolEvent('connected');
      else noteError('BRIDGE_DISCONNECTED', 'انقطع الاتصال بسطح المكتب');
      pushPanelState();
    },
    onPairingCodeRequest: () => pushPanelState(),
    onStateRequested: () => {
      emitStatus(session.getStatus());
    },
  });

  await session.initialize();
  sessionReady = true;
  try {
    await bridge.ensureConnected();
  } catch (e) {
    noteError('BRIDGE_CONNECT_FAILED', String(e));
  }
  registerSidePanelAction();
  emitLog('info', `service worker started (${installationId.slice(0, 8)})`);
  pushPanelState();
  // content scripts that sent messages during boot re-report their pages now.
  // Repeated broadcasts are harmless (content dedups identical detections) and
  // cover content scripts that are still being injected while we boot.
  const announceReady = (delayMs: number): void => {
    setTimeout(() => void broadcastToContent({ type: 'sw_ready' }), delayMs);
  };
  void broadcastToContent({ type: 'sw_ready' });
  announceReady(2000);
  announceReady(5000);
  announceReady(10000);
};

void boot();

chrome.runtime.onStartup.addListener(() => void boot());
chrome.runtime.onInstalled.addListener(() => {
  registerSidePanelAction();
  void boot();
});

// wake on alarms not used - scheduling belongs to the desktop.