/** Typed chrome.storage helpers. */

export interface StoredState {
  'aura.installationId'?: string;
  'aura.secret'?: string;
  'aura.label'?: string;
  'aura.bridge.url'?: string;
  'aura.status'?: StoredStatus;
}

export interface StoredStatus {
  label: string;
  loginState: string;
  workflowState: string;
  humanGate: string;
  route: string;
  updatedAt: string;
  lastOperation?: string;
  lastResultAt?: string;
}

export async function storageGet<K extends keyof StoredState>(keys: K[]): Promise<Partial<StoredState>> {
  const out = await chrome.storage.local.get(keys);
  return out as Partial<StoredState>;
}

export async function storageSet(values: Partial<StoredState>): Promise<void> {
  await chrome.storage.local.set(values);
}

export async function storageRemove(keys: (keyof StoredState)[]): Promise<void> {
  await chrome.storage.local.remove(keys);
}