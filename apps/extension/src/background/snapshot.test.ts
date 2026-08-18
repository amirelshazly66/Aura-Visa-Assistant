import { describe, expect, it } from 'vitest';
import { buildPanelSnapshot, type SnapshotParts } from './snapshot';
import type { PageDetection } from '@aura/shared-types';

const base: SnapshotParts = {
  bridgeConnected: true,
  awaitingPairingCode: false,
  installationId: 'inst-12345678-abcd',
  accountId: 'acc-inst-12345678',
  bound: true,
  lastProtocolEvent: 'get_state',
  lastProtocolEventAt: '2026-08-17T10:00:00.000Z',
  lastErrorCode: '',
  detection: null,
  route: 'BOOKING_PARAMETERS',
  contentScriptActive: true,
  lastContentMessageAt: '2026-08-17T10:00:01.000Z',
  label: 'محمد أحمد',
  center: 'القاهرة',
  visaType: 'tourism-c',
  humanGate: 'none',
  workflowState: 'READY_FOR_AVAILABILITY',
  lastState: 'AUTHENTICATED',
  lastOperation: 'prepare',
  lastResult: {
    status: 'slots_available',
    checkedAt: '2026-08-17T10:00:02.000Z',
    reports: [
      { date: '2026-09-01', slots: [{ time: '09:30' }] },
    ],
  },
  lastError: '',
  lastStateChangeAt: '2026-08-17T10:00:02.000Z',
  availabilityCheckedAt: '2026-08-17T10:00:02.000Z',
  diagnosticsEnabled: true,
  adapterVersion: '0.1.0',
  configVersion: 3,
  swStartedAt: '2026-08-17T09:00:00.000Z',
};

describe('buildPanelSnapshot', () => {
  it('maps connection section', () => {
    const s = buildPanelSnapshot(base);
    expect(s.bridgeConnected).toBe(true);
    expect(s.pairingState).toBe('paired');
    expect(s.installationId).toBe('inst-12345678-abcd');
    expect(s.accountId).toBe('acc-inst-12345678');
    expect(s.bound).toBe(true);
    expect(s.lastProtocolEvent).toBe('get_state');
  });

  it('derives pairing_state from awaiting code even when connected', () => {
    const s = buildPanelSnapshot({ ...base, awaitingPairingCode: true });
    expect(s.pairingState).toBe('pairing_code_required');
  });

  it('derives pairing_state disconnected when bridge down', () => {
    const s = buildPanelSnapshot({ ...base, bridgeConnected: false });
    expect(s.pairingState).toBe('disconnected');
  });

  it('maps workflow section and last availability', () => {
    const s = buildPanelSnapshot(base);
    expect(s.workflowState).toBe('READY_FOR_AVAILABILITY');
    expect(s.lastState).toBe('AUTHENTICATED');
    expect(s.lastOperation).toBe('prepare');
    expect(s.lastResultStatus).toBe('slots_available');
    expect(s.lastAvailability?.status).toBe('slots_available');
    if (s.lastAvailability?.status === 'slots_available') {
      expect(s.lastAvailability.reports[0]?.slots[0]?.time).toBe('09:30');
    }
  });

  it('maps developer diagnostics section from detection explanation', () => {
    const detection: PageDetection = {
      state: 'BOOKING_PARAMETERS',
      confidence: 'high',
      urlPath: '/booking/parameters',
      route: 'parameters',
      signatures: ['route:parameters'],
      explanation: {
        reason: 'route-matched',
        matchedRoute: 'parameters',
        expectedMarkers: ['اسم الدولة', 'المركز'],
        foundMarkers: ['اسم الدولة', 'المركز'],
      },
    };
    const s = buildPanelSnapshot({ ...base, detection });
    expect(s.detectionReason).toBe('route-matched');
    expect(s.matchedRoute).toBe('parameters');
    expect(s.expectedMarkers).toEqual(['اسم الدولة', 'المركز']);
    expect(s.foundMarkers).toEqual(['اسم الدولة', 'المركز']);
    expect(s.supportedSite).toBe(true);
    expect(s.urlPath).toBe('/booking/parameters');
    expect(s.host).toBe('x');
  });

  it('unknown page detection is flagged as supported site with reason', () => {
    const detection: PageDetection = {
      state: 'UNKNOWN_PAGE',
      confidence: 'high',
      urlPath: '/unknown',
      route: 'unknown',
      signatures: ['no-route-match'],
      explanation: { reason: 'no-route-match', expectedMarkers: [], foundMarkers: [] },
    };
    const s = buildPanelSnapshot({ ...base, detection });
    expect(s.detectionReason).toBe('no-route-match');
    expect(s.supportedSite).toBe(true);
  });

  it('outside-origin detection is not a supported site', () => {
    const detection: PageDetection = {
      state: 'OUTSIDE_TARGET_SITE',
      confidence: 'high',
      urlPath: 'https://example.com/other',
      route: '',
      signatures: ['outside-origin'],
      explanation: { reason: 'outside-origin', expectedMarkers: [], foundMarkers: [] },
    };
    const s = buildPanelSnapshot({ ...base, detection });
    expect(s.supportedSite).toBe(false);
  });

  it('no detection leaves empty page fields', () => {
    const s = buildPanelSnapshot(base);
    expect(s.urlPath).toBe('');
    expect(s.host).toBe('');
    expect(s.detectionReason).toBe('');
  });

  it('keeps lastErrorCode visible for the developer section', () => {
    const s = buildPanelSnapshot({ ...base, lastErrorCode: 'CHECK_BLOCKED_RATE' });
    expect(s.lastErrorCode).toBe('CHECK_BLOCKED_RATE');
  });

  it('no availability yet maps to none', () => {
    const s = buildPanelSnapshot({ ...base, lastResult: null });
    expect(s.lastResultStatus).toBe('none');
    expect(s.lastAvailability).toBeUndefined();
  });
});