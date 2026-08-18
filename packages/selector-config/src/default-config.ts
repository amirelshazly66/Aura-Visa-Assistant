import type { SiteConfig } from '@aura/validation';

/**
 * Bundled (local) selector configuration - DATA ONLY.
 *
 * IMPORTANT: current selectors are aligned with the MOCK simulator DOM.
 * Live-site selectors are intentionally NOT guessed: they will be produced
 * during PHASE 8 (LIVE_MAPPING) using SITE_DIAGNOSTICS and stored here
 * as a signed config update (signature field reserved, not yet enforced).
 */

export const ALMAVIVA_DEFAULT_CONFIG: SiteConfig = {
  siteId: 'almaviva',
  baseUrl: 'https://egy.almaviva-visa.it/',
  configVersion: 1,
  pages: [
    {
      route: 'home',
      urlMatches: ['/'],
      elements: {
        loginLink: { textCandidates: ['تسجيل الدخول', 'Login', 'Accedi'] },
        registerLink: { textCandidates: ['إنشاء حساب', 'Register', 'Registrati'] },
      },
    },
    {
      route: 'login',
      urlMatches: ['/login'],
      elements: {
        loginForm: { role: 'form', structural: ['form[data-aura="login"]'] },
        usernameInput: { name: 'username', ariaLabel: 'Username' },
        passwordInput: { name: 'password' },
        submitButton: { role: 'button', textCandidates: ['تسجيل الدخول', 'Login', 'Accedi'] },
      },
    },
    {
      route: 'otp',
      urlMatches: ['/otp'],
      elements: {
        otpInput: { name: 'otp', ariaLabel: 'One Time Password' },
        verifyButton: { role: 'button', textCandidates: ['تحقق', 'Verify', 'Verifica'] },
      },
    },
    {
      route: 'parameters',
      urlMatches: ['/booking/parameters'],
      elements: {
        visaTypeSelect: { name: 'visaType' },
        centerSelect: { name: 'center' },
        scheduleField: { name: 'schedule' },
        nextButton: { role: 'button', textCandidates: ['التالي', 'Next', 'Avanti'] },
      },
    },
    {
      route: 'terms',
      urlMatches: ['/booking/terms'],
      elements: {
        termsCheckbox: { name: 'acceptTerms' },
        acceptButton: { role: 'button', textCandidates: ['أوافق', 'Accept', 'Accetto'] },
      },
    },
    {
      route: 'applicant',
      urlMatches: ['/booking/applicant'],
      elements: {
        firstNameInput: { name: 'firstName' },
        lastNameInput: { name: 'lastName' },
        nextButton: { role: 'button', textCandidates: ['التالي', 'Next', 'Avanti'] },
      },
    },
    {
      route: 'passport',
      urlMatches: ['/booking/passport'],
      elements: {
        passportNumberInput: { name: 'passportNumber' },
        expiryInput: { name: 'passportExpiry' },
        phoneInput: { name: 'phone' },
        emailInput: { name: 'email' },
        nextButton: { role: 'button', textCandidates: ['التالي', 'Next', 'Avanti'] },
      },
    },
    {
      route: 'documents',
      urlMatches: ['/booking/documents'],
      elements: {
        documentInput: { structural: ['input[type="file"]'] },
        uploadButton: { role: 'button', textCandidates: ['رفع', 'Upload', 'Carica'] },
        continueButton: { role: 'button', textCandidates: ['متابعة', 'Continue', 'Continua'] },
      },
    },
    {
      route: 'availability',
      urlMatches: ['/booking/availability'],
      elements: {
        availabilityContainer: { structural: ['[data-aura="availability"]'] },
        checkAvailabilityButton: {
          role: 'button',
          textCandidates: ['تحقق من التوفر', 'Check availability', 'Verifica disponibilità'],
        },
      },
    },
    {
      route: 'captcha',
      urlMatches: ['/booking/captcha'],
      elements: {
        captchaFrame: { structural: ['iframe[src*="captcha"]', '[data-aura="captcha"]'] },
      },
    },
    {
      route: 'payment',
      urlMatches: ['/booking/payment'],
      elements: {
        paymentSummary: { structural: ['[data-aura="payment"]'] },
      },
    },
    {
      route: 'session-expired',
      urlMatches: ['/session-expired'],
      elements: {
        loginAgainButton: { role: 'button', textCandidates: ['تسجيل الدخول مرة أخرى', 'Login again'] },
      },
    },
    {
      route: 'rate-limited',
      urlMatches: ['/rate-limited'],
    },
    {
      route: 'security-warning',
      urlMatches: ['/security-warning'],
    },
    {
      route: 'unknown',
      urlMatches: ['/unknown'],
    },
    {
      route: 'network-error',
      urlMatches: ['/network-error'],
    },
  ],
  availability: {
    dayContainer: { structural: ['[data-aura="day"]'] },
    dayDateAttribute: 'data-date',
    slotContainer: { structural: ['[data-aura="slot"]'] },
    slotTimeAttribute: 'data-time',
    noSlotsTexts: ['لا توجد مواعيد متاحة', 'No appointments available', 'Nessun appuntamento disponibile'],
    slotsTexts: ['مواعيد متاحة', 'Available appointments', 'Appuntamenti disponibili'],
  },
  warnings: [
    {
      code: 'RATE_LIMIT',
      texts: ['محاولات كثيرة', 'too many attempts', 'troppi tentativi', 'rate limit'],
      severity: 'critical',
    },
    {
      code: 'SECURITY_CHALLENGE',
      texts: ['تحقق أمني', 'security check', 'verifica di sicurezza', 'unusual activity'],
      severity: 'critical',
    },
  ],
  sessionExpiredTexts: ['انتهت الجلسة', 'session expired', 'sessione scaduta', 'log in again'],
};

export const DEFAULT_SITE_CONFIG: SiteConfig = ALMAVIVA_DEFAULT_CONFIG;