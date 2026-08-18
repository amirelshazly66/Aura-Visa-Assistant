import { describe, expect, it, vi } from 'vitest';
import { initialState, workflowReducer, canTransition, TRANSITION_TABLE } from './state-machine';
import { WorkflowEngine } from './engine';
import type { WorkflowState } from '@aura/shared-types';
import { TERMINAL_STATES, WORKFLOW_STATES } from '@aura/shared-types';

describe('workflow reducer', () => {
  it('starts outside the target site', () => {
    const s = initialState();
    expect(s.state).toBe('OUTSIDE_TARGET_SITE');
    expect(s.humanGate).toBe('none');
  });

  it('rehydrates into signed-out state after page detection', () => {
    let s = initialState();
    s = workflowReducer(s, { type: 'PAGE_DETECTED', state: 'SIGNED_OUT', cause: 'rehydration' });
    expect(s.state).toBe('SIGNED_OUT');
    expect(s.humanGate).toBe('login');
  });

  it('moves through the booking flow via page detections', () => {
    const path: WorkflowState[] = [
      'SIGNED_OUT',
      'AUTHENTICATED',
      'BOOKING_PARAMETERS',
      'APPLICANT_DETAILS',
      'PASSPORT_DETAILS',
      'READY_FOR_AVAILABILITY',
    ];
    let s = initialState();
    for (const state of path) {
      s = workflowReducer(s, { type: 'PAGE_DETECTED', state, cause: 'mutation' });
      expect(s.state).toBe(state);
    }
  });

  it('never auto-transitions out of terminal states', () => {
    for (const terminal of TERMINAL_STATES) {
      let s = initialState();
      s = workflowReducer(s, { type: 'PAGE_DETECTED', state: terminal, cause: 'rehydration' });
      expect(s.state).toBe(terminal);
      const others = (Object.keys(canTransition) as WorkflowState[]).filter((st) => st !== terminal);
      for (const other of others.slice(0, 30)) {
        const after = workflowReducer(s, { type: 'PAGE_DETECTED', state: other, cause: 'mutation' });
        expect(after.state).toBe(terminal);
      }
    }
  });

  it('STOP works immediately from any state', () => {
    let s = initialState();
    s = workflowReducer(s, { type: 'PAGE_DETECTED', state: 'CHECKING_AVAILABILITY', cause: 'mutation' });
    s = workflowReducer(s, { type: 'STOP' });
    expect(s.state).toBe('STOPPED');
  });

  it('captcha detection stops automation', () => {
    let s = initialState();
    s = workflowReducer(s, { type: 'PAGE_DETECTED', state: 'READY_FOR_AVAILABILITY', cause: 'rehydration' });
    s = workflowReducer(s, { type: 'CHECK_STARTED' });
    expect(s.state).toBe('CHECKING_AVAILABILITY');
    s = workflowReducer(s, { type: 'CAPTCHA_DETECTED' });
    expect(s.state).toBe('CAPTCHA_HANDOFF');
    expect(s.humanGate).toBe('captcha');
  });

  it('payment is never automated', () => {
    let s = initialState();
    s = workflowReducer(s, { type: 'PAGE_DETECTED', state: 'PAYMENT_HANDOFF', cause: 'rehydration' });
    expect(s.state).toBe('PAYMENT_HANDOFF');
    expect(s.humanGate).toBe('payment');
  });

  it('availability results resolve CHECKING_AVAILABILITY', () => {
    let s = initialState();
    s = workflowReducer(s, { type: 'PAGE_DETECTED', state: 'READY_FOR_AVAILABILITY', cause: 'rehydration' });
    s = workflowReducer(s, { type: 'CHECK_STARTED' });
    s = workflowReducer(s, {
      type: 'AVAILABILITY_RESULT',
      result: {
        status: 'slots_available',
        reports: [{ date: '2026-09-01', slots: [{ time: '09:15' }] }],
        checkedAt: new Date().toISOString(),
      },
    });
    expect(s.state).toBe('SLOTS_AVAILABLE');
    expect(s.lastResult?.status).toBe('slots_available');
  });

  it('no slots result resolves to NO_SLOTS', () => {
    let s = initialState();
    s = workflowReducer(s, { type: 'PAGE_DETECTED', state: 'READY_FOR_AVAILABILITY', cause: 'rehydration' });
    s = workflowReducer(s, { type: 'CHECK_STARTED' });
    s = workflowReducer(s, {
      type: 'AVAILABILITY_RESULT',
      result: { status: 'no_slots', checkedAt: new Date().toISOString() },
    });
    expect(s.state).toBe('NO_SLOTS');
  });

  it('session expiry is detected', () => {
    let s = initialState();
    s = workflowReducer(s, { type: 'PAGE_DETECTED', state: 'BOOKING_PARAMETERS', cause: 'mutation' });
    s = workflowReducer(s, { type: 'SESSION_EXPIRED_DETECTED' });
    expect(s.state).toBe('SESSION_EXPIRED');
  });

  it('rate limit is terminal', () => {
    let s = initialState();
    s = workflowReducer(s, { type: 'PAGE_DETECTED', state: 'BOOKING_PARAMETERS', cause: 'mutation' });
    s = workflowReducer(s, { type: 'RATE_LIMIT_DETECTED', severity: 'hard' });
    expect(s.state).toBe('RATE_LIMITED');
  });

  it('security warning is terminal', () => {
    let s = initialState();
    s = workflowReducer(s, { type: 'PAGE_DETECTED', state: 'AUTHENTICATED', cause: 'mutation' });
    s = workflowReducer(s, { type: 'SECURITY_WARNING_DETECTED' });
    expect(s.state).toBe('SECURITY_WARNING');
  });

  it('unknown page stops safely', () => {
    let s = initialState();
    s = workflowReducer(s, { type: 'PAGE_DETECTED', state: 'AUTHENTICATED', cause: 'mutation' });
    s = workflowReducer(s, { type: 'UNKNOWN_PAGE_DETECTED' });
    expect(s.state).toBe('UNKNOWN_PAGE');
  });

  it('rejects impossible transitions and keeps the previous state', () => {
    let s = initialState();
    s = workflowReducer(s, { type: 'PAGE_DETECTED', state: 'SLOTS_AVAILABLE', cause: 'rehydration' });
    const after = workflowReducer(s, { type: 'LOGIN_REQUIRED' });
    expect(after.state).toBe('SLOTS_AVAILABLE');
    expect(after.notes).toContain('denied');
  });

  it('refreshing (rehydration) does not corrupt workflow', () => {
    let s = initialState();
    s = workflowReducer(s, { type: 'PAGE_DETECTED', state: 'APPLICANT_DETAILS', cause: 'mutation' });
    // page refresh -> content script reinjected -> rehydrate
    s = workflowReducer(s, { type: 'PAGE_DETECTED', state: 'APPLICANT_DETAILS', cause: 'rehydration' });
    expect(s.state).toBe('APPLICANT_DETAILS');
    // navigate forward
    s = workflowReducer(s, { type: 'PAGE_DETECTED', state: 'PASSPORT_DETAILS', cause: 'mutation' });
    expect(s.state).toBe('PASSPORT_DETAILS');
  });
});

describe('WorkflowEngine guard rules', () => {
  it('allows one in-flight check at a time', () => {
    const engine = new WorkflowEngine({ maxChecksPerMinute: 10 });
    engine.onPageDetected({ urlPath: '/availability', route: 'availability', state: 'READY_FOR_AVAILABILITY', signatures: [], confidence: 'high' });
    expect(engine.beginCheck().allowed).toBe(true);
    expect(engine.beginCheck().reason).toBe('in_flight');
    engine.endCheck();
    expect(engine.beginCheck().allowed).toBe(true);
  });

  it('applies per-account cooldown', () => {
    const engine = new WorkflowEngine({ maxChecksPerMinute: 2 });
    engine.onPageDetected({ urlPath: '/availability', route: 'availability', state: 'READY_FOR_AVAILABILITY', signatures: [], confidence: 'high' });
    expect(engine.beginCheck().allowed).toBe(true);
    engine.endCheck();
    expect(engine.beginCheck().allowed).toBe(true);
    engine.endCheck();
    expect(engine.beginCheck().reason).toBe('cooldown');
  });

  it('does not check from terminal states', () => {
    const engine = new WorkflowEngine();
    engine.onPageDetected({ urlPath: '/security', route: 'security', state: 'SECURITY_WARNING', signatures: [], confidence: 'high' });
    expect(engine.beginCheck().reason).toBe('terminal_state');
  });

  it('STOP clears in-flight flag', () => {
    const engine = new WorkflowEngine();
    engine.onPageDetected({ urlPath: '/availability', route: 'availability', state: 'READY_FOR_AVAILABILITY', signatures: [], confidence: 'high' });
    engine.beginCheck();
    engine.stop();
    expect(engine.isInFlight).toBe(false);
    expect(engine.getState().state).toBe('STOPPED');
  });

  it('tracks human-required states', () => {
    const engine = new WorkflowEngine();
    engine.onPageDetected({ urlPath: '/login', route: 'login', state: 'SIGNED_OUT', signatures: [], confidence: 'high' });
    expect(engine.requiresHuman()).toBe(true);
    engine.onPageDetected({ urlPath: '/parameters', route: 'parameters', state: 'BOOKING_PARAMETERS', signatures: [], confidence: 'high' });
    expect(engine.requiresHuman()).toBe(false);
  });
});

describe('transition table integrity', () => {
  it('every listed target is a known state and differs from source', () => {
    const known = new Set<WorkflowState>(WORKFLOW_STATES);
    for (const [from, targets] of Object.entries(TRANSITION_TABLE)) {
      expect(known.has(from as WorkflowState)).toBe(true);
      for (const target of targets) {
        expect(known.has(target)).toBe(true);
        expect(target).not.toBe(from);
      }
    }
    void vi;
  });
});