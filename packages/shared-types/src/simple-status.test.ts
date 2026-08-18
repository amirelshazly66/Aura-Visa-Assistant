import { describe, expect, it } from 'vitest';
import {
  simpleStatusFrom,
  SIMPLE_STATUS_AR,
  SIMPLE_STATUS_TONE,
  type SimpleStatus,
} from './simple-status';

describe('simpleStatusFrom', () => {
  it('disconnected when not connected, regardless of state', () => {
    expect(simpleStatusFrom({ connected: false, workflowState: 'READY_FOR_AVAILABILITY' })).toBe('disconnected');
    expect(simpleStatusFrom({ connected: false, workflowState: 'OUTSIDE_TARGET_SITE' })).toBe('disconnected');
  });

  it('outside target site is disconnected', () => {
    expect(simpleStatusFrom({ connected: true, workflowState: 'OUTSIDE_TARGET_SITE' })).toBe('disconnected');
  });

  it('otp gate wins over everything except connection', () => {
    const base = { connected: true, workflowState: 'READY_FOR_AVAILABILITY', humanGate: 'otp' };
    expect(simpleStatusFrom(base)).toBe('needs_otp');
  });

  it('signed out / expired session need login', () => {
    expect(simpleStatusFrom({ connected: true, workflowState: 'SIGNED_OUT' })).toBe('needs_login');
    expect(simpleStatusFrom({ connected: true, workflowState: 'SESSION_EXPIRED' })).toBe('needs_login');
  });

  it('protective states map to stopped', () => {
    for (const s of ['STOPPED', 'RATE_LIMITED', 'SECURITY_WARNING']) {
      expect(simpleStatusFrom({ connected: true, workflowState: s })).toBe('stopped');
    }
  });

  it('ready only for READY_FOR_AVAILABILITY', () => {
    expect(simpleStatusFrom({ connected: true, workflowState: 'READY_FOR_AVAILABILITY', loginState: 'signed_in' })).toBe('ready');
    // logged in alone is NOT ready
    expect(simpleStatusFrom({ connected: true, workflowState: 'AUTHENTICATED', loginState: 'signed_in' })).toBe('needs_human');
    expect(simpleStatusFrom({ connected: true, workflowState: 'BOOKING_PARAMETERS' })).toBe('needs_human');
  });

  it('checking and results', () => {
    expect(simpleStatusFrom({ connected: true, workflowState: 'CHECKING_AVAILABILITY' })).toBe('checking');
    expect(simpleStatusFrom({ connected: true, workflowState: 'NO_SLOTS' })).toBe('no_slots');
    expect(simpleStatusFrom({ connected: true, workflowState: 'SLOTS_AVAILABLE' })).toBe('slots_available');
  });

  it('human gates and input pages need human', () => {
    for (const s of [
      'AUTHENTICATED',
      'BOOKING_PARAMETERS',
      'NEEDS_TERMS_ACCEPTANCE',
      'APPLICANT_DETAILS',
      'NEEDS_APPLICANT_INPUT',
      'PASSPORT_DETAILS',
      'NEEDS_DOCUMENT_UPLOAD',
      'CAPTCHA_HANDOFF',
      'PAYMENT_HANDOFF',
    ]) {
      expect(simpleStatusFrom({ connected: true, workflowState: s })).toBe('needs_human');
    }
  });

  it('unknown page and network error are errors', () => {
    expect(simpleStatusFrom({ connected: true, workflowState: 'UNKNOWN_PAGE' })).toBe('error');
    expect(simpleStatusFrom({ connected: true, workflowState: 'NETWORK_ERROR' })).toBe('error');
  });
});

describe('SIMPLE_STATUS_AR', () => {
  it('has an Arabic label for every status', () => {
    const statuses: SimpleStatus[] = [
      'disconnected', 'needs_login', 'needs_otp', 'needs_human', 'preparing',
      'ready', 'checking', 'no_slots', 'slots_available', 'stopped', 'error',
    ];
    for (const s of statuses) {
      expect(SIMPLE_STATUS_AR[s]).toBeTruthy();
      expect(SIMPLE_STATUS_TONE[s]).toBeTruthy();
    }
  });
});
