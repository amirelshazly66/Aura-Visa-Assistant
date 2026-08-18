import type { PageDetection, PageDetectionExplanation, WorkflowState } from '@aura/shared-types';
import type { PageConfig, SiteConfig } from '@aura/validation';
import { queryBySpec } from './element-query';
import { parseAvailability } from './availability-parser';
import { detectWarnings, detectSessionExpired } from './warnings-detector';

/** Route identifier -> workflow state (initial mapping; refined per page content). */
const ROUTE_STATE: Record<string, WorkflowState> = {
  home: 'SIGNED_OUT',
  login: 'SIGNED_OUT',
  otp: 'SIGNED_OUT',
  parameters: 'BOOKING_PARAMETERS',
  terms: 'NEEDS_TERMS_ACCEPTANCE',
  applicant: 'APPLICANT_DETAILS',
  passport: 'PASSPORT_DETAILS',
  documents: 'NEEDS_DOCUMENT_UPLOAD',
  availability: 'READY_FOR_AVAILABILITY',
  captcha: 'CAPTCHA_HANDOFF',
  payment: 'PAYMENT_HANDOFF',
  'session-expired': 'SESSION_EXPIRED',
  'rate-limited': 'RATE_LIMITED',
  'security-warning': 'SECURITY_WARNING',
  unknown: 'UNKNOWN_PAGE',
  'network-error': 'NETWORK_ERROR',
};

export const routeToState = (route: string): WorkflowState | undefined => ROUTE_STATE[route];

function findPageConfig(config: SiteConfig, url: URL): PageConfig | null {
  const path = url.pathname;
  for (const page of config.pages) {
    if (page.urlMatches.some((m) => path === m || path.startsWith(`${m}/`) || path.startsWith(`${m}?`))) {
      return page;
    }
  }
  return null;
}

function sanitizePath(url: URL): string {
  return url.pathname + url.search;
}

/** Loopback origins are allowed: the mock simulator runs on 127.0.0.1/localhost. */
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);

export const isAllowedOrigin = (url: URL, baseUrl: string): boolean => {
  const base = new URL(baseUrl);
  if (url.origin === base.origin) return true;
  return LOOPBACK_HOSTS.has(url.hostname) && (url.protocol === 'http:' || url.protocol === 'https:');
};

/**
 * Probe which of a page config's element markers actually exist in the DOM.
 * Marker names are sanitized config keys (data only, no values).
 */
function probeMarkers(doc: Document, page: PageConfig): { expected: string[]; found: string[] } {
  const expected = page.elements ? Object.keys(page.elements) : [];
  const found: string[] = [];
  for (const key of expected) {
    const spec = page.elements?.[key];
    if (!spec) continue;
    try {
      if (queryBySpec(doc.body, spec)) found.push(key);
    } catch {
      // invalid spec in config: report as not found
    }
  }
  return { expected, found };
}

function explain(
  reason: string,
  opts: { matchedRoute?: string; expected?: string[]; found?: string[] } = {},
): PageDetectionExplanation {
  return {
    reason,
    ...(opts.matchedRoute ? { matchedRoute: opts.matchedRoute } : {}),
    expectedMarkers: opts.expected ?? [],
    foundMarkers: opts.found ?? [],
  };
}

/**
 * Page detector. Pure function: document + url + config -> PageDetection.
 * Runs on every content-script start (rehydration) and after debounced mutations.
 * Every result carries a sanitized explanation (UNKNOWN_PAGE included) so
 * operators and developers can see WHY a page was classified as it was.
 */
export function detectPage(doc: Document, url: URL, config: SiteConfig): PageDetection {
  if (!isAllowedOrigin(url, config.baseUrl)) {
    return {
      urlPath: sanitizePath(url),
      route: '',
      state: 'OUTSIDE_TARGET_SITE',
      signatures: ['outside-origin'],
      confidence: 'high',
      title: sanitizeTitle(doc.title),
      explanation: explain('outside-origin', {
        expected: config.pages.map((p) => p.route),
      }),
    };
  }

  // Warnings take precedence over route classification.
  const warnings = detectWarnings(doc, config);
  const critical = warnings.find((w) => w.severity === 'critical');
  if (critical) {
    const state: WorkflowState =
      critical.code === 'RATE_LIMIT' ? 'RATE_LIMITED' : 'SECURITY_WARNING';
    return {
      urlPath: sanitizePath(url),
      route: 'warning',
      state,
      signatures: [critical.code.toLowerCase()],
      confidence: 'high',
      title: sanitizeTitle(doc.title),
      explanation: explain(critical.code.toLowerCase(), {
        expected: ['warning-marker'],
        found: [critical.code.toLowerCase()],
      }),
    };
  }

  if (detectSessionExpired(doc, config)) {
    return {
      urlPath: sanitizePath(url),
      route: 'session-expired',
      state: 'SESSION_EXPIRED',
      signatures: ['session-expired-text'],
      confidence: 'high',
      title: sanitizeTitle(doc.title),
      explanation: explain('session-expired-text', {
        expected: ['session-expired-text'],
        found: ['session-expired-text'],
      }),
    };
  }

  const page = findPageConfig(config, url);
  const signatures: string[] = [];
  const allRoutes = config.pages.map((p) => p.route);

  if (!page) {
    return {
      urlPath: sanitizePath(url),
      route: 'unknown',
      state: 'UNKNOWN_PAGE',
      signatures: ['no-route-match'],
      confidence: 'medium',
      title: sanitizeTitle(doc.title),
      explanation: explain('no-route-match', {
        expected: allRoutes,
      }),
    };
  }

  signatures.push(`route:${page.route}`);

  // Availability page: decide between pre-check and post-check states.
  if (page.route === 'availability') {
    const result = parseAvailability(doc, config);
    if (result) {
      return {
        urlPath: sanitizePath(url),
        route: 'availability',
        state: result.status === 'no_slots' ? 'NO_SLOTS' : 'SLOTS_AVAILABLE',
        signatures: [...signatures, `availability:${result.status}`],
        confidence: 'high',
        title: sanitizeTitle(doc.title),
        explanation: explain('availability-result', {
          matchedRoute: page.route,
          expected: ['availabilityContainer', 'dayContainer', 'slotContainer'],
          found: [`availability:${result.status}`],
        }),
      };
    }
    const checkButton = page.elements?.checkAvailabilityButton
      ? queryBySpec(doc.body, page.elements.checkAvailabilityButton)
      : null;
    if (checkButton) {
      return {
        urlPath: sanitizePath(url),
        route: 'availability',
        state: 'READY_FOR_AVAILABILITY',
        signatures: [...signatures, 'check-button'],
        confidence: 'high',
        title: sanitizeTitle(doc.title),
        explanation: explain('route-matched', {
          matchedRoute: page.route,
          expected: ['availabilityContainer', 'checkAvailabilityButton'],
          found: ['checkAvailabilityButton'],
        }),
      };
    }
    return {
      urlPath: sanitizePath(url),
      route: 'availability',
      state: 'UNKNOWN_PAGE',
      signatures: [...signatures, 'availability-unresolved'],
      confidence: 'low',
      title: sanitizeTitle(doc.title),
      explanation: explain('availability-unresolved', {
        matchedRoute: page.route,
        expected: ['availabilityContainer', 'checkAvailabilityButton'],
      }),
    };
  }

  // Home page: distinguish signed out vs signed in.
  if (page.route === 'home') {
    const loginLink = page.elements?.loginLink
      ? queryBySpec(doc.body, page.elements.loginLink)
      : null;
    const state: WorkflowState = loginLink ? 'SIGNED_OUT' : 'AUTHENTICATED';
    return {
      urlPath: sanitizePath(url),
      route: 'home',
      state,
      signatures: [...signatures, loginLink ? 'login-link-present' : 'login-link-absent'],
      confidence: loginLink ? 'high' : 'medium',
      title: sanitizeTitle(doc.title),
      explanation: explain('route-matched', {
        matchedRoute: page.route,
        expected: ['loginLink'],
        found: loginLink ? ['loginLink'] : [],
      }),
    };
  }

  const baseState = routeToState(page.route);
  if (!baseState) {
    const markers = probeMarkers(doc, page);
    return {
      urlPath: sanitizePath(url),
      route: page.route,
      state: 'UNKNOWN_PAGE',
      signatures: [...signatures, 'unmapped-route'],
      confidence: 'low',
      title: sanitizeTitle(doc.title),
      explanation: explain('unmapped-route', {
        matchedRoute: page.route,
        expected: markers.expected,
        found: markers.found,
      }),
    };
  }

  // Ordinary route: markers are REQUIRED — a matched URL with none of the
  // expected elements is NOT the page we think it is (explain-why for operators).
  const markers = probeMarkers(doc, page);
  if (markers.expected.length > 0 && markers.found.length === 0) {
    return {
      urlPath: sanitizePath(url),
      route: page.route,
      state: 'UNKNOWN_PAGE',
      signatures: [...signatures, 'markers-missing'],
      confidence: 'low',
      title: sanitizeTitle(doc.title),
      explanation: explain('markers-missing', {
        matchedRoute: page.route,
        expected: markers.expected,
        found: markers.found,
      }),
    };
  }

  return {
    urlPath: sanitizePath(url),
    route: page.route,
    state: baseState,
    signatures,
    confidence: 'high',
    title: sanitizeTitle(doc.title),
    // refined human gate hints: OTP is still SIGNED_OUT state but needs OTP input
    humanGate: page.route === 'otp' ? 'otp' : undefined,
    explanation: explain('route-matched', {
      matchedRoute: page.route,
      expected: markers.expected,
      found: markers.found,
    }),
  };
}

function sanitizeTitle(title: string): string {
  return title.slice(0, 120);
}