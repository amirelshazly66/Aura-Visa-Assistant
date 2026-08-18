/**
 * Diagnostic mode (SITE_DIAGNOSTICS=true, developer only).
 * Collects ONLY structural information - never input values.
 */

import type { PageDetectionExplanation } from './workflow-states';

export interface DiagInputInfo {
  type: string;
  name?: string;
  id?: string;
  ariaLabel?: string;
  placeholder?: string;
  required?: boolean;
}

export interface DiagSelectInfo {
  name?: string;
  id?: string;
  ariaLabel?: string;
  options: string[];
  selectedIndex?: number;
}

export interface DiagFormInfo {
  action?: string;
  method?: string;
  inputs: DiagInputInfo[];
  selects: DiagSelectInfo[];
}

export interface DiagButtonInfo {
  text: string;
  type?: string;
  id?: string;
  ariaLabel?: string;
}

/** Elements exposing an ARIA role (semantic structure, never values). */
export interface DiagRoleInfo {
  tag: string;
  role: string;
  /** aria-label, title, or first text fragment (sanitized, truncated) */
  name?: string;
}

/**
 * Data-* attribute markers: attribute NAME + element context + occurrence
 * count. Values are NEVER collected - names are enough for live mapping.
 */
export interface DiagDataMarker {
  /** data-attribute name (e.g. "data-testid") */
  name: string;
  /** element tag the marker appears on (first occurrence) */
  tag: string;
  count: number;
}

export interface DiagnosticsReport {
  capturedAt: string;
  urlPath: string;
  /** hostname[:port] of the page */
  host: string;
  pageTitle: string;
  /** route identifier from the page detector */
  route: string;
  detectedState: string;
  confidence: string;
  /** sanitized explanation of the detection (UNKNOWN_PAGE included) */
  explanation?: PageDetectionExplanation;
  /** adapter implementation version (semver) */
  adapterVersion: string;
  /** bundled selector config version */
  configVersion: number;
  forms: DiagFormInfo[];
  buttons: DiagButtonInfo[];
  /** select label texts (structural only) */
  labels: string[];
  /** ARIA-role elements (semantic structure) */
  roles: DiagRoleInfo[];
  /** data-* attribute names + counts (never values) */
  dataMarkers: DiagDataMarker[];
}

export const MAX_DIAGNOSTICS_BYTES = 256 * 1024;