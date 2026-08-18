/**
 * Workflow states for the AURA extension.
 * See docs/SITE_FLOW.md for the mapping of each state to the Almaviva UI.
 */

export const WORKFLOW_STATES = [
  'OUTSIDE_TARGET_SITE',
  'SIGNED_OUT',
  'AUTHENTICATED',
  'BOOKING_PARAMETERS',
  'NEEDS_TERMS_ACCEPTANCE',
  'APPLICANT_DETAILS',
  'NEEDS_APPLICANT_INPUT',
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
] as const;

export type WorkflowState = (typeof WORKFLOW_STATES)[number];

/**
 * States from which automation must NEVER continue automatically.
 * The system stops and requests human interaction.
 */
export const TERMINAL_STATES: readonly WorkflowState[] = [
  'UNKNOWN_PAGE',
  'RATE_LIMITED',
  'SECURITY_WARNING',
  'CAPTCHA_HANDOFF',
  'STOPPED',
] as const;

export const isTerminalState = (s: WorkflowState): boolean => TERMINAL_STATES.includes(s);

/** Profile lifecycle states (owned by the Control Center Profile Lifecycle Manager). */
export const PROFILE_STATES = [
  'CLOSED',
  'STARTING',
  'BROWSER_OPEN',
  'LOGIN_REQUIRED',
  'AUTHENTICATED',
  'READY',
  'RUNNING',
  'HUMAN_REQUIRED',
  'COOLDOWN',
  'DONE',
  'ERROR',
] as const;

export type ProfileState = (typeof PROFILE_STATES)[number];

export type LoginState = 'signed_in' | 'signed_out' | 'unknown';

/** Human gates at which the operator must interact with the real browser. */
export const HUMAN_GATES = [
  'login',
  'otp',
  'terms',
  'document_upload',
  'captcha',
  'payment',
  'none',
] as const;

export type HumanGate = (typeof HUMAN_GATES)[number];

export const VISA_TYPES = [
  'tourism-c',
  'study',
  'family-reunion',
  'business-c',
  're-entry-d',
] as const;

export type VisaType = (typeof VISA_TYPES)[number];

/** How a page was classified. */
export type DetectionCause =
  | 'mutation'
  | 'rehydration'
  | 'navigation'
  | 'command'
  | 'manual';

export type DetectionConfidence = 'high' | 'medium' | 'low';

/**
 * Result of the page detector (site-agnostic view).
 * The adapter produces this from the DOM; the workflow engine consumes it.
 */
export interface PageDetection {
  /** Sanitized URL path + query (no user data). */
  urlPath: string;
  /** Route identifier defined by the site adapter (e.g. "login", "availability"). */
  route: string;
  /** State inferred from this page. */
  state: WorkflowState;
  /** matched config keys / signature names (sanitized, data only). */
  signatures: string[];
  confidence: DetectionConfidence;
  /** optional page title (sanitized). */
  title?: string;
  /** optional refined human gate (e.g. "otp" while state stays SIGNED_OUT). */
  humanGate?: HumanGate;
  /** Developer-facing explanation of HOW this detection was made (sanitized). */
  explanation?: PageDetectionExplanation;
}

/**
 * Why the detector classified the page as it did. SAFE structural data only:
 * route ids, sanitized marker names, counts. Never page content values.
 */
export interface PageDetectionExplanation {
  /** short machine code, e.g. "no-route-match" | "route-matched" | "availability-unresolved" */
  reason: string;
  /** config route id that matched the URL (absent when none matched) */
  matchedRoute?: string;
  /** marker names the detector looked for (sanitized config keys) */
  expectedMarkers: string[];
  /** marker names actually found in the DOM */
  foundMarkers: string[];
}

/** Rehydrated snapshot derived when a content script starts after navigation/refresh. */
export interface RehydrationResult {
  detection: PageDetection;
  rehydratedAt: string;
  fromFreshScript: boolean;
}