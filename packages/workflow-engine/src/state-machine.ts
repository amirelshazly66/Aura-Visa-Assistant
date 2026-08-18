import {
  isTerminalState,
  TERMINAL_STATES,
  type AvailabilityResult,
  type DetectionCause,
  type HumanGate,
  type WorkflowState,
  WORKFLOW_STATES,
} from '@aura/shared-types';

/**
 * Explicit workflow state machine.
 *
 * Safety invariants enforced here:
 *  - No automatic transition OUT of: UNKNOWN_PAGE, RATE_LIMITED,
 *    SECURITY_WARNING, CAPTCHA_HANDOFF, STOPPED (only STOP / MANUAL_RESUME).
 *  - HUMAN gates never auto-clear.
 *  - CHECKING_AVAILABILITY resolves only via AVAILABILITY_RESULT.
 */

export type WorkflowEvent =
  | { type: 'PAGE_DETECTED'; state: WorkflowState; cause: DetectionCause }
  | { type: 'CHECK_STARTED'; cause?: DetectionCause }
  | { type: 'AVAILABILITY_RESULT'; result: AvailabilityResult }
  | { type: 'SESSION_EXPIRED_DETECTED' }
  | { type: 'RATE_LIMIT_DETECTED'; severity: 'soft' | 'hard' }
  | { type: 'SECURITY_WARNING_DETECTED' }
  | { type: 'UNKNOWN_PAGE_DETECTED' }
  | { type: 'NETWORK_ERROR' }
  | { type: 'STOP' }
  | { type: 'MANUAL_RESUME' }
  | { type: 'CAPTCHA_DETECTED' }
  | { type: 'PAYMENT_DETECTED' }
  | { type: 'DOCUMENT_REQUIRED' }
  | { type: 'LOGIN_REQUIRED' }
  | { type: 'TERMS_REQUIRED' }
  | { type: 'OPERATION_COMPLETED' };

export interface WorkflowSnapshot {
  state: WorkflowState;
  updatedAt: string;
  cause: DetectionCause | 'command' | 'manual' | 'system';
  humanGate: HumanGate;
  lastResult?: AvailabilityResult;
  notes?: string;
  /** monotonically increasing revision */
  revision: number;
}

export const initialState = (): WorkflowSnapshot => ({
  state: 'OUTSIDE_TARGET_SITE',
  updatedAt: new Date(0).toISOString(),
  cause: 'system',
  humanGate: 'none',
  revision: 0,
});

const gateForState = (state: WorkflowState): HumanGate => {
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
    case 'NEEDS_APPLICANT_INPUT':
      return 'none';
    default:
      return 'none';
  }
};

/** States requiring a human gate message. */
export const HUMAN_REQUIRED_STATES: readonly WorkflowState[] = [
  'SIGNED_OUT',
  'NEEDS_TERMS_ACCEPTANCE',
  'NEEDS_DOCUMENT_UPLOAD',
  'CAPTCHA_HANDOFF',
  'PAYMENT_HANDOFF',
];

export const TRANSITION_TABLE: Record<WorkflowState, readonly WorkflowState[]> = {
  OUTSIDE_TARGET_SITE: ['SIGNED_OUT', 'AUTHENTICATED', 'BOOKING_PARAMETERS', 'UNKNOWN_PAGE', 'NETWORK_ERROR'],
  SIGNED_OUT: ['AUTHENTICATED', 'RATE_LIMITED', 'SECURITY_WARNING', 'UNKNOWN_PAGE', 'NETWORK_ERROR', 'STOPPED'],
  AUTHENTICATED: ['BOOKING_PARAMETERS', 'NEEDS_TERMS_ACCEPTANCE', 'READY_FOR_AVAILABILITY', 'SESSION_EXPIRED', 'RATE_LIMITED', 'SECURITY_WARNING', 'UNKNOWN_PAGE', 'NETWORK_ERROR', 'STOPPED'],
  BOOKING_PARAMETERS: ['APPLICANT_DETAILS', 'NEEDS_TERMS_ACCEPTANCE', 'READY_FOR_AVAILABILITY', 'SESSION_EXPIRED', 'RATE_LIMITED', 'SECURITY_WARNING', 'UNKNOWN_PAGE', 'NETWORK_ERROR', 'STOPPED'],
  NEEDS_TERMS_ACCEPTANCE: ['BOOKING_PARAMETERS', 'APPLICANT_DETAILS', 'SESSION_EXPIRED', 'RATE_LIMITED', 'SECURITY_WARNING', 'UNKNOWN_PAGE', 'NETWORK_ERROR', 'STOPPED'],
  APPLICANT_DETAILS: ['NEEDS_APPLICANT_INPUT', 'PASSPORT_DETAILS', 'NEEDS_DOCUMENT_UPLOAD', 'SESSION_EXPIRED', 'RATE_LIMITED', 'SECURITY_WARNING', 'UNKNOWN_PAGE', 'NETWORK_ERROR', 'STOPPED'],
  NEEDS_APPLICANT_INPUT: ['PASSPORT_DETAILS', 'NEEDS_DOCUMENT_UPLOAD', 'SESSION_EXPIRED', 'RATE_LIMITED', 'SECURITY_WARNING', 'UNKNOWN_PAGE', 'NETWORK_ERROR', 'STOPPED'],
  PASSPORT_DETAILS: ['NEEDS_DOCUMENT_UPLOAD', 'READY_FOR_AVAILABILITY', 'SESSION_EXPIRED', 'RATE_LIMITED', 'SECURITY_WARNING', 'UNKNOWN_PAGE', 'NETWORK_ERROR', 'STOPPED'],
  NEEDS_DOCUMENT_UPLOAD: ['READY_FOR_AVAILABILITY', 'SESSION_EXPIRED', 'RATE_LIMITED', 'SECURITY_WARNING', 'UNKNOWN_PAGE', 'NETWORK_ERROR', 'STOPPED'],
  READY_FOR_AVAILABILITY: ['CHECKING_AVAILABILITY', 'NO_SLOTS', 'SLOTS_AVAILABLE', 'CAPTCHA_HANDOFF', 'PAYMENT_HANDOFF', 'SESSION_EXPIRED', 'RATE_LIMITED', 'SECURITY_WARNING', 'UNKNOWN_PAGE', 'NETWORK_ERROR', 'STOPPED'],
  CHECKING_AVAILABILITY: ['NO_SLOTS', 'SLOTS_AVAILABLE', 'CAPTCHA_HANDOFF', 'PAYMENT_HANDOFF', 'SESSION_EXPIRED', 'RATE_LIMITED', 'SECURITY_WARNING', 'UNKNOWN_PAGE', 'NETWORK_ERROR', 'STOPPED'],
  NO_SLOTS: ['CHECKING_AVAILABILITY', 'SLOTS_AVAILABLE', 'CAPTCHA_HANDOFF', 'SESSION_EXPIRED', 'RATE_LIMITED', 'SECURITY_WARNING', 'UNKNOWN_PAGE', 'NETWORK_ERROR', 'STOPPED'],
  SLOTS_AVAILABLE: ['CHECKING_AVAILABILITY', 'NO_SLOTS', 'CAPTCHA_HANDOFF', 'PAYMENT_HANDOFF', 'SESSION_EXPIRED', 'RATE_LIMITED', 'SECURITY_WARNING', 'UNKNOWN_PAGE', 'NETWORK_ERROR', 'STOPPED'],
  CAPTCHA_HANDOFF: ['STOPPED'],
  PAYMENT_HANDOFF: ['STOPPED'],
  SESSION_EXPIRED: ['SIGNED_OUT', 'AUTHENTICATED', 'STOPPED'],
  RATE_LIMITED: ['STOPPED'],
  SECURITY_WARNING: ['STOPPED'],
  UNKNOWN_PAGE: ['STOPPED'],
  NETWORK_ERROR: ['AUTHENTICATED', 'BOOKING_PARAMETERS', 'READY_FOR_AVAILABILITY', 'SIGNED_OUT', 'UNKNOWN_PAGE', 'RATE_LIMITED', 'SECURITY_WARNING', 'STOPPED'],
  STOPPED: ['SIGNED_OUT', 'AUTHENTICATED', 'BOOKING_PARAMETERS', 'READY_FOR_AVAILABILITY', 'UNKNOWN_PAGE', 'NETWORK_ERROR', 'RATE_LIMITED', 'SECURITY_WARNING'],
};

export function canTransition(from: WorkflowState, to: WorkflowState): boolean {
  return TRANSITION_TABLE[from].includes(to);
}

function now(): string {
  return new Date().toISOString();
}

function next(snapshot: WorkflowSnapshot, state: WorkflowState, cause: WorkflowSnapshot['cause'], notes?: string): WorkflowSnapshot {
  return {
    ...snapshot,
    state,
    updatedAt: now(),
    cause,
    humanGate: gateForState(state),
    notes,
    revision: snapshot.revision + 1,
  };
}

const DENIED_NOTE = (from: WorkflowState, to: WorkflowState): string =>
  `denied transition ${from} -> ${to}`;

/**
 * Pure reducer. Returns a NEW snapshot; never mutates input.
 *
 * Observation semantics for PAGE_DETECTED:
 *  - cause rehydration | navigation | command: ADOPT the observed state
 *    (the page is reality after a user action or explicit operator request);
 *  - cause mutation: adopt when the transition table allows it, or when the
 *    observed state is a blocking/problem state (problems must always surface).
 *  - mutations can NEVER leave a terminal/blocking state - only user
 *    navigation, refresh, or an explicit operator command can.
 */
export function workflowReducer(snapshot: WorkflowSnapshot, event: WorkflowEvent): WorkflowSnapshot {
  const from = snapshot.state;

  switch (event.type) {
    case 'PAGE_DETECTED': {
      if (event.state === from) {
        return { ...snapshot, updatedAt: now(), cause: event.cause };
      }
      const isBlockingState = TERMINAL_STATES.includes(event.state) ||
        event.state === 'SESSION_EXPIRED' || event.state === 'PAYMENT_HANDOFF' ||
        event.state === 'NETWORK_ERROR';
      const adopt =
        event.cause === 'rehydration' ||
        event.cause === 'navigation' ||
        event.cause === 'command' ||
        canTransition(from, event.state) ||
        isBlockingState;
      if (!adopt) {
        return next(snapshot, from, event.cause, DENIED_NOTE(from, event.state));
      }
      return next(snapshot, event.state, event.cause);
    }
    case 'CHECK_STARTED': {
      if (from === 'READY_FOR_AVAILABILITY' || from === 'NO_SLOTS' || from === 'SLOTS_AVAILABLE') {
        return next(snapshot, 'CHECKING_AVAILABILITY', event.cause ?? 'command');
      }
      return next(snapshot, from, event.cause ?? 'command', `cannot check from ${from}`);
    }
    case 'AVAILABILITY_RESULT': {
      const to = event.result.status === 'no_slots' ? 'NO_SLOTS' : event.result.status === 'slots_available' ? 'SLOTS_AVAILABLE' : 'UNKNOWN_PAGE';
      const allowed = from === 'CHECKING_AVAILABILITY' || from === 'NO_SLOTS' || from === 'SLOTS_AVAILABLE' || from === 'READY_FOR_AVAILABILITY';
      if (!allowed) {
        return next(snapshot, from, 'system', `availability result while in ${from}`);
      }
      const out = next(snapshot, to, 'system');
      out.lastResult = event.result;
      return out;
    }
    case 'SESSION_EXPIRED_DETECTED':
      return canTransition(from, 'SESSION_EXPIRED') ? next(snapshot, 'SESSION_EXPIRED', 'system') : next(snapshot, from, 'system', DENIED_NOTE(from, 'SESSION_EXPIRED'));
    case 'RATE_LIMIT_DETECTED':
      return canTransition(from, 'RATE_LIMITED') ? next(snapshot, 'RATE_LIMITED', 'system', `rate limit (${event.severity})`) : next(snapshot, from, 'system', DENIED_NOTE(from, 'RATE_LIMITED'));
    case 'SECURITY_WARNING_DETECTED':
      return canTransition(from, 'SECURITY_WARNING') ? next(snapshot, 'SECURITY_WARNING', 'system') : next(snapshot, from, 'system', DENIED_NOTE(from, 'SECURITY_WARNING'));
    case 'UNKNOWN_PAGE_DETECTED':
      return canTransition(from, 'UNKNOWN_PAGE') ? next(snapshot, 'UNKNOWN_PAGE', 'system') : next(snapshot, from, 'system', DENIED_NOTE(from, 'UNKNOWN_PAGE'));
    case 'NETWORK_ERROR':
      return canTransition(from, 'NETWORK_ERROR') ? next(snapshot, 'NETWORK_ERROR', 'system') : next(snapshot, from, 'system', DENIED_NOTE(from, 'NETWORK_ERROR'));
    case 'STOP':
      return next(snapshot, 'STOPPED', 'command');
    case 'MANUAL_RESUME':
      if (from !== 'STOPPED' && !isTerminalState(from)) {
        return next(snapshot, from, 'manual', 'manual resume');
      }
      return next(snapshot, from, 'manual');
    case 'CAPTCHA_DETECTED':
      return canTransition(from, 'CAPTCHA_HANDOFF') ? next(snapshot, 'CAPTCHA_HANDOFF', 'system') : next(snapshot, from, 'system', DENIED_NOTE(from, 'CAPTCHA_HANDOFF'));
    case 'PAYMENT_DETECTED':
      return canTransition(from, 'PAYMENT_HANDOFF') ? next(snapshot, 'PAYMENT_HANDOFF', 'system') : next(snapshot, from, 'system', DENIED_NOTE(from, 'PAYMENT_HANDOFF'));
    case 'DOCUMENT_REQUIRED':
      return canTransition(from, 'NEEDS_DOCUMENT_UPLOAD') ? next(snapshot, 'NEEDS_DOCUMENT_UPLOAD', 'system') : next(snapshot, from, 'system', DENIED_NOTE(from, 'NEEDS_DOCUMENT_UPLOAD'));
    case 'LOGIN_REQUIRED':
      return canTransition(from, 'SIGNED_OUT') ? next(snapshot, 'SIGNED_OUT', 'system') : next(snapshot, from, 'system', DENIED_NOTE(from, 'SIGNED_OUT'));
    case 'TERMS_REQUIRED':
      return canTransition(from, 'NEEDS_TERMS_ACCEPTANCE') ? next(snapshot, 'NEEDS_TERMS_ACCEPTANCE', 'system') : next(snapshot, from, 'system', DENIED_NOTE(from, 'NEEDS_TERMS_ACCEPTANCE'));
    case 'OPERATION_COMPLETED':
      return next(snapshot, from, 'command', 'operation completed');
    default: {
      const exhaustive: never = event;
      void exhaustive;
      return snapshot;
    }
  }
}

export { WORKFLOW_STATES };
export type { WorkflowState };