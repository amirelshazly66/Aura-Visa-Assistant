/**
 * Preflight ("فحص الجاهزية") report: produced by the extension, shown in the
 * control center and the side panel. Crosses the protocol bridge as the
 * response payload of the `preflight` command.
 */

import type { SimpleStatus } from './simple-status';

export interface PreflightItem {
  /** stable id used by tests + UI keys */
  id: string;
  /** Arabic operator-facing label */
  labelAr: string;
  ok: boolean;
  /** optional short Arabic detail (never sensitive) */
  detail?: string;
}

export interface PreflightReport {
  checkedAt: string;
  /** true ONLY when every item passes (genuinely eligible) */
  eligible: boolean;
  items: PreflightItem[];
  workflowState: string;
  loginState: string;
  humanGate: string;
  route: string;
  host: string;
  simpleStatus: SimpleStatus;
}

/** The exact items every preflight report must contain, in order. */
export const PREFLIGHT_ITEM_IDS = [
  'backend',
  'extension',
  'page',
  'host',
  'auth',
  'page-known',
  'human',
  'ready',
] as const;
