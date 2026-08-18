import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { ALMAVIVA_DEFAULT_CONFIG } from '@aura/selector-config';
import { AlmavivaSiteAdapter } from './adapter';
import { collectDiagnostics } from './diagnostics';

const BASE = 'http://127.0.0.1:4100';

function makeDoc(html: string, url: string): { doc: Document; url: URL } {
  const dom = new JSDOM(html, { url });
  return { doc: dom.window.document, url: new URL(url) };
}

function page(html: string, path: string) {
  return makeDoc(`<!doctype html><html lang="ar"><head><title>Test</title></head><body>${html}</body></html>`, `${BASE}${path}`);
}

describe('AlmavivaSiteAdapter detectPage', () => {
  it('detects signed-out login page', () => {
    const { doc, url } = page(
      `<form data-aura="login"><input name="username" type="text"/><input name="password" type="password"/><button type="submit">تسجيل الدخول</button></form>`,
      '/login',
    );
    const adapter = new AlmavivaSiteAdapter(ALMAVIVA_DEFAULT_CONFIG);
    const d = adapter.detectPage(doc, url);
    expect(d.state).toBe('SIGNED_OUT');
    expect(d.route).toBe('login');
    expect(d.signatures).toContain('route:login');
  });

  it('detects OTP page as signed-out with otp gate', () => {
    const { doc, url } = page(`<input name="otp" type="text" aria-label="One Time Password"/>`, '/otp');
    const d = new AlmavivaSiteAdapter(ALMAVIVA_DEFAULT_CONFIG).detectPage(doc, url);
    expect(d.state).toBe('SIGNED_OUT');
    expect(d.humanGate).toBe('otp');
  });

  it('detects booking parameters page', () => {
    const { doc, url } = page(
      `<select name="visaType"><option>tourism</option></select><button>التالي</button>`,
      '/booking/parameters',
    );
    const d = new AlmavivaSiteAdapter(ALMAVIVA_DEFAULT_CONFIG).detectPage(doc, url);
    expect(d.state).toBe('BOOKING_PARAMETERS');
  });

  it('detects terms acceptance requirement', () => {
    const { doc, url } = page(`<input type="checkbox" name="acceptTerms"/>`, '/booking/terms');
    const d = new AlmavivaSiteAdapter(ALMAVIVA_DEFAULT_CONFIG).detectPage(doc, url);
    expect(d.state).toBe('NEEDS_TERMS_ACCEPTANCE');
  });

  it('detects applicant details page', () => {
    const { doc, url } = page(`<input name="firstName"/>`, '/booking/applicant');
    const d = new AlmavivaSiteAdapter(ALMAVIVA_DEFAULT_CONFIG).detectPage(doc, url);
    expect(d.state).toBe('APPLICANT_DETAILS');
  });

  it('detects passport details page', () => {
    const { doc, url } = page(`<input name="passportNumber"/>`, '/booking/passport');
    const d = new AlmavivaSiteAdapter(ALMAVIVA_DEFAULT_CONFIG).detectPage(doc, url);
    expect(d.state).toBe('PASSPORT_DETAILS');
  });

  it('detects document upload requirement', () => {
    const { doc, url } = page(`<input type="file" name="document"/>`, '/booking/documents');
    const d = new AlmavivaSiteAdapter(ALMAVIVA_DEFAULT_CONFIG).detectPage(doc, url);
    expect(d.state).toBe('NEEDS_DOCUMENT_UPLOAD');
  });

  it('detects captcha handoff', () => {
    const { doc, url } = page(`<div data-aura="captcha">captcha placeholder</div>`, '/booking/captcha');
    const d = new AlmavivaSiteAdapter(ALMAVIVA_DEFAULT_CONFIG).detectPage(doc, url);
    expect(d.state).toBe('CAPTCHA_HANDOFF');
  });

  it('detects payment handoff (never automated)', () => {
    const { doc, url } = page(`<div data-aura="payment">payment summary</div>`, '/booking/payment');
    const d = new AlmavivaSiteAdapter(ALMAVIVA_DEFAULT_CONFIG).detectPage(doc, url);
    expect(d.state).toBe('PAYMENT_HANDOFF');
  });

  it('detects session expiration', () => {
    const { doc, url } = page(`<h1>انتهت الجلسة</h1><button>تسجيل الدخول مرة أخرى</button>`, '/session-expired');
    const d = new AlmavivaSiteAdapter(ALMAVIVA_DEFAULT_CONFIG).detectPage(doc, url);
    expect(d.state).toBe('SESSION_EXPIRED');
  });

  it('detects rate limit', () => {
    const { doc, url } = page(`<h1>محاولات كثيرة</h1>`, '/rate-limited');
    const d = new AlmavivaSiteAdapter(ALMAVIVA_DEFAULT_CONFIG).detectPage(doc, url);
    expect(d.state).toBe('RATE_LIMITED');
  });

  it('detects security warning anywhere', () => {
    const { doc, url } = page(`<h1>تحقق أمني</h1>`, '/booking/parameters');
    const d = new AlmavivaSiteAdapter(ALMAVIVA_DEFAULT_CONFIG).detectPage(doc, url);
    expect(d.state).toBe('SECURITY_WARNING');
  });

  it('detects unknown page and stops', () => {
    const { doc, url } = page(`<div>random content</div>`, '/weird/route/xyz');
    const d = new AlmavivaSiteAdapter(ALMAVIVA_DEFAULT_CONFIG).detectPage(doc, url);
    expect(d.state).toBe('UNKNOWN_PAGE');
  });

  it('reports outside target site', () => {
    const { doc, url } = makeDoc(`<html><body>google</body></html>`, 'https://example.com/foo');
    const d = new AlmavivaSiteAdapter(ALMAVIVA_DEFAULT_CONFIG).detectPage(doc, url);
    expect(d.state).toBe('OUTSIDE_TARGET_SITE');
  });

  it('detects signed-in home page', () => {
    const { doc, url } = page(`<a href="/account">حسابي</a>`, '/');
    const d = new AlmavivaSiteAdapter(ALMAVIVA_DEFAULT_CONFIG).detectPage(doc, url);
    expect(d.state).toBe('AUTHENTICATED');
  });
});

describe('detection explanations (explain-why for the control center)', () => {
  const adapter = new AlmavivaSiteAdapter(ALMAVIVA_DEFAULT_CONFIG);

  it('explains the booking/parameters success with route + markers', () => {
    const { doc, url } = page(
      `<select name="visaType"><option>tourism</option></select><button>التالي</button>`,
      '/booking/parameters',
    );
    const d = adapter.detectPage(doc, url);
    expect(d.state).toBe('BOOKING_PARAMETERS');
    expect(d.explanation).toBeDefined();
    expect(d.explanation?.reason).toBe('route-matched');
    expect(d.explanation?.matchedRoute).toBe('parameters');
    expect(d.explanation?.expectedMarkers?.length).toBeGreaterThan(0);
    expect(d.explanation?.foundMarkers?.length).toBeGreaterThan(0);
  });

  it('explains the /booking/parameters UNKNOWN_PAGE failure with missing markers', () => {
    // page has the route but NONE of the required elements -> explain why we stopped
    const { doc, url } = page(`<div>انتظر قليلا...</div>`, '/booking/parameters');
    const d = adapter.detectPage(doc, url);
    expect(d.state).toBe('UNKNOWN_PAGE');
    expect(d.explanation?.reason).toBe('markers-missing');
    expect(d.explanation?.matchedRoute).toBe('parameters');
    expect(d.explanation?.expectedMarkers?.length).toBeGreaterThan(0);
    expect(d.explanation?.foundMarkers).toEqual([]);
  });

  it('explains unknown routes with the raw path', () => {
    const { doc, url } = page(`<div>random content</div>`, '/weird/route/xyz');
    const d = adapter.detectPage(doc, url);
    expect(d.state).toBe('UNKNOWN_PAGE');
    expect(d.explanation?.reason).toBe('no-route-match');
    expect(d.explanation?.expectedMarkers?.length).toBeGreaterThan(0);
  });

  it('explains outside-origin pages', () => {
    const { doc, url } = makeDoc(`<html><body>google</body></html>`, 'https://example.com/foo');
    const d = adapter.detectPage(doc, url);
    expect(d.state).toBe('OUTSIDE_TARGET_SITE');
    expect(d.explanation?.reason).toBe('outside-origin');
  });

  it('explains session-expired text detection', () => {
    const { doc, url } = page(`<h1>انتهت الجلسة</h1>`, '/session-expired');
    const d = adapter.detectPage(doc, url);
    expect(d.state).toBe('SESSION_EXPIRED');
    expect(d.explanation?.reason).toBe('session-expired-text');
  });

  it('explains critical warning stop', () => {
    const { doc, url } = page(`<h1>تحقق أمني</h1>`, '/booking/parameters');
    const d = adapter.detectPage(doc, url);
    expect(d.state).toBe('SECURITY_WARNING');
    expect(d.explanation?.reason).toBe('security_challenge');
  });
});

describe('availability parsing', () => {
  const adapter = new AlmavivaSiteAdapter(ALMAVIVA_DEFAULT_CONFIG);

  it('parses visible slots into reports', () => {
    const { doc } = page(
      `<div data-aura="availability">
        <div data-aura="day" data-date="2026-09-01">
          <span data-aura="slot" data-time="09:15">09:15</span>
          <span data-aura="slot" data-time="10:30">10:30</span>
        </div>
        <div data-aura="day" data-date="2026-09-02">
          <span data-aura="slot" data-time="11:00">11:00</span>
        </div>
      </div>`,
      '/booking/availability',
    );
    const r = adapter.parseAvailability(doc);
    expect(r?.status).toBe('slots_available');
    if (r?.status === 'slots_available') {
      expect(r.reports).toHaveLength(2);
      expect(r.reports[0]?.slots.map((s) => s.time)).toEqual(['09:15', '10:30']);
    }
  });

  it('detects no-slots text', () => {
    const { doc } = page(`<p>لا توجد مواعيد متاحة حاليا</p>`, '/booking/availability');
    const r = adapter.parseAvailability(doc);
    expect(r?.status).toBe('no_slots');
  });

  it('returns null when nothing parseable', () => {
    const { doc } = page(`<div>loading...</div>`, '/booking/availability');
    const r = adapter.parseAvailability(doc);
    expect(r).toBeNull();
  });
});

describe('diagnostics collection', () => {
  it('collects structure but never values', () => {
    const { doc, url } = page(
      `<form action="/submit" method="post">
        <input name="passportNumber" type="text" value="A12345678"/>
        <input name="password" type="password" value="hunter2"/>
        <input name="phone" type="tel" value="01001234567"/>
        <select name="visaType"><option>سياحة</option><option>دراسة</option></select>
        <button type="submit">التالي</button>
      </form>`,
      '/booking/applicant',
    );
    const adapter = new AlmavivaSiteAdapter(ALMAVIVA_DEFAULT_CONFIG);
    const detection = adapter.detectPage(doc, url);
    const report = collectDiagnostics(doc, url, detection);
    expect(report.forms).toHaveLength(1);
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain('A12345678');
    expect(serialized).not.toContain('hunter2');
    expect(serialized).not.toContain('01001234567');
    expect(report.forms[0]?.inputs[0]?.name).toBe('passportNumber');
    expect(report.forms[0]?.selects[0]?.options).toEqual(['سياحة', 'دراسة']);
    expect(report.detectedState).toBe('APPLICANT_DETAILS');
  });

  it('collects semantic roles and data markers (names only, never values)', () => {
    const { doc, url } = page(
      `<div role="dialog" aria-label="اختيار الموعد" data-testid="slot-picker">
        <button data-action="next" data-user-id="SECRET-42">التالي</button>
        <input name="otp" data-aura-otp="" value="123456"/>
      </div>`,
      '/availability',
    );
    const adapter = new AlmavivaSiteAdapter(ALMAVIVA_DEFAULT_CONFIG);
    const detection = adapter.detectPage(doc, url);
    const report = collectDiagnostics(doc, url, detection);
    expect(report.host).toBe('127.0.0.1:4100');
    const roles = report.roles.map((r) => r.role);
    expect(roles).toContain('dialog');
    const markerNames = report.dataMarkers.map((m) => m.name);
    expect(markerNames).toContain('data-testid');
    expect(markerNames).toContain('data-action');
    expect(markerNames).toContain('data-aura-otp');
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain('SECRET-42');
    expect(serialized).not.toContain('123456');
  });

  it('caps diagnostics at 200 roles and 200 markers', () => {
    const { doc, url } = page(
      `<div>${'<span role="img"></span>'.repeat(300)}${'<i data-x=""></i>'.repeat(300)}</div>`,
      '/booking/parameters',
    );
    const adapter = new AlmavivaSiteAdapter(ALMAVIVA_DEFAULT_CONFIG);
    const detection = adapter.detectPage(doc, url);
    const report = collectDiagnostics(doc, url, detection);
    expect(report.roles.length).toBeLessThanOrEqual(200);
    expect(report.dataMarkers.length).toBeLessThanOrEqual(200);
  });
});