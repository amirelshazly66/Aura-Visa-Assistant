import { WorkflowEngine } from '@aura/workflow-engine';
import type {
  AccountStatus,
  AvailabilityResult,
  HumanGate,
  PageDetection,
  VisaType,
} from '@aura/shared-types';
import type { ContentToBackground } from '../common/messages';
import { storageGet, storageSet, type StoredStatus } from '../common/storage';

export const HUMAN_MESSAGES: Record<Exclude<HumanGate, 'none'>, string> = {
  login: 'يرجى تسجيل الدخول.',
  otp: 'يرجى إدخال رمز OTP.',
  terms: 'يرجى الموافقة على الشروط.',
  document_upload: 'يرجى رفع المستند المطلوب.',
  captcha: 'ظهر تحقق CAPTCHA — أكمل الخطوة يدويًا.',
  payment: 'الدفع يتم يدويًا — أكمل خطوة الدفع.',
};

export interface AccountSessionOptions {
  installationId: string;
  accountId: string;
  center: string;
  visaType: VisaType;
  onStatusChange: (status: AccountStatus) => void;
  onHumanRequired: (gate: HumanGate, message: string) => void;
  onWarning: (severity: 'info' | 'warning' | 'critical', code: string, message: string) => void;
  onLog: (level: 'debug' | 'info' | 'warning' | 'error', message: string) => void;
  onAvailability?: (result: AvailabilityResult, attemptId?: string) => void;
}

/**
 * Per-account state held by the service worker.
 * Persists safe state to chrome.storage so a SW restart rehydrates.
 */
export class AccountSession {
  readonly engine = new WorkflowEngine({ maxChecksPerMinute: 4 });
  tabId: number | null = null;
  route = '';
  lastDetection: PageDetection | null = null;
  private label: string;
  private lastOperation: string | undefined;
  private lastResultAt: string | undefined;
  private lastResult: AvailabilityResult | undefined;
  private lastGate: HumanGate = 'none';
  private lastState = '';

  constructor(
    readonly installationId: string,
    readonly accountId: string,
    readonly center: string,
    readonly visaType: VisaType,
    private readonly events: AccountSessionOptions,
    initialLabel: string,
  ) {
    this.label = initialLabel;
  }

  async initialize(): Promise<void> {
    const stored = await storageGet(['aura.status']);
    const status = stored['aura.status'];
    if (status) {
      this.label = status.label || this.label;
      this.route = status.route ?? '';
      this.lastOperation = status.lastOperation;
      this.lastResultAt = status.lastResultAt;
      // engine state rehydrates from the next page detection
    }
  }

  setLabel(label: string): void {
    this.label = label;
    void storageSet({ 'aura.label': label });
    this.emitStatus('set_label');
  }

  getLabel(): string {
    return this.label;
  }

  onDetection(detection: PageDetection, senderTabId: number | undefined): void {
    this.tabId = senderTabId ?? this.tabId;
    this.lastDetection = detection;
    this.route = detection.route;
    const snapshot = this.engine.onPageDetected(detection);
    this.persist();
    this.emitStatus('detection');

    if (snapshot.state !== this.lastState) {
      this.lastState = snapshot.state;
      if (snapshot.state === 'RATE_LIMITED') {
        this.events.onWarning('critical', 'RATE_LIMIT', 'محاولات كثيرة — أوقفنا الفحص الآلي');
      } else if (snapshot.state === 'SECURITY_WARNING') {
        this.events.onWarning('critical', 'SECURITY_CHALLENGE', 'تحقق أمني — أوقفنا الفحص الآلي');
      }
    }

    const gate = this.effectiveGate(snapshot.state, detection.humanGate);
    if (gate !== this.lastGate) {
      this.lastGate = gate;
      if (gate !== 'none') {
        this.events.onHumanRequired(gate, HUMAN_MESSAGES[gate]);
      }
    }
  }

  private effectiveGate(state: string, hint?: HumanGate): HumanGate {
    if (hint && hint !== 'none') return hint;
    switch (state) {
      case 'SIGNED_OUT':
        return 'login';
      case 'NEEDS_TERMS_ACCEPTANCE':
        return 'terms';
      case 'NEEDS_DOCUMENT_UPLOAD':
        return 'document_upload';
      case 'CAPTCHA_HANDOFF':
        return 'captcha';
      case 'PAYMENT_HANDOFF':
        return 'payment';
      default:
        return 'none';
    }
  }

  /** Process check completion from the content script. */
  onCheckCompleted(result: AvailabilityResult | null, attemptId?: string): void {
    this.engine.endCheck();
    this.lastOperation = 'check_once';
    if (result) {
      this.engine.dispatch({ type: 'AVAILABILITY_RESULT', result });
      this.lastResult = result;
      this.lastResultAt = new Date().toISOString();
      this.events.onStatusChange(this.buildStatus('check'));
      this.events.onAvailability?.(result, attemptId);
      if (result.status === 'slots_available') {
        this.events.onWarning('info', 'AVAILABILITY_FOUND', 'تم العثور على موعد متاح');
      }
    }
    this.persist();
    this.emitStatus('check');
  }

  onPrepared(filled: string[]): void {
    this.lastOperation = 'prepare';
    this.persist();
    this.events.onLog('info', `prepare filled ${filled.length} fields`);
    this.emitStatus('prepare');
  }

  stop(): void {
    this.engine.stop();
    this.lastOperation = 'stop';
    this.persist();
    this.emitStatus('stop');
  }

  emitStatus(cause: string): void {
    void cause;
    this.events.onStatusChange(this.buildStatus('change'));
  }

  /** Public snapshot for commands and the side panel. */
  getStatus(): AccountStatus {
    return this.buildStatus('get_state');
  }

  private buildStatus(cause: string): AccountStatus {
    const s = this.engine.getState();
    return {
      accountId: this.accountId,
      label: this.label,
      profileId: `profile-${this.accountId}`,
      visaType: this.visaType,
      center: this.center,
      connected: true,
      profileState: 'BROWSER_OPEN',
      loginState: s.state === 'SIGNED_OUT' ? 'signed_out' : s.state === 'AUTHENTICATED' || s.state === 'STOPPED' ? 'signed_in' : 'unknown',
      workflowState: s.state,
      humanGate: this.effectiveGate(s.state, this.lastDetection?.humanGate),
      lastCheckAt: this.lastResultAt,
      lastResult: this.lastResult,
      warnings:
        s.state === 'RATE_LIMITED'
          ? [{ severity: 'critical', code: 'RATE_LIMITED', message: 'تم إيقاف الفحوصات تلقائيًا', detectedAt: s.updatedAt }]
          : s.state === 'SECURITY_WARNING'
            ? [{ severity: 'critical', code: 'SECURITY_WARNING', message: 'إيقاف عام — مطلوب تدخل بشري', detectedAt: s.updatedAt }]
            : [],
      updatedAt: s.updatedAt,
    };
  }

  private persist(): void {
    const s = this.engine.getState();
    const stored: StoredStatus = {
      label: this.label,
      loginState: this.buildStatus('persist').loginState,
      workflowState: s.state,
      humanGate: this.effectiveGate(s.state, this.lastDetection?.humanGate),
      route: this.route,
      updatedAt: s.updatedAt,
      lastOperation: this.lastOperation,
      lastResultAt: this.lastResultAt,
    };
    void storageSet({ 'aura.status': stored });
  }
}