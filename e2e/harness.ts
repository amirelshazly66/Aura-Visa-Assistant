import http from 'node:http';
import { BridgeServer } from '../packages/protocol/src/server/bridge-server';
import { createMemorySecretStore } from '../packages/protocol/src/security';
import { startSimulator } from '../mock/almaviva-simulator/src/server';
import type { Envelope } from '@aura/validation';

/**
 * E2E harness: mock Almaviva simulator + reference bridge server + a small
 * HTTP control API the Playwright specs poll and drive.
 *
 * Ports (fixed, local dev only):
 *   - 4100 simulator
 *   - 8765 bridge (ws)
 *   - 8799 control API (http)
 */

const SIM_PORT = 4100;
const BRIDGE_PORT = 8765;
const CTRL_PORT = 8799;

const events: Envelope[] = [];
let cursor = 0;

async function main(): Promise<void> {
  const simulator = await startSimulator(SIM_PORT);

  const bridge = new BridgeServer({
    port: BRIDGE_PORT,
    allowedOrigins: [],
    allowAnyExtensionOrigin: true,
    insecureDevAutoPair: true,
    secretStore: createMemorySecretStore(),
    onEvent: (_iid, env) => {
      events.push(env);
    },
  });
  await bridge.start();

  const ctrl = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', `http://127.0.0.1:${CTRL_PORT}`);
    const json = (code: number, body: unknown): void => {
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };

    if (url.pathname === '/health') {
      json(200, { ok: true, simulator: simulator.url, bridge: bridge.url });
      return;
    }

    if (url.pathname === '/installed') {
      json(200, { installations: bridge.connectedInstallations() });
      return;
    }

    if (url.pathname === '/reset' && req.method === 'POST') {
      events.length = 0;
      cursor = 0;
      json(200, { ok: true });
      return;
    }

    if (url.pathname === '/events' && req.method === 'GET') {
      const since = Number(url.searchParams.get('since') ?? 0);
      const next = Math.max(since, cursor);
      json(200, { events: events.slice(next), cursor: events.length });
      return;
    }

    if (url.pathname === '/command' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', async () => {
        try {
          const parsed = JSON.parse(body) as {
            installationId: string;
            kind:
              | 'check_once'
              | 'stop'
              | 'get_state'
              | 'ping'
              | 'prepare'
              | 'refresh_state'
              | 'preflight'
              | 'focus_page';
            payload?: Record<string, unknown>;
            requestId?: string;
          };
          const sent = await bridge.sendCommand(
            parsed.installationId,
            parsed.kind,
            parsed.payload ?? {},
            parsed.requestId,
          );
          json(200, { sent });
        } catch (e) {
          json(400, { error: String(e) });
        }
      });
      return;
    }

    if (url.pathname === '/set-availability' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body) as { availability: 'none' | 'slots' | 'no_slots' };
          simulator.setAvailability(parsed.availability);
          json(200, { availability: simulator.state.availability });
        } catch {
          json(400, { error: 'bad body' });
        }
      });
      return;
    }

    json(404, { error: 'not found' });
  });

  await new Promise<void>((resolve) => ctrl.listen(CTRL_PORT, '127.0.0.1', resolve));
  console.log(`[harness] simulator=${simulator.url} bridge=${bridge.url} ctrl=http://127.0.0.1:${CTRL_PORT}`);
}

void main();