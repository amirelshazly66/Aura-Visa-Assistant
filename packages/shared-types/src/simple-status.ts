/**
 * Phase 1 single-account MVP: simple operator-facing statuses.
 *
 * Maps raw workflow states + connection/login/human-gate signals into one of a
 * handful of human meanings that the operator can act on. These are the ONLY
 * statuses shown as the headline status anywhere in the operator UI.
 *
 * Deliberately coarse: "جاهز لفحص المواعيد" (ready) requires more than being
 * logged in - the account must genuinely be on the availability page with no
 * human action pending (spec: logged in alone is NOT ready).
 */

export type SimpleStatus =
  | 'disconnected'
  | 'needs_login'
  | 'needs_otp'
  | 'needs_human'
  | 'preparing'
  | 'ready'
  | 'checking'
  | 'no_slots'
  | 'slots_available'
  | 'stopped'
  | 'error';

export const SIMPLE_STATUS_AR: Record<SimpleStatus, string> = {
  disconnected: 'غير متصل',
  needs_login: 'يحتاج تسجيل دخول',
  needs_otp: 'يحتاج رمز OTP',
  needs_human: 'يحتاج تدخل',
  preparing: 'جاري التجهيز',
  ready: 'جاهز لفحص المواعيد',
  checking: 'جاري الفحص',
  no_slots: 'لا توجد مواعيد',
  slots_available: 'تم العثور على موعد',
  stopped: 'توقف للحماية',
  error: 'حدث خطأ',
};

export type SimpleStatusTone = 'ok' | 'warn' | 'crit' | 'neutral';

/** Visual tone per status (shared by extension panel + control center). */
export const SIMPLE_STATUS_TONE: Record<SimpleStatus, SimpleStatusTone> = {
  disconnected: 'crit',
  needs_login: 'warn',
  needs_otp: 'warn',
  needs_human: 'warn',
  preparing: 'neutral',
  ready: 'ok',
  checking: 'neutral',
  no_slots: 'warn',
  slots_available: 'ok',
  stopped: 'crit',
  error: 'crit',
};

export interface SimpleStatusInput {
  connected: boolean;
  workflowState: string;
  humanGate?: string;
  loginState?: string;
}

/** Map raw signals to the simple operator status. Pure, no I/O. */
export function simpleStatusFrom(input: SimpleStatusInput): SimpleStatus {
  const state = input.workflowState;
  const gate = input.humanGate ?? 'none';

  if (!input.connected) return 'disconnected';
  if (gate === 'otp') return 'needs_otp';

  switch (state) {
    case 'OUTSIDE_TARGET_SITE':
      return 'disconnected';
    case 'SIGNED_OUT':
    case 'SESSION_EXPIRED':
      return 'needs_login';
    case 'STOPPED':
    case 'RATE_LIMITED':
    case 'SECURITY_WARNING':
      return 'stopped';
    case 'READY_FOR_AVAILABILITY':
      return 'ready';
    case 'CHECKING_AVAILABILITY':
      return 'checking';
    case 'NO_SLOTS':
      return 'no_slots';
    case 'SLOTS_AVAILABLE':
      return 'slots_available';
    case 'UNKNOWN_PAGE':
    case 'NETWORK_ERROR':
      return 'error';
    default:
      // AUTHENTICATED / BOOKING_PARAMETERS / NEEDS_TERMS_ACCEPTANCE /
      // APPLICANT_DETAILS / NEEDS_APPLICANT_INPUT / PASSPORT_DETAILS /
      // NEEDS_DOCUMENT_UPLOAD / CAPTCHA_HANDOFF / PAYMENT_HANDOFF
      return 'needs_human';
  }
}
