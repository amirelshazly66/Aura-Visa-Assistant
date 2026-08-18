import { describe, expect, it } from 'vitest';
import { AVAIL_AR, CENTERS, GATE_AR, LOGIN_AR, STATE_AR, VISA_TYPES, shortId } from './labels';

describe('labels (Arabic RTL display)', () => {
  it('maps every known workflow state to an Arabic label', () => {
    const known = [
      'OUTSIDE_TARGET_SITE',
      'SIGNED_OUT',
      'AUTHENTICATED',
      'BOOKING_PARAMETERS',
      'NEEDS_TERMS_ACCEPTANCE',
      'APPLICANT_DETAILS',
      'PASSPORT_DETAILS',
      'NEEDS_DOCUMENT_UPLOAD',
      'READY_FOR_AVAILABILITY',
      'CHECKING_AVAILABILITY',
      'NO_SLOTS',
      'SLOTS_AVAILABLE',
      'CAPTCHA_HANDOFF',
      'PAYMENT_HANDOFF',
      'SESSION_EXPIRED',
      'RATE_LIMITED',
      'SECURITY_WARNING',
      'UNKNOWN_PAGE',
      'NETWORK_ERROR',
      'STOPPED',
    ];
    for (const s of known) {
      expect(STATE_AR(s), s).not.toBe(s);
      // Arabic label contains at least one Arabic character
      expect(/[\u0600-\u06FF]/.test(STATE_AR(s)), s).toBe(true);
    }
  });

  it('passes unknown states through unchanged', () => {
    expect(STATE_AR('SOME_FUTURE_STATE')).toBe('SOME_FUTURE_STATE');
    expect(STATE_AR('')).toBe('');
  });

  it('maps gates, login and availability enums to Arabic', () => {
    expect(GATE_AR('otp')).toBe('رمز OTP');
    expect(GATE_AR('captcha')).toBe('CAPTCHA');
    expect(GATE_AR('unknown-gate')).toBe('unknown-gate');

    expect(LOGIN_AR('signed_in')).toBe('مسجّل');
    expect(LOGIN_AR('signed_out')).toBe('غير مسجّل');
    expect(LOGIN_AR('bogus')).toBe('bogus');

    expect(AVAIL_AR('slots_available')).toBe('مواعيد متاحة');
    expect(AVAIL_AR('no_slots')).toBe('لا توجد مواعيد');
    expect(AVAIL_AR('nope')).toBe('nope');
  });

  it('exposes the fixed visa types and centers lists', () => {
    expect(VISA_TYPES).toContain('tourism-c');
    expect(CENTERS).toContain('القاهرة');
    expect(new Set(CENTERS).size).toBe(CENTERS.length);
  });
});

describe('shortId', () => {
  it('truncates long installation ids to 8 chars', () => {
    expect(shortId('0123456789abcdef')).toBe('01234567');
    expect(shortId('01234567abcd')).toBe('01234567');
  });

  it('keeps short ids unchanged', () => {
    expect(shortId('abc')).toBe('abc');
    expect(shortId('')).toBe('');
    expect(shortId('01234567')).toBe('01234567');
  });
});