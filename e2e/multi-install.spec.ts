import { test, expect, chromium, type BrowserContext, type Page } from '@playwright/test';
import { resolve, dirname } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const EXTENSION_PATH = resolve(__dirname, '../apps/extension/dist');
const CTRL_BASE = 'http://127.0.0.1:8799';
const SIM_BASE = 'http://127.0.0.1:4100';

/**
 * Multi-install isolation: three separate browser profiles each running the
 * real extension, connected to ONE bridge. Verifies distinct installation
 * ids, per-installation event attribution, and no cross-talk of states.
 */

interface BridgeEvent {
  kind: string;
  installationId: string;
  payload: Record<string, unknown>;
}

const baselineIds = new Set<string>();
const claimed = new Set<string>();
let eventsCursor = 0;

async function readEvents(): Promise<BridgeEvent[]> {
  const res = await fetch(`${CTRL_BASE}/events?since=${eventsCursor}`);
  const body = (await res.json()) as { events: BridgeEvent[]; cursor: number };
  eventsCursor = body.cursor;
  return body.events;
}

async function launchContext(): Promise<{ context: BrowserContext; page: Page }> {
  const userDataDir = mkdtempSync(resolve(tmpdir(), 'aura-e2e-multi-'));
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`],
  });
  const page = context.pages()[0] ?? (await context.newPage());
  return { context, page };
}

/**
 * Claim the installation id of a freshly launched context by waiting until
 * ITS OWN state_changed arrives with the expected workflow state. Any
 * extension already connected before this test (the worker fixture) is in
 * `baselineIds` and can never be claimed.
 */
async function claimByState(tag: string, expectedState: string, ctx?: { context: BrowserContext; page: Page }): Promise<string> {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    const batch = await readEvents();
    for (const e of batch) {
const st = (e.payload.status as { workflowState?: string } | undefined)?.workflowState ?? '';
      if (
        e.kind === 'state_changed' &&
        e.installationId &&
        !baselineIds.has(e.installationId) &&
        !claimed.has(e.installationId) &&
        st === expectedState
      ) {
        claimed.add(e.installationId);
        return e.installationId;
      }
    }
    if (batch.length === 0) await new Promise((r) => setTimeout(r, 250));
  }
if (ctx) {
      const diag: Record<string, unknown> = {
        sws: ctx.context.serviceWorkers().map((s) => s.url()),
        pages: ctx.context.pages().map((p) => p.url()),
        htmlLen: (await ctx.page.content()).length,
      };
      for (const sw of ctx.context.serviceWorkers()) {
        try {
          diag[`sw:${sw.url().slice(-20)}`] = await sw.evaluate(() => (globalThis as Record<string, unknown>).__auraDebug ?? 'no-debug');
        } catch (e) {
          diag[`sw:${sw.url().slice(-20)}`] = `evaluate-failed: ${String(e)}`;
        }
      }
      console.log(`[${tag}] DIAG ${JSON.stringify(diag)}`);
    }
  throw new Error(`extension [${tag}] never reported ${expectedState}`);
}

async function waitForState(installationId: string, state: string, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const e of await readEvents()) {
      if (
        e.kind === 'state_changed' &&
        e.installationId === installationId &&
        (e.payload.status as { workflowState?: string }).workflowState === state
      ) {
        return;
      }
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`timeout waiting for ${installationId}:${state}`);
}

const installed = async (): Promise<string[]> => {
  const res = await fetch(`${CTRL_BASE}/installed`);
  const body = (await res.json()) as { installations: string[] };
  return body.installations;
};

const sendCommand = async (installationId: string, kind: string, payload: Record<string, unknown> = {}): Promise<void> => {
  await fetch(`${CTRL_BASE}/command`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ installationId, kind, payload }),
  });
};

test.describe.serial('multi-install isolation', () => {
  const contexts: Array<{ context: BrowserContext; page: Page }> = [];

  test.afterEach(async () => {
    for (const c of contexts.splice(0)) await c.context.close();
  });

  test('three profiles connect with distinct ids and keep isolated states', async () => {
    // snapshot the ids of any pre-existing extensions (worker fixture) so the
    // three contexts below claim only their own ids
    for (const e of await readEvents()) {
      if (e.installationId) baselineIds.add(e.installationId);
    }

    // A: parameters page
    const A = await launchContext();
    contexts.push(A);
    await A.page.request.post(`${SIM_BASE}/login?account=acc-a`);
    await A.page.goto(`${SIM_BASE}/booking/parameters`);
    const AId = await claimByState('A', 'BOOKING_PARAMETERS', A);

    // B: availability page
    const B = await launchContext();
    contexts.push(B);
    await B.page.request.post(`${SIM_BASE}/login?account=acc-b`);
    await B.page.goto(`${SIM_BASE}/booking/availability`);
    const BId = await claimByState('B', 'READY_FOR_AVAILABILITY', B);

    // C: session-expired page
    const C = await launchContext();
    contexts.push(C);
    await C.page.goto(`${SIM_BASE}/session-expired`);
    const CId = await claimByState('C', 'SESSION_EXPIRED', C);

    const ids = [AId, BId, CId];
    expect(new Set(ids).size).toBe(3);

    const installations = await installed();
    for (const id of ids) expect(installations).toContain(id);

// no cross-talk: each installation's own event stream matches only its page
    const full = (await (await fetch(`${CTRL_BASE}/events?since=0`)).json()) as { events: BridgeEvent[] };
    const byInstallation = new Map<string, Set<string>>();
    for (const e of full.events) {
      if (e.kind !== 'state_changed' || !e.installationId) continue;
      if (!byInstallation.has(e.installationId)) byInstallation.set(e.installationId, new Set());
      byInstallation.get(e.installationId)!.add((e.payload.status as { workflowState?: string }).workflowState ?? '');
    }
    expect(byInstallation.get(AId)).toContain('BOOKING_PARAMETERS');
    expect(byInstallation.get(AId)).not.toContain('SESSION_EXPIRED');
    expect(byInstallation.get(BId)).toContain('READY_FOR_AVAILABILITY');
    expect(byInstallation.get(BId)).not.toContain('SESSION_EXPIRED');
    expect(byInstallation.get(CId)).toContain('SESSION_EXPIRED');
    expect(byInstallation.get(CId)).not.toContain('BOOKING_PARAMETERS');

    // commands route to the right installation: only B may produce a result
    const mark = (await (await fetch(`${CTRL_BASE}/events`)).json()) as { events: BridgeEvent[]; cursor: number };
    await sendCommand(BId, 'check_once', { attemptId: 'multi-b' });
    await waitForState(BId, 'SLOTS_AVAILABLE');

    await new Promise((r) => setTimeout(r, 1200));
    const sinceMark = (await (await fetch(`${CTRL_BASE}/events?since=${mark.cursor}`)).json()) as { events: BridgeEvent[] };
    const results = sinceMark.events.filter((e) => e.kind === 'availability_result');
    expect(results).toHaveLength(1);
    expect((results[0].payload as { attemptId?: string }).attemptId).toBe('multi-b');
  });
});
