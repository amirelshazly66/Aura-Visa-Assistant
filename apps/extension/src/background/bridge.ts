import { WsBridge } from '@aura/protocol';
import type { Envelope } from '@aura/validation';
import { buildEnvelope, type SecretStore } from '@aura/protocol';
import { storageGet, storageSet } from '../common/storage';

/**
 * chrome.storage-backed secret store for the WS bridge.
 */
export class ChromeSecretStore implements SecretStore {
  async getSecret(_installationId?: string): Promise<string | null> {
    const stored = await storageGet(['aura.secret']);
    const secret = stored['aura.secret'];
    return typeof secret === 'string' && secret.length > 0 ? secret : null;
  }
  async setSecret(secret: string, _installationId?: string): Promise<void> {
    await storageSet({ 'aura.secret': secret });
  }
  async clearSecret(_installationId?: string): Promise<void> {
    await storageSet({ 'aura.secret': undefined });
  }
}

export interface BridgeManagerOptions {
  installationId: string;
  label: () => string;
  onCommand: (envelope: Envelope) => Promise<void> | void;
  onConnectionChange: (connected: boolean) => void;
  onPairingCodeRequest: () => void;
  onStateRequested: () => void;
}

/**
 * Owns the WsBridge lifecycle inside the service worker:
 * resolves the bridge URL (storage override > build default),
 * reconnects on wake, routes commands to the handler.
 */
export class BridgeManager {
  private bridge: WsBridge | null = null;
  private listeners = new Set<(env: Envelope) => void>();

  constructor(private readonly options: BridgeManagerOptions) {}

  get url(): string {
    return __AURA_BRIDGE_URL__;
  }

  async ensureConnected(): Promise<void> {
    if (this.bridge?.isConnected()) return;
    const stored = await storageGet(['aura.bridge.url']);
    const url = (stored['aura.bridge.url'] as string | undefined) ?? this.url;

    const bridge = new WsBridge(
      url,
      this.options.installationId,
      new ChromeSecretStore(),
      {
        label: this.options.label(),
        onPairingCodeRequest: this.options.onPairingCodeRequest,
        reconnectDelayMs: 5000,
      },
    );
    this.bridge = bridge;

    bridge.subscribe((env) => {
      this.listeners.forEach((l) => l(env));
      void this.options.onCommand(env);
    });
    bridge.onStateChange((connected) => {
      if (connected) {
        // desktop is back - push current state immediately
        this.options.onStateRequested();
      }
      this.options.onConnectionChange(connected);
    });

    try {
      await bridge.connect();
    } catch {
      // reconnect scheduling is internal to WsBridge
    }
  }

  async send(eventKind: 'state_changed' | 'availability_result' | 'human_required' | 'warning' | 'log', payload: unknown): Promise<void> {
    if (!this.bridge?.isConnected()) return;
    const env = buildEnvelope('c2d', this.options.installationId, eventKind, payload);
    await this.bridge.send(env);
  }

  async sendResponse(requestId: string | undefined, payload: unknown): Promise<void> {
    if (!this.bridge?.isConnected()) return;
    const env = buildEnvelope('c2d', this.options.installationId, 'response', payload, requestId);
    await this.bridge.send(env);
  }

  subscribe(listener: (env: Envelope) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  isConnected(): boolean {
    return this.bridge?.isConnected() ?? false;
  }

  submitPairingCode(code: string): void {
    this.bridge?.submitPairingCode(code);
  }

  get awaitingPairingCode(): boolean {
    return this.bridge?.isAwaitingPairingCode ?? false;
  }
}