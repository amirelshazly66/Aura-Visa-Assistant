import { WebSocketServer, type WebSocket, type RawData } from 'ws';
import type { Envelope } from '@aura/validation';
import { COMMAND_KINDS, EVENT_KINDS, PROTOCOL_MAX_MESSAGE_BYTES, parseEnvelope } from '@aura/validation';
import { buildEnvelope } from '../bridge';
import { hmacSha256Hex, randomHex, randomPairingCode, timingSafeEqual, type SecretStore } from '../security';

export interface BridgeServerOptions {
  port: number;
  host?: string;
  /** chrome-extension://<id> origins allowed to connect */
  allowedOrigins: string[];
  /** shared secret store for known installations */
  secretStore: SecretStore;
  /**
   * DEV ONLY. Accepts the first connection from an unknown installationId
   * without a pairing code. Loopback transport only. Never enable in production.
   */
  insecureDevAutoPair?: boolean;
  /**
   * DEV ONLY. Accepts any chrome-extension:// origin (no exact ID check).
   * Required by the Playwright E2E harness, where the extension ID is
   * generated per browser profile. Never enable in production.
   */
  allowAnyExtensionOrigin?: boolean;
  /** called with a fresh code when a client needs to pair */
  onPairingCode?: (installationId: string, code: string) => void;
  /** called for every validated inbound event from an extension */
  onEvent?: (installationId: string, envelope: Envelope) => void;
  /** command handler (server -> extension commands). Return a response payload. */
  onCommand?: (installationId: string, envelope: Envelope) => Promise<unknown> | unknown;
  log?: (level: 'info' | 'warning' | 'error', message: string) => void;
}

interface ClientState {
  ws: WebSocket;
  installationId: string | null;
  nonce: string;
  paired: boolean;
}

/**
 * Reference bridge server (Node).
 * The Tauri backend re-implements the same protocol in Rust; tests and the
 * mock desktop harness use this implementation.
 */
export class BridgeServer {
  private wss: WebSocketServer | null = null;
  private clients = new Map<WebSocket, ClientState>();
  private pairingCodes = new Map<string, { code: string; expiresAt: number }>();
  private readonly host: string;
  private port: number;
  private _url: string | null = null;

  constructor(private readonly options: BridgeServerOptions) {
    this.host = options.host ?? '127.0.0.1';
    this.port = options.port;
  }

  get url(): string {
    if (this._url) return this._url;
    return `ws://${this.host}:${this.port}`;
  }

  async start(): Promise<void> {
    const server = new WebSocketServer({ host: this.host, port: this.port, maxPayload: PROTOCOL_MAX_MESSAGE_BYTES });
    this.wss = server;
    server.on('connection', (ws, req) => this.handleConnection(ws, req.headers.origin ?? null));
    await new Promise<void>((resolve) => server.once('listening', resolve));
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('bridge server failed to bind');
    this.port = addr.port;
    this._url = `ws://${this.host}:${this.port}`;
  }

  async stop(): Promise<void> {
    for (const c of this.clients.values()) {
      c.ws.close();
    }
    this.clients.clear();
    if (this.wss) {
      const wss = this.wss;
      this.wss = null;
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    }
  }

  private log(level: 'info' | 'warning' | 'error', message: string): void {
    this.options.log?.(level, message);
  }

  private handleConnection(ws: WebSocket, origin: string | null): void {
    const allowed =
      this.options.allowAnyExtensionOrigin === true
        ? origin?.startsWith('chrome-extension://') === true
        : origin !== null && this.options.allowedOrigins.includes(origin);
    if (!allowed) {
      this.log('warning', `rejected connection from origin ${origin ?? '(none)'}`);
      ws.close(1008, 'origin not allowed');
      return;
    }
    const state: ClientState = {
      ws,
      installationId: null,
      nonce: randomHex(16),
      paired: false,
    };
    this.clients.set(ws, state);
    ws.send(JSON.stringify({ t: 'hello_request' }));

    ws.on('message', (data: RawData) => {
      void this.handleMessage(state, data.toString());
    });
    ws.on('close', () => {
      this.clients.delete(ws);
    });
    ws.on('error', () => {
      this.clients.delete(ws);
    });
  }

  private async handleMessage(state: ClientState, raw: string): Promise<void> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      state.ws.close(1003, 'invalid json');
      return;
    }
    const obj = parsed as Record<string, unknown>;

    if (typeof obj.t === 'string') {
      await this.handleTransport(state, obj as { t: string; [k: string]: unknown });
      return;
    }

    if (!state.paired) {
      state.ws.close(1008, 'not paired');
      return;
    }

    const env = parseEnvelope(parsed);
    if (!env) {
      state.ws.close(1008, 'invalid envelope');
      return;
    }
    if (env.direction !== 'c2d') {
      this.sendErrorResponse(state, env, 'invalid_direction', 'client may only send c2d events');
      return;
    }
    if (!EVENT_KINDS.includes(env.kind as (typeof EVENT_KINDS)[number])) {
      this.sendErrorResponse(state, env, 'not_allowed', `kind ${env.kind} not allowed from extension`);
      return;
    }
    if (env.kind === 'response') {
      // Extension replies to d2c commands (correlated via requestId).
      // Forward like any other c2d event - the desktop resolves pending
      // commands from these (mirrors the Rust bridge).
      this.options.onEvent?.(env.installationId, env);
      return;
    }
    this.options.onEvent?.(env.installationId, env);
  }

  private async handleTransport(state: ClientState, msg: { t: string; [k: string]: unknown }): Promise<void> {
    switch (msg.t) {
      case 'hello': {
        const iid = typeof msg.installationId === 'string' ? msg.installationId : null;
        if (!iid) {
          state.ws.close(1008, 'missing installationId');
          return;
        }
        state.installationId = iid;
        const secret = await this.options.secretStore.getSecret(iid);
        if (secret) {
          // known installation: require hmac proof
          state.nonce = randomHex(16);
          state.ws.send(JSON.stringify({ t: 'challenge', nonce: state.nonce }));
          return;
        }
        if (this.options.insecureDevAutoPair) {
          const freshSecret = randomHex(32);
          await this.options.secretStore.setSecret(freshSecret, iid);
          state.paired = true;
          state.ws.send(
            JSON.stringify({ t: 'paired', secret: freshSecret, installationId: iid }),
          );
          this.log('warning', `DEV AUTO-PAIR for ${iid}`);
          return;
        }
        const code = randomPairingCode();
        this.pairingCodes.set(iid, { code, expiresAt: Date.now() + 10 * 60_000 });
        this.options.onPairingCode?.(iid, code);
        state.ws.send(JSON.stringify({ t: 'pairing_code_required' }));
        return;
      }
      case 'challenge_response': {
        if (!state.installationId) {
          state.ws.close(1008, 'unexpected challenge_response');
          return;
        }
        const secret = await this.options.secretStore.getSecret(state.installationId);
        const hmac = await hmacSha256Hex(secret ?? '', state.nonce);
        if (typeof msg.nonceHmac !== 'string' || !timingSafeEqual(msg.nonceHmac, hmac)) {
          state.ws.close(1008, 'challenge failed');
          return;
        }
        state.paired = true;
        state.ws.send(JSON.stringify({ t: 'paired', installationId: state.installationId }));
        return;
      }
      case 'pairing_code': {
        const iid = typeof msg.installationId === 'string' ? msg.installationId : null;
        const code = typeof msg.code === 'string' ? msg.code.toUpperCase() : null;
        if (!iid || !code) {
          state.ws.close(1008, 'invalid pairing code message');
          return;
        }
        const expected = this.pairingCodes.get(iid);
        if (!expected || expected.expiresAt < Date.now() || !timingSafeEqual(code, expected.code)) {
          this.pairingCodes.delete(iid);
          state.ws.close(1008, 'bad pairing code');
          return;
        }
        this.pairingCodes.delete(iid);
        const freshSecret = randomHex(32);
        await this.options.secretStore.setSecret(freshSecret, iid);
        state.installationId = iid;
        state.paired = true;
        state.ws.send(JSON.stringify({ t: 'paired', secret: freshSecret, installationId: iid }));
        return;
      }
      default:
        state.ws.close(1008, 'unknown transport message');
    }
  }

  private sendErrorResponse(state: ClientState, env: Envelope, code: string, message: string): void {
    state.ws.send(
      JSON.stringify(
        buildEnvelope('d2c', env.installationId, 'response', {
          ok: false,
          error: { code, message },
        }, env.requestId),
      ),
    );
  }

  /**
   * Send a command to a connected extension.
   * Validates that the kind is a desktop->extension command.
   */
  async sendCommand(installationId: string, kind: (typeof COMMAND_KINDS)[number], payload: unknown, requestId?: string): Promise<boolean> {
    const client = Array.from(this.clients.values()).find(
      (c) => c.paired && c.installationId === installationId,
    );
    if (!client) return false;
    const env = buildEnvelope('d2c', installationId, kind, payload, requestId);
    client.ws.send(JSON.stringify(env));
    return true;
  }

  /** Broadcast a command to all paired extensions. */
  async broadcastCommand(kind: (typeof COMMAND_KINDS)[number], payload: unknown): Promise<number> {
    let sent = 0;
    for (const c of this.clients.values()) {
      if (!c.paired || !c.installationId) continue;
      const env = buildEnvelope('d2c', c.installationId, kind, payload);
      c.ws.send(JSON.stringify(env));
      sent++;
    }
    return sent;
  }

  connectedInstallations(): string[] {
    return Array.from(this.clients.values())
      .filter((c) => c.paired && c.installationId)
      .map((c) => c.installationId!);
  }
}