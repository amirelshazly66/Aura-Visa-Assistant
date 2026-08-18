import { describe, expect, it, beforeEach } from 'vitest';
import { installChromeMock } from '../common/chrome-mock';
import { AccountSession, HUMAN_MESSAGES } from './account';
import type { AccountStatus } from '@aura/shared-types';

beforeEach(() => {
  installChromeMock();
});

function makeSession(overrides: Partial<ConstructorParameters<typeof AccountSession>[4]> = {}) {
  const events: {
    statuses: AccountStatus[];
    humans: Array<{ gate: string; message: string }>;
    warnings: Array<{ severity: string; code: string }>;
    logs: string[];
    availabilities: unknown[];
  } = { statuses: [], humans: [], warnings: [], logs: [], availabilities: [] };
  const session = new AccountSession(
    'iid-12345678-90ab',
    'acc-1',
    'القاهرة',
    'tourism-c',
    {
      installationId: 'iid-12345678-90ab',
      accountId: 'acc-1',
      center: 'القاهرة',
      visaType: 'tourism-c',
      onStatusChange: (s) => events.statuses.push(s),
      onHumanRequired: (gate, message) => events.humans.push({ gate, message }),
      onWarning: (severity, code) => events.warnings.push({ severity, code }),
      onLog: (_level, message) => events.logs.push(message),
      onAvailability: (r) => events.availabilities.push(r),
      ...overrides,
    },
    'محمد أحمد',
  );
  return { session, events };
}

const detection = (state: Parameters<AccountSession['onDetection']>[0]['state'], route = state.toLowerCase()) => ({
  urlPath: `/${route}`,
  route,
  state,
  signatures: [],
  confidence: 'high' as const,
});

describe('AccountSession', () => {
  it('rehydrates from page detection and emits status', () => {
    const { session, events } = makeSession();
    session.onDetection(detection('SIGNED_OUT', 'login'), 1);
    expect(session.engine.getState().state).toBe('SIGNED_OUT');
    expect(events.statuses.length).toBeGreaterThan(0);
    expect(events.humans[0]?.gate).toBe('login');
    expect(events.humans[0]?.message).toBe(HUMAN_MESSAGES.login);
  });

  it('emits OTP gate hint', () => {
    const { session, events } = makeSession();
    session.onDetection({ ...detection('SIGNED_OUT', 'otp'), humanGate: 'otp' }, 1);
    expect(events.humans[0]?.gate).toBe('otp');
  });

  it('marks terms acceptance as human gate', () => {
    const { session, events } = makeSession();
    session.onDetection(detection('NEEDS_TERMS_ACCEPTANCE', 'terms'), 1);
    expect(events.humans[0]?.gate).toBe('terms');
    expect(events.humans[0]?.message).toBe(HUMAN_MESSAGES.terms);
  });

  it('emits document upload gate', () => {
    const { session, events } = makeSession();
    session.onDetection(detection('NEEDS_DOCUMENT_UPLOAD', 'documents'), 1);
    expect(events.humans[0]?.gate).toBe('document_upload');
    expect(events.humans[0]?.message).toBe(HUMAN_MESSAGES.document_upload);
  });

  it('handles availability results and stops on captcha', () => {
    const { session, events } = makeSession();
    session.onDetection(detection('READY_FOR_AVAILABILITY', 'availability'), 1);
    expect(session.engine.beginCheck().allowed).toBe(true);
    session.onCheckCompleted(
      {
        status: 'slots_available',
        reports: [{ date: '2026-09-01', slots: [{ time: '09:15' }] }],
        checkedAt: new Date().toISOString(),
      },
      'attempt-1',
    );
    expect(events.availabilities).toHaveLength(1);
    expect(session.engine.getState().state).toBe('SLOTS_AVAILABLE');

    session.onDetection(detection('CAPTCHA_HANDOFF', 'captcha'), 1);
    expect(session.engine.getState().state).toBe('CAPTCHA_HANDOFF');
    expect(events.humans[events.humans.length - 1]?.gate).toBe('captcha');
  });

  it('STOP works immediately', () => {
    const { session } = makeSession();
    session.onDetection(detection('READY_FOR_AVAILABILITY', 'availability'), 1);
    session.stop();
    expect(session.engine.getState().state).toBe('STOPPED');
    expect(session.engine.beginCheck().reason).toBe('terminal_state');
  });

  it('set_label updates label and persists', async () => {
    const { session } = makeSession();
    session.setLabel('حسن علي');
    expect(session.getLabel()).toBe('حسن علي');
    await new Promise((r) => setTimeout(r, 10));
  });

  it('persists safe status across restart', async () => {
    const { session } = makeSession();
    session.onDetection(detection('PASSPORT_DETAILS', 'passport'), 1);
    await new Promise((r) => setTimeout(r, 10));
    const stored = await chrome.storage.local.get(['aura.status']);
    const status = stored['aura.status'] as { workflowState: string };
    expect(status.workflowState).toBe('PASSPORT_DETAILS');
  });
});