import type { Envelope } from '@aura/validation';
import { parseEnvelope } from '@aura/validation';
import { buildEnvelope, type LocalBridge } from './bridge';
import { hmacSha256Hex, uuid, type SecretStore } from './security';

/** Node Buffer sniff (avoids hard dependency on node types in shared code). */
function isNodeBuffer(value: unknown): value is { toString(enc: string): string } {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { toString?: unknown }).toString === 'function' &&
    typeof (value as { byteLength?: unknown }).byteLength === 'number'
  );
}

export interface WsWebSocketLike {
  readyState: number;
  onopen: (() => void) | null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null;
  onerror: ((event: unknown) => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  close(): void;
  send(data: string): void;
}

export type WebSocketFactory = (url: string) => WsWebSocketLike;

export interface TransportMessage {
  t: string;
  [key: string]: unknown;
}

/**
 * Client side of the local bridge (runs in the extension service worker).
 *
 * Handshake (strictly sequential):
 *   server: hello_request
 *   client: hello {installationId, label, hasSecret}
 *   server (known iid + valid secret):   challenge {nonce}
 *     client: challenge_response {nonceHmac}  -> server: paired
 *   server (unknown iid, dev auto-pair): paired {secret, installationId}
 *   server (unknown iid, normal):        pairing_code_required
 *     client: pairing_code {code, installationId} -> server: paired {secret, installationId}
 *
 * After 'paired', only validated application envelopes are exchanged.
 */
export class WsBridge implements LocalBridge {
  private ws: WsWebSocketLike | null = null;
  private connected = false;
  private readonly listeners = new Set<(env: Envelope) => void>();
  private readonly stateListeners = new Set<(c: boolean) => void>();
  private connecting: Promise<void> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private closedByUser = false;
  private transportQueue: Array<(m: TransportMessage | null) => void> = [];
  private pairingCodeRequested = false;

  constructor(
    private readonly url: string,
    private readonly installationId: string,
    readonly secretStore: SecretStore,
    private readonly options: {
      wsFactory?: WebSocketFactory;
      label?: string;
      /** called when the operator must enter a pairing code shown by the desktop */
      onPairingCodeRequest?: () => void;
      reconnectDelayMs?: number;
    } = {},
  ) {}

  private get factory(): WebSocketFactory {
    return this.options.wsFactory ?? ((u: string) => new WebSocket(u) as unknown as WsWebSocketLike);
  }

  connect(): Promise<void> {
    if (this.connecting) return this.connecting;
    this.closedByUser = false;
    this.connecting = this.doConnect().finally(() => {
      this.connecting = null;
    });
    return this.connecting;
  }

  private async doConnect(): Promise<void> {
    this.ws?.close();
    const ws = this.factory(this.url);
    this.ws = ws;
    this.transportQueue = [];
    this.pairingCodeRequested = false;

    await new Promise<void>((resolve, reject) => {
      ws.onopen = () => resolve();
      ws.onerror = () => reject(new Error('websocket connection failed'));
      ws.onclose = () => {
        this.handleDisconnect();
      };
      ws.onmessage = (event) => {
        this.handleRaw(event.data);
      };
    });

    const first = await this.nextTransport();
    if (first?.t !== 'hello_request') {
      this.fail('unexpected handshake start');
      return;
    }

    const secret = await this.secretStore.getSecret();
    this.sendRaw(
      JSON.stringify({
        t: 'hello',
        installationId: this.installationId,
        label: this.options.label,
        hasSecret: secret !== null,
      }),
    );

    const reply = await this.nextTransport();
    if (!reply) {
      this.fail('no handshake reply');
      return;
    }

    if (reply.t === 'challenge') {
      if (!secret) {
        this.fail('server asked for hmac but no secret stored');
        return;
      }
      const hmac = await hmacSha256Hex(secret, String(reply.nonce));
      this.sendRaw(JSON.stringify({ t: 'challenge_response', nonceHmac: hmac }));
      const done = await this.nextTransport();
      if (done?.t !== 'paired') {
        this.fail('authentication failed');
        return;
      }
    } else if (reply.t === 'paired') {
      const newSecret = reply.secret;
      if (typeof newSecret === 'string' && newSecret.length > 0) {
        await this.secretStore.setSecret(newSecret);
      }
    } else if (reply.t === 'pairing_code_required') {
      this.pairingCodeRequested = true;
      const codePromise = this.waitForPairingCode();
      this.options.onPairingCodeRequest?.();
      const code = await codePromise;
      this.sendRaw(JSON.stringify({ t: 'pairing_code', code, installationId: this.installationId }));
      const done = await this.nextTransport();
      if (done?.t !== 'paired') {
        this.fail('pairing code rejected');
        return;
      }
      const newSecret = done.secret;
      if (typeof newSecret === 'string' && newSecret.length > 0) {
        await this.secretStore.setSecret(newSecret);
      }
    } else {
      this.fail('unexpected handshake message');
      return;
    }

    this.connected = true;
    this.stateListeners.forEach((l) => l(true));
  }

  private handleRaw(data: unknown): void {
    if (typeof data !== 'string' && !(data instanceof ArrayBuffer) && !isNodeBuffer(data)) return;
    const text = typeof data === 'string' ? data : Buffer.from(data as ArrayBuffer).toString('utf-8');
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return;
    }
    const obj = parsed as Record<string, unknown>;
    if (typeof obj.t === 'string') {
      this.deliverTransport(obj as unknown as TransportMessage);
      return;
    }
    const env = parseEnvelope(parsed);
    if (env) {
      this.listeners.forEach((l) => l(env));
    }
  }

  private deliverTransport(m: TransportMessage): void {
    const pending = this.transportQueue.shift();
    if (pending) {
      pending(m);
    } else {
      this.transportLateMessages.push(m);
    }
  }

  private transportLateMessages: TransportMessage[] = [];

  private nextTransport(): Promise<TransportMessage | null> {
    const late = this.transportLateMessages.shift();
    if (late) return Promise.resolve(late);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.transportQueue = this.transportQueue.filter((r) => r !== handler);
        resolve(null);
      }, 10_000);
      const handler = (m: TransportMessage | null) => {
        clearTimeout(timer);
        resolve(m);
      };
      this.transportQueue.push(handler);
    });
  }

  private pairingCodeWaiters: Array<(code: string) => void> = [];

  private waitForPairingCode(): Promise<string> {
    return new Promise<string>((resolve) => {
      this.pairingCodeWaiters.push(resolve);
    });
  }

  submitPairingCode(code: string): void {
    const waiters = this.pairingCodeWaiters.splice(0);
    for (const w of waiters) w(code);
  }

  get isAwaitingPairingCode(): boolean {
    return this.pairingCodeRequested && this.pairingCodeWaiters.length > 0;
  }

  private handleDisconnect(): void {
    this.connected = false;
    this.ws = null;
    this.transportQueue.forEach((r) => r(null));
    this.transportQueue = [];
    this.stateListeners.forEach((l) => l(false));
    this.scheduleReconnect();
  }

  private fail(reason: string): void {
    void reason;
    this.ws?.close();
    this.handleDisconnect();
  }

  private scheduleReconnect(): void {
    if (this.closedByUser) return;
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, this.options.reconnectDelayMs ?? 3000);
  }

  private sendRaw(data: string): void {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(data);
    }
  }

  disconnect(): void {
    this.closedByUser = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.connected = false;
    this.ws?.close();
    this.ws = null;
    this.stateListeners.forEach((l) => l(false));
  }

  isConnected(): boolean {
    return this.connected;
  }

  async send(envelope: Envelope): Promise<void> {
    if (!this.connected) throw new Error('bridge not connected');
    this.sendRaw(JSON.stringify(envelope));
  }

  subscribe(listener: (envelope: Envelope) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onStateChange(listener: (connected: boolean) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  health() {
    return { connected: this.connected, transport: 'ws' as const };
  }
}

export const newRequestId = (): string => uuid();

export const commandEnvelope = (
  installationId: string,
  kind: 'ping' | 'get_state' | 'refresh_state' | 'prepare' | 'check_once' | 'stop' | 'focus_page' | 'set_label',
  payload: unknown,
  requestId?: string,
): Envelope => buildEnvelope('d2c', installationId, kind, payload, requestId);