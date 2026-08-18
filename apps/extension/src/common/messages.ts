/** Typed messages between content script, background service worker, and side panel. */

import type {
  AvailabilityResult,
  DiagnosticsReport,
  PageDetection,
  PreflightReport,
} from '@aura/shared-types';

export type ContentToBackground =
  | { type: 'page_detected'; detection: PageDetection }
  | { type: 'availability_result'; result: AvailabilityResult; attemptId?: string }
  | { type: 'check_completed'; result: AvailabilityResult | null; ok: boolean; attemptId?: string }
  | { type: 'prepared'; ok: boolean; filled: string[] }
  | { type: 'focused'; ok: boolean }
  | { type: 'diag_report'; report: DiagnosticsReport }
  | { type: 'content_ready'; host: string; urlPath: string }
  | { type: 'log'; level: 'debug' | 'info' | 'warning' | 'error'; message: string };

export type BackgroundToContent =
  | { type: 'command'; command: 'check_once' | 'prepare' | 'stop' | 'focus_page' | 'refresh_state'; attemptId?: string; payload?: Record<string, unknown> }
  | { type: 'get_diag' }
  /** sent once the SW finished booting: content scripts re-report their page */
  | { type: 'sw_ready' };

export type BackgroundToPanel =
  | { type: 'panel_state'; snapshot: PanelSnapshot }
  | { type: 'panel_diag'; report: DiagnosticsReport | null }
  | { type: 'panel_preflight'; report: PreflightReport }
  | { type: 'panel_log'; level: string; message: string };

export type PanelToBackground =
  | { type: 'panel_get_state' }
  | { type: 'panel_command'; command: 'prepare' | 'check_once' | 'stop' | 'refresh_state' | 'focus_page' | 'preflight' }
  | { type: 'panel_set_label'; label: string }
  | { type: 'panel_set_bridge_url'; url: string }
  | { type: 'panel_get_diag' }
  | { type: 'panel_submit_pairing_code'; code: string };

/**
 * Side-panel snapshot (safe, sanitized, operator + developer facing).
 * Never contains credentials, OTPs, passport/phone/email, file paths,
 * payment data, cookies, or session tokens.
 */
export interface PanelSnapshot {
  /* ---- connection ---- */
  bridgeConnected: boolean;
  pairingState: 'paired' | 'pairing_code_required' | 'disconnected';
  installationId: string;
  accountId: string;
  bound: boolean;
  /** last protocol event kind observed (safe, e.g. "state_changed") */
  lastProtocolEvent: string;
  lastProtocolEventAt: string;
  lastErrorCode: string;

  /* ---- browser page ---- */
  host: string;
  urlPath: string;
  route: string;
  supportedSite: boolean;
  contentScriptActive: boolean;
  lastContentMessageAt: string;

  /* ---- account ---- */
  label: string;
  center: string;
  visaType: string;
  humanGate: string;

  /* ---- workflow ---- */
  workflowState: string;
  lastState: string;
  lastOperation: string;
  lastResultStatus: string;
  lastError: string;
  lastStateChangeAt: string;

  /* ---- availability ---- */
  lastAvailability?: AvailabilityResult;
  availabilityCheckedAt: string;

  /* ---- developer diagnostics ---- */
  diagnosticsEnabled: boolean;
  adapterVersion: string;
  configVersion: number;
  detectionReason: string;
  matchedRoute: string;
  expectedMarkers: string[];
  foundMarkers: string[];
  swStartedAt: string;
}

export interface ContentPing {
  ok: boolean;
  host: string;
  urlPath: string;
  route: string;
  state: string;
  explanation?: PageDetection['explanation'];
}