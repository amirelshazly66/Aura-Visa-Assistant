import { describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { BridgeServer } from './server/bridge-server';
import { WsBridge, type WsWebSocketLike } from './ws-bridge';
import { createMemorySecretStore } from './security';
import { buildEnvelope } from './bridge';
import { parseEnvelope, envelopeSchema } from '@aura/validation';

const EXTENSION_ORIGIN = 'chrome-extension://abcdefghijklmnop';

/** Node-side client factory that sends the Chrome extension Origin header. */
const wsWithOrigin = (url: string): WsWebSocketLike =>
  new WebSocket(url, { headers: { Origin: EXTENSION_ORIGIN } }) as unknown as WsWebSocketLike;

async function startServer(overrides: Partial<ConstructorParameters<typeof BridgeServer>[0]> = {}) {
  const server = new BridgeServer({
    port: 0,
    allowedOrigins: [EXTENSION_ORIGIN],
    secretStore: createMemorySecretStore(),
    ...overrides,
  });
  await server.start();
  return server;
}

function makeBridge(server: BridgeServer, iid: string, secret: string | null, label?: string) {
  return new WsBridge(server.url, iid, createMemorySecretStore(secret), {
    label,
    wsFactory: wsWithOrigin,
    reconnectDelayMs: 50_000,
  });
}

describe('envelope validation', () => {
  it('accepts a valid command envelope', () => {
    const env = buildEnvelope('d2c', 'iid-12345678', 'check_once', { attemptId: 'a1' }, 'req-1');
    expect(parseEnvelope(env)).not.toBeNull();
  });

  it('rejects wrong direction for kind', () => {
    const env = buildEnvelope('c2d', 'iid-12345678', 'check_once', { attemptId: 'a1' });
    expect(parseEnvelope(env)).toBeNull();
  });

  it('rejects unknown kind', () => {
    const env = buildEnvelope('d2c', 'iid-12345678', 'hack' as never, {});
    expect(parseEnvelope(env)).toBeNull();
  });

  it('rejects invalid payload', () => {
    const env = buildEnvelope('d2c', 'iid-12345678', 'check_once', { wrong: true });
    expect(parseEnvelope(env)).toBeNull();
  });

  it('rejects short installationId', () => {
    const env = buildEnvelope('d2c', 'x', 'ping', {});
    expect(parseEnvelope(env)).toBeNull();
  });

  it('rejects oversized content by schema', () => {
    const env = buildEnvelope('d2c', 'iid-12345678', 'set_label', { label: 'a'.repeat(10_000) });
    expect(parseEnvelope(env)).toBeNull();
  });

  it('accepts the preflight command with an empty payload', () => {
    const env = buildEnvelope('d2c', 'iid-12345678', 'preflight', {});
    expect(parseEnvelope(env)).not.toBeNull();
  });

  it('rejects preflight sent from the extension direction', () => {
    const env = buildEnvelope('c2d', 'iid-12345678', 'preflight', {});
    expect(parseEnvelope(env)).toBeNull();
  });
});

describe('bridge server pairing and messaging', () => {
  it('rejects connections from non-allowed origins', async () => {
    const server = await startServer();
    try {
      const result = await new Promise<boolean>((resolve) => {
        const ws = new WebSocket(server.url, { headers: { Origin: 'https://evil.example' } });
        ws.onclose = () => resolve(true);
        ws.onerror = () => resolve(false);
        setTimeout(() => resolve(false), 3000);
      });
      expect(result).toBe(true);
    } finally {
      await server.stop();
    }
  });

  it('pairs via dev auto-pair and exchanges messages', async () => {
    const receivedEvents: unknown[] = [];
    const server = await startServer({
      insecureDevAutoPair: true,
      onEvent: (_iid, env) => receivedEvents.push(env),
    });
    try {
      const bridge = makeBridge(server, 'iid-account-001', null, 'أحمد');
      await bridge.connect();
      expect(bridge.isConnected()).toBe(true);
      const secret = await bridge.secretStore.getSecret();
      expect(secret).toBeTruthy();

      const received = server.connectedInstallations();
      expect(received).toContain('iid-account-001');

      await bridge.send(buildEnvelope('c2d', 'iid-account-001', 'state_changed', {
        status: {
          accountId: 'acc-1',
          label: 'أحمد',
          profileId: 'profile-1',
          visaType: 'tourism-c',
          center: 'القاهرة',
          connected: true,
          profileState: 'READY',
          loginState: 'signed_in',
          workflowState: 'READY_FOR_AVAILABILITY',
          humanGate: 'none',
          warnings: [],
          updatedAt: new Date().toISOString(),
        },
      }));
      await new Promise((r) => setTimeout(r, 100));
      expect(receivedEvents).toHaveLength(1);
    } finally {
      await server.stop();
    }
  });

  it('authenticates returning client via hmac challenge', async () => {
    const store = createMemorySecretStore();
    const server = await startServer({ secretStore: store, insecureDevAutoPair: true });
    try {
      const first = makeBridge(server, 'iid-account-002', null);
      await first.connect();
      const secret = await first.secretStore.getSecret();
      expect(secret).toBeTruthy();

      // simulate reconnection of the same installation with stored secret
      const second = makeBridge(server, 'iid-account-002', secret);
      await second.connect();
      expect(second.isConnected()).toBe(true);
    } finally {
      await server.stop();
    }
  });

  it('auto-pairs multiple independent installations', async () => {
    const server = await startServer({ insecureDevAutoPair: true });
    try {
      const a = makeBridge(server, 'iid-account-009', null);
      const b = makeBridge(server, 'iid-account-010', null);
      await a.connect();
      await b.connect();
      expect(a.isConnected()).toBe(true);
      expect(b.isConnected()).toBe(true);
      expect(server.connectedInstallations()).toEqual(
        expect.arrayContaining(['iid-account-009', 'iid-account-010']),
      );

      // a reconnecting with its own stored secret still pairs while b stays
      // connected (secrets are per-installation, not shared)
      const secretA = await a.secretStore.getSecret();
      expect(secretA).toBeTruthy();
      const a2 = makeBridge(server, 'iid-account-009', secretA);
      await a2.connect();
      expect(a2.isConnected()).toBe(true);
      expect(b.isConnected()).toBe(true);
    } finally {
      await server.stop();
    }
  });

  it('rejects a client with a wrong secret', async () => {
    const store = createMemorySecretStore('correct-horse-battery-staple');
    const server = await startServer({ secretStore: store });
    try {
      const bridge = makeBridge(server, 'iid-account-003', 'wrong-secret');
      await bridge.connect().catch(() => undefined);
      expect(bridge.isConnected()).toBe(false);
    } finally {
      await server.stop();
    }
  });

  it('supports the pairing-code flow', async () => {
    let shownCode = '';
    const server = await startServer({
      onPairingCode: (_iid, code) => {
        shownCode = code;
      },
    });
    try {
      let codeRequested = false;
      const bridge = new WsBridge(server.url, 'iid-account-004', createMemorySecretStore(null), {
        wsFactory: wsWithOrigin,
        reconnectDelayMs: 50_000,
        onPairingCodeRequest: () => {
          codeRequested = true;
          bridge.submitPairingCode(shownCode);
        },
      });
      await bridge.connect();
      expect(codeRequested).toBe(true);
      expect(bridge.isConnected()).toBe(true);
      expect(await bridge.secretStore.getSecret()).toBeTruthy();
    } finally {
      await server.stop();
    }
  });

  it('rejects wrong pairing code', async () => {
    const server = await startServer({
      onPairingCode: () => undefined,
    });
    try {
      const bridge = new WsBridge(server.url, 'iid-account-005', createMemorySecretStore(null), {
        wsFactory: wsWithOrigin,
        reconnectDelayMs: 50_000,
        onPairingCodeRequest: () => bridge.submitPairingCode('WRONG1'),
      });
      await bridge.connect().catch(() => undefined);
      expect(bridge.isConnected()).toBe(false);
    } finally {
      await server.stop();
    }
  });

  it('rejects command kinds sent from the extension', async () => {
    const events: unknown[] = [];
    const server = await startServer({
      insecureDevAutoPair: true,
      onEvent: (_iid, env) => events.push(env),
    });
    try {
      const bridge = makeBridge(server, 'iid-account-006', null);
      await bridge.connect();
      await bridge.send(buildEnvelope('c2d', 'iid-account-006', 'check_once', { attemptId: 'x' }));
      await new Promise((r) => setTimeout(r, 100));
      expect(events).toHaveLength(0);
    } finally {
      await server.stop();
    }
  });

  it('forwards extension response envelopes to onEvent with the requestId', async () => {
    const events: unknown[] = [];
    const server = await startServer({
      insecureDevAutoPair: true,
      onEvent: (_iid, env) => events.push(env),
    });
    try {
      const bridge = makeBridge(server, 'iid-account-006', null);
      await bridge.connect();
      await bridge.send(
        buildEnvelope('c2d', 'iid-account-006', 'response', { ok: true, result: { report: { eligible: true } } }, 'preflight-req-1'),
      );
      await new Promise((r) => setTimeout(r, 100));
      expect(events).toHaveLength(1);
      const env = envelopeSchema.parse(events[0]);
      expect(env.kind).toBe('response');
      expect(env.requestId).toBe('preflight-req-1');
    } finally {
      await server.stop();
    }
  });

  it('sends desktop commands to the extension', async () => {
    const server = await startServer({ insecureDevAutoPair: true });
    try {
      const bridge = makeBridge(server, 'iid-account-007', null);
      const received: unknown[] = [];
      bridge.subscribe((env) => received.push(env));
      await bridge.connect();

      const sent = await server.sendCommand('iid-account-007', 'check_once', { attemptId: 'attempt-1' });
      expect(sent).toBe(true);
      await new Promise((r) => setTimeout(r, 100));
      expect(received).toHaveLength(1);
      const env = envelopeSchema.parse(received[0]);
      expect(env.kind).toBe('check_once');
      expect(env.direction).toBe('d2c');
    } finally {
      await server.stop();
    }
  });

  it('rejects garbage payloads and closes the connection', async () => {
    const server = await startServer({ insecureDevAutoPair: true });
    try {
      const bridge = makeBridge(server, 'iid-account-008', null);
      await bridge.connect();
      await bridge.send({ version: 1, direction: 'c2d', installationId: 'iid-account-008', kind: 'not-a-kind', payload: {}, sentAt: new Date().toISOString() } as never);
      await new Promise((r) => setTimeout(r, 200));
      expect(bridge.isConnected()).toBe(false);
    } finally {
      await server.stop();
    }
  });
});