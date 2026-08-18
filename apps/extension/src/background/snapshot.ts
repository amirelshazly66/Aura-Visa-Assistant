import type { PanelSnapshot } from '../common/messages';
import type { AccountStatus, AvailabilityResult, PageDetection } from '@aura/shared-types';

/** Pure inputs for building a panel snapshot — extracted so it is unit-testable. */
export interface SnapshotParts {
  bridgeConnected: boolean;
  awaitingPairingCode: boolean;
  installationId: string;
  accountId: string;
  bound: boolean;
  lastProtocolEvent: string;
  lastProtocolEventAt: string;
  lastErrorCode: string;
  detection: PageDetection | null;
  route: string;
  contentScriptActive: boolean;
  lastContentMessageAt: string;
  label: string;
  center: string;
  visaType: string;
  humanGate: AccountStatus['humanGate'];
  workflowState: string;
  lastState: string;
  lastOperation: string;
  lastResult: AvailabilityResult | null | undefined;
  lastError: string;
  lastStateChangeAt: string;
  availabilityCheckedAt: string;
  diagnosticsEnabled: boolean;
  adapterVersion: string;
  configVersion: number;
  swStartedAt: string;
}

export function buildPanelSnapshot(p: SnapshotParts): PanelSnapshot {
  const detection = p.detection;
  return {
    /* connection */
    bridgeConnected: p.bridgeConnected,
    pairingState: p.awaitingPairingCode
      ? 'pairing_code_required'
      : p.bridgeConnected
        ? 'paired'
        : 'disconnected',
    installationId: p.installationId,
    accountId: p.accountId,
    bound: p.bound,
    lastProtocolEvent: p.lastProtocolEvent,
    lastProtocolEventAt: p.lastProtocolEventAt,
    lastErrorCode: p.lastErrorCode,

    /* browser page */
    host: detection ? new URL(detection.urlPath, 'http://x').host : '',
    urlPath: detection?.urlPath ?? '',
    route: p.route,
    supportedSite: detection ? detection.state !== 'OUTSIDE_TARGET_SITE' : false,
    contentScriptActive: p.contentScriptActive,
    lastContentMessageAt: p.lastContentMessageAt,

    /* account */
    label: p.label,
    center: p.center,
    visaType: p.visaType,
    humanGate: p.humanGate,

    /* workflow */
    workflowState: p.workflowState,
    lastState: p.lastState,
    lastOperation: p.lastOperation,
    lastResultStatus: p.lastResult?.status ?? 'none',
    lastError: p.lastError,
    lastStateChangeAt: p.lastStateChangeAt,

    /* availability */
    lastAvailability: p.lastResult ?? undefined,
    availabilityCheckedAt: p.availabilityCheckedAt,

    /* developer diagnostics */
    diagnosticsEnabled: p.diagnosticsEnabled,
    adapterVersion: p.adapterVersion,
    configVersion: p.configVersion,
    detectionReason: detection?.explanation?.reason ?? '',
    matchedRoute: detection?.explanation?.matchedRoute ?? '',
    expectedMarkers: detection?.explanation?.expectedMarkers ?? [],
    foundMarkers: detection?.explanation?.foundMarkers ?? [],
    swStartedAt: p.swStartedAt,
  };
}