import { AlmavivaSiteAdapter, queryBySpec, fillField } from '@aura/almaviva-adapter';
import { ALMAVIVA_DEFAULT_CONFIG } from '@aura/selector-config';
import type { AvailabilityResult, DiagnosticsReport, PageDetection } from '@aura/shared-types';
import type { BackgroundToContent, ContentToBackground } from '../common/messages';

/**
 * Content script.
 * - detects the current page state (rehydration on every start)
 * - watches DOM mutations with a debounced detector
 * - executes operator commands against the visible UI only
 * - never touches credentials / OTP / CAPTCHA / payments
 */

const adapter = new AlmavivaSiteAdapter(ALMAVIVA_DEFAULT_CONFIG);

// Diagnostics hook (also used by the Playwright E2E suite).
(globalThis as Record<string, unknown>).__AURA_ADAPTER__ = adapter;

const sendToBackground = (message: ContentToBackground): void => {
  void chrome.runtime.sendMessage(message);
};

const currentUrl = (): URL => new URL(window.location.href);

const detect = (): PageDetection => {
  const url = currentUrl();
  let detection: PageDetection;
  try {
    detection = adapter.detectPage(document, url);
  } catch {
    detection = {
      urlPath: url.pathname,
      route: '',
      state: 'NETWORK_ERROR',
      signatures: ['detector-crash'],
      confidence: 'low',
    };
  }
  if (__SITE_DIAGNOSTICS__) {
    sendToBackground({
      type: 'diag_report',
      report: collectDiag(detection),
    });
  }
  return detection;
};

const collectDiag = (detection: PageDetection): DiagnosticsReport => {
  try {
    return adapter.collectDiagnostics(document, currentUrl(), detection);
  } catch {
    return {
      capturedAt: new Date().toISOString(),
      urlPath: window.location.pathname,
      host: window.location.host,
      pageTitle: document.title,
      route: detection.route,
      detectedState: detection.state,
      confidence: detection.confidence,
      explanation: detection.explanation,
      adapterVersion: 'unknown',
      configVersion: 0,
      forms: [],
      buttons: [],
      labels: [],
      roles: [],
      dataMarkers: [],
    };
  }
};

let lastReported = '';

const reportDetection = (cause: 'mutation' | 'rehydration' | 'navigation' | 'command'): void => {
  const detection = detect();
  const key = JSON.stringify([detection.route, detection.state, detection.signatures]);
  if (key === lastReported && cause !== 'command') return;
  lastReported = key;
  sendToBackground({ type: 'page_detected', detection });
};

/* ---- MutationObserver with debounce (no heavy permanent polling) ---- */

let debounceTimer: ReturnType<typeof setTimeout> | null = null;

const observer = new MutationObserver(() => {
  if (debounceTimer) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    reportDetection('mutation');
  }, 500);
});

function startObserving(): void {
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
  });
}

/* ---- command execution (visible UI only) ---- */

const runCheckOnce = async (attemptId?: string): Promise<void> => {
  const detection = detect();
  if (detection.state !== 'READY_FOR_AVAILABILITY') {
    sendToBackground({
      type: 'check_completed',
      ok: false,
      result: null,
      attemptId,
    });
    return;
  }
  const pageConfig = ALMAVIVA_DEFAULT_CONFIG.pages.find((p) => p.route === 'availability');
  const button = pageConfig?.elements?.checkAvailabilityButton
    ? queryBySpec(document.body, pageConfig.elements.checkAvailabilityButton)
    : null;
  if (!button) {
    sendToBackground({ type: 'check_completed', ok: false, result: null, attemptId });
    return;
  }
  const clickable = button instanceof HTMLElement ? button : null;
  if (!clickable) {
    sendToBackground({ type: 'check_completed', ok: false, result: null, attemptId });
    return;
  }
  clickable.click();
  // wait for DOM updates from the site (finite, short)
  const result = await waitForAvailability(6000);
  sendToBackground({ type: 'check_completed', ok: result !== null, result, attemptId });
};

const waitForAvailability = (timeoutMs: number): Promise<AvailabilityResult | null> =>
  new Promise((resolve) => {
    const started = Date.now();
    const probe = (): void => {
      const result = adapter.parseAvailability(document);
      if (result || Date.now() - started > timeoutMs) {
        resolve(result);
        return;
      }
      setTimeout(probe, 400);
    };
    probe();
  });

const runPrepare = async (payload: Record<string, unknown>): Promise<void> => {
  const filled: string[] = [];
  const detection = detect();
  const pageConfig = ALMAVIVA_DEFAULT_CONFIG.pages.find((p) => p.route === detection.route);
  if (!pageConfig) {
    sendToBackground({ type: 'prepared', ok: false, filled });
    return;
  }
  // Non-sensitive booking parameters only, and only when the operator
  // explicitly requested PREPARE with values.
  const fieldMap: Record<string, string> = {
    visaType: 'visaTypeSelect',
    center: 'centerSelect',
    schedule: 'scheduleField',
  };
  for (const [key, elementName] of Object.entries(fieldMap)) {
    const value = payload[key];
    const spec = pageConfig.elements?.[elementName];
    if (typeof value !== 'string' || !value || !spec) continue;
    if (filled.includes(elementName)) continue;
    if (fillField(document, spec, value)) {
      filled.push(elementName);
    }
  }
  sendToBackground({ type: 'prepared', ok: filled.length > 0, filled });
};

const runFocus = (): void => {
  window.focus();
  const detection = detect();
  // highlight the element the operator must act on, when safe
  const gateElement = findGateElement(detection);
  if (gateElement) {
    gateElement.scrollIntoView({ block: 'center' });
    (gateElement as HTMLElement).style.outline = '3px solid #ff9800';
  }
  sendToBackground({ type: 'focused', ok: true });
};

function findGateElement(detection: PageDetection): Element | null {
  const route = detection.route;
  const pages = ALMAVIVA_DEFAULT_CONFIG.pages;
  const page = pages.find((p) => p.route === route);
  if (!page) return null;
  const candidates = [
    page.elements?.documentInput,
    page.elements?.termsCheckbox,
    page.elements?.otpInput,
  ].filter(Boolean);
  for (const spec of candidates) {
    const el = queryBySpec(document.body, spec!);
    if (el) return el;
  }
  return null;
}

const runStop = (): void => {
  // automation is already command-driven; STOP just reports through the engine
  sendToBackground({ type: 'log', level: 'info', message: 'stop requested' });
};

/* ---- message listener (background -> content) ---- */

chrome.runtime.onMessage.addListener((message: BackgroundToContent, _sender, sendResponse) => {
  if (!message || typeof message !== 'object' || !('type' in message)) return;
  switch (message.type) {
    case 'command':
      switch (message.command) {
        case 'check_once':
          void runCheckOnce(message.attemptId);
          break;
        case 'prepare':
          void runPrepare(message.payload ?? {});
          break;
        case 'focus_page':
          runFocus();
          break;
        case 'stop':
          runStop();
          break;
        case 'refresh_state':
          reportDetection('command');
          break;
      }
      break;
    case 'get_diag':
      sendResponse({ report: collectDiag(detect()) });
      break;
    case 'sw_ready':
      // SW finished booting: re-report the page (the previous report may have
      // been dropped while the SW was still booting). Force past the dedup.
      lastReported = '';
      reportDetection('rehydration');
      break;
  }
  return undefined;
});

/* ---- boot: rehydrate + observe ---- */

reportDetection('rehydration');
startObserving();

// announce this content-script instance to the service worker (heartbeat)
sendToBackground({
  type: 'content_ready',
  host: window.location.host,
  urlPath: window.location.pathname + window.location.search,
});

// navigation within SPA or full reloads
window.addEventListener('popstate', () => reportDetection('navigation'));
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') reportDetection('navigation');
});