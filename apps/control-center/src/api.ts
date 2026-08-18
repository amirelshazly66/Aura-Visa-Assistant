/**
 * Thin wrapper over the Tauri IPC surface.
 * Falls back to stubs when running in a plain browser (vite dev without Tauri).
 */

export interface Profile {
  id: string;
  label: string;
  center: string;
  visaType: string;
  enabled: boolean;
  intervalSeconds: number;
  maxPerMinute: number;
  installationId: string;
  lastState: string;
  lastHumanGate: string;
  lastLoginState: string;
  lastRoute: string;
  lastDetectionReason: string;
  lastAvailabilityStatus: string;
  lastUpdatedAt: string;
  /** extension ONLINE (live): bound && bridge client connected */
  connected: boolean;
}

export interface InstallationInfo {
  installationId: string;
  shortId: string;
  boundProfileId: string;
}

export interface GlobalState {
  emergencyStop: boolean;
  connectedInstallations: string[];
  checksLastMinute: number;
  bridgePort: number;
}

export interface LogEntry {
  ts: string;
  level: 'debug' | 'info' | 'warning' | 'error';
  message: string;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

const inTauri = (): boolean => typeof window.__TAURI_INTERNALS__ !== 'undefined';

const invoke = async <T,>(cmd: string, args: Record<string, unknown> = {}): Promise<T> => {
  if (!inTauri()) {
    throw new Error('not running inside the Tauri shell');
  }
  const { invoke: tauriInvoke } = await import('@tauri-apps/api/core');
  return tauriInvoke<T>(cmd, args);
};

export const api = {
  getProfiles: (): Promise<Profile[]> => invoke('get_profiles'),
  addProfile: (label: string, center: string, visaType: string): Promise<Profile> =>
    invoke('add_profile', { label, center, visaType }),
  removeProfile: (id: string): Promise<void> => invoke('remove_profile', { id }),
  setScheduler: (id: string, enabled: boolean, intervalSeconds: number, maxPerMinute: number): Promise<void> =>
    invoke('set_scheduler', { id, enabled, intervalSeconds, maxPerMinute }),
  globalStop: (stop: boolean): Promise<void> => invoke('global_stop', { stop }),
  getGlobalState: (): Promise<GlobalState> => invoke('get_global_state'),
  getLogs: (): Promise<LogEntry[]> => invoke('get_logs'),
  submitPairingCode: (code: string): Promise<void> => invoke('submit_pairing_code', { code }),
  focusBrowser: (url: string): Promise<void> => invoke('focus_browser', { url }),
  getInstallations: (): Promise<InstallationInfo[]> => invoke('get_installations'),
  bindProfile: (id: string, installationId: string): Promise<void> =>
    invoke('bind_profile', { id, installationId }),
  unbindProfile: (id: string): Promise<void> => invoke('unbind_profile', { id }),
  /** operator actions (Phase 1 MVP) - all target the bound extension */
  preflightProfile: (id: string): Promise<unknown> => invoke('preflight_profile', { id }),
  prepareProfile: (id: string): Promise<unknown> => invoke('prepare_profile', { id }),
  checkOnceProfile: (id: string): Promise<unknown> => invoke('check_once_profile', { id }),
  stopProfile: (id: string): Promise<boolean> => invoke('stop_profile', { id }),
  focusAccount: (id: string): Promise<boolean> => invoke('focus_account', { id }),
};

export { inTauri };