import { chromium, type BrowserContext, type Page } from '@playwright/test';
import { test, expect, CTRL_BASE, SIM_BASE } from './fixtures';
import { resolve, dirname } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const EXTENSION_PATH = resolve(__dirname, '../apps/extension/dist');

/** Fixed item order of the preflight report (mirrors PREFLIGHT_ITEM_IDS). */
const PREFLIGHT_ITEM_IDS = [
  'backend',
  'extension',
  'page',
  'host',
  'auth',
  'page-known',
  'human',
  'ready',
] as const;

/**
 * Phase 1 single-account MVP regressions:
 *  - preflight (فحص الجاهزية): eligible only when genuinely ready
 *  - preflight reflects human gates / login / unknown pages
 *  - stop surfaces as توقف للحماية
 *  - focus_page boundaries: focuses, never navigates
 *  - availability results still land after operator check_once
 */

interface BridgeEvent {
  kind: string;
  installationId?: string;
  requestId?: string;
  payload: Record<string, unknown>;
}

class HarnessEvents {
  private cursor = 0;

  async read(): Promise<BridgeEvent[]> {
    const res = await fetch(`${CTRL_BASE}/events?since=${this.cursor}`);
    const body = (await res.json()) as { events: BridgeEvent[]; cursor: number };
    this.cursor = body.cursor;
    return body.events;
  }

  async mark(): Promise<number> {
    const res = await fetch(`${CTRL_BASE}/events`);
    const body = (await res.json()) as { events: BridgeEvent[]; cursor: number };
    return body.cursor;
  }

  async readFrom(since: number): Promise<BridgeEvent[]> {
    const res = await fetch(`${CTRL_BASE}/events?since=${since}`);
    const body = (await res.json()) as { events: BridgeEvent[]; cursor: number };
    return body.events;
  }

  async waitFor(
    predicate: (e: BridgeEvent) => boolean,
    opts: { timeoutMs?: number; label?: string } = {},
  ): Promise<BridgeEvent> {
    const timeoutMs = opts.timeoutMs ?? 20_000;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const res = await fetch(`${CTRL_BASE}/events?since=${this.cursor}`);
      const body = (await res.json()) as { events: BridgeEvent[]; cursor: number };
      const matchIndex = body.events.findIndex(predicate);
      if (matchIndex >= 0) {
        this.cursor = this.cursor + matchIndex + 1;
        return body.events[matchIndex];
      }
      await new Promise((r) => setTimeout(r, 250));
    }
    throw new Error(`timeout waiting for event: ${opts.label ?? predicate.toString()}`);
  }

  async waitForWorkflow(state: string, timeoutMs = 20_000): Promise<void> {
    await this.waitFor(
      (e) =>
        e.kind === 'state_changed' &&
        (e.payload.status as { workflowState?: string }).workflowState === state,
      { label: `state_changed:${state}`, timeoutMs },
    );
  }
}

const installationId = async (): Promise<string> => {
  const res = await fetch(`${CTRL_BASE}/events`);
  const body = (await res.json()) as { events: { installationId: string }[] };
  const first = body.events.find((e) => e.installationId);
  if (!first) throw new Error('no extension events yet');
  return first.installationId;
};

const sendCommand = async (
  kind: string,
  payload: Record<string, unknown> = {},
  requestId?: string,
  forInstallation?: string,
): Promise<unknown> => {
  const res = await fetch(`${CTRL_BASE}/command`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      installationId: forInstallation ?? (await installationId()),
      kind,
      payload,
      requestId,
    }),
  });
  return (await res.json()) as unknown;
};

/** A fresh browser profile with its own extension instance (own SW + engine). */
const launchContext = async (): Promise<{ context: BrowserContext; page: Page }> => {
  const userDataDir = mkdtempSync(resolve(tmpdir(), 'aura-e2e-mvp-'));
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: true,
    args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`],
  });
  const page = context.pages()[0] ?? (await context.newPage());
  return { context, page };
};

interface PreflightResult {
  ok?: boolean;
  result?: {
    report?: {
      checkedAt: string;
      eligible: boolean;
      items: { id: string; labelAr: string; ok: boolean; detail?: string }[];
      simpleStatus: string;
      workflowState: string;
      loginState: string;
      humanGate: string;
      route: string;
      host: string;
    };
  };
  error?: { code: string; message: string };
}

const runPreflight = async (events: HarnessEvents, requestId: string): Promise<PreflightResult> => {
  await sendCommand('preflight', {}, requestId);
  const resp = await events.waitFor(
    (e) => e.kind === 'response' && e.requestId === requestId,
    { label: `response:${requestId}`, timeoutMs: 25_000 },
  );
  return resp.payload as PreflightResult;
};

/** Convenience accessor for the report inside the response payload. */
const reportOf = (r: PreflightResult): PreflightResult['result'] extends { report?: infer R } ? R : never =>
  r.result?.report as never;

test.describe.serial('phase 1 single-account MVP', () => {
  let events: HarnessEvents;

  test.beforeEach(async () => {
    events = new HarnessEvents();
  });

  test('preflight is eligible only when the account is genuinely ready', async ({ extension }) => {
    const { page } = extension;
    await events.read();
    await page.goto(`${SIM_BASE}/booking/parameters`);
    await events.waitForWorkflow('BOOKING_PARAMETERS');
    await page.goto(`${SIM_BASE}/booking/availability`);
    await events.waitForWorkflow('READY_FOR_AVAILABILITY');

    const result = await runPreflight(events, 'preflight-ready-1');
    const report = reportOf(result);
    expect(report?.eligible).toBe(true);
    expect(report?.simpleStatus).toBe('ready');
    expect(report?.workflowState).toBe('READY_FOR_AVAILABILITY');
    expect(report?.items.map((i) => i.id)).toEqual([...PREFLIGHT_ITEM_IDS]);
    for (const item of report?.items ?? []) {
      expect(item.ok, `item ${item.id} must pass`).toBe(true);
    }
    expect(report?.host).toBe('127.0.0.1:4100');
  });

  test('preflight on the login page is NOT eligible and reports needs_login', async ({ extension }) => {
    const { page } = extension;
    await events.read();
    await page.goto(`${SIM_BASE}/login`);
    await events.waitForWorkflow('SIGNED_OUT');

    const result = await runPreflight(events, 'preflight-login-1');
    const report = reportOf(result);
    expect(report?.eligible).toBe(false);
    expect(report?.simpleStatus).toBe('needs_login');
    const auth = report?.items.find((i) => i.id === 'auth');
    expect(auth?.ok).toBe(false);
    const ready = report?.items.find((i) => i.id === 'ready');
    expect(ready?.ok).toBe(false);
  });

  test('preflight on an unknown page reports error status and not eligible', async ({ extension }) => {
    const { page } = extension;
    await events.read();
    await page.goto(`${SIM_BASE}/nonsense/route`);
    await events.waitForWorkflow('UNKNOWN_PAGE');

    const result = await runPreflight(events, 'preflight-unknown-1');
    const report = reportOf(result);
    expect(report?.eligible).toBe(false);
    expect(report?.simpleStatus).toBe('error');
    const pageKnown = report?.items.find((i) => i.id === 'page-known');
    expect(pageKnown?.ok).toBe(false);
  });

  test('stop surfaces as توقف للحماية in preflight', async ({ extension }) => {
    const { page } = extension;
    await events.read();
    await page.goto(`${SIM_BASE}/booking/availability`);
    await events.waitForWorkflow('READY_FOR_AVAILABILITY');

    await sendCommand('stop');
    await events.waitForWorkflow('STOPPED');

    const result = await runPreflight(events, 'preflight-stopped-1');
    expect(reportOf(result)?.simpleStatus).toBe('stopped');
    expect(reportOf(result)?.eligible).toBe(false);
  });

  test('focus_page focuses the tab without navigating', async ({ extension }) => {
    const { page } = extension;
    await events.read();
    await page.goto(`${SIM_BASE}/booking/parameters`);
    await events.waitForWorkflow('BOOKING_PARAMETERS');

    await sendCommand('focus_page', {}, 'focus-1');
    const resp = await events.waitFor(
      (e) => e.kind === 'response' && e.requestId === 'focus-1',
      { label: 'response:focus-1' },
    );
    const payload = resp.payload as { ok: boolean; result?: { ok?: boolean } };
    expect(payload.ok).toBe(true);
    expect(payload.result?.ok).toBe(true);
    // the command must never change the page
    expect(page.url()).toBe(`${SIM_BASE}/booking/parameters`);
  });

  test('operator check_once lands an availability_result after the response', async () => {
    // run in a FRESH browser profile so this check uses its own engine and
    // does not consume the shared fixture engine's checks-per-minute budget
    const baseline = await events.read();
    const baselineIds = new Set(baseline.map((e) => e.installationId).filter(Boolean));

    const { context, page } = await launchContext();
    try {
      await page.request.post(`${SIM_BASE}/login?account=acc-mvp`);
      await page.goto(`${SIM_BASE}/booking/availability`);
      await events.waitFor(
        (e) =>
          e.kind === 'state_changed' &&
          e.installationId !== undefined &&
          !baselineIds.has(e.installationId) &&
          (e.payload.status as { workflowState?: string }).workflowState === 'READY_FOR_AVAILABILITY',
        { label: 'fresh:READY_FOR_AVAILABILITY', timeoutMs: 30_000 },
      );
      const mvpId = (await events.read()).find(
        (e) => e.installationId && !baselineIds.has(e.installationId),
      )?.installationId;
      if (!mvpId) throw new Error('fresh installation id not found');

      // deterministic: make the simulator offer a slot for this run
      await fetch(`${CTRL_BASE}/set-availability`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ availability: 'slots' }),
      });

      const start = await events.mark();
      await sendCommand('check_once', { attemptId: 'mvp-check-1' }, 'mvp-check-req', mvpId);
      // the availability_result is emitted BEFORE the correlated response
      await events.waitFor(
        (e) => e.kind === 'availability_result' && e.payload.attemptId === 'mvp-check-1',
        { label: 'availability_result:mvp-check-1', timeoutMs: 30_000 },
      );
      const resp = await events.waitFor(
        (e) => e.kind === 'response' && e.requestId === 'mvp-check-req',
        { label: 'response:mvp-check-req', timeoutMs: 30_000 },
      );
      expect((resp.payload as { ok?: boolean }).ok).toBe(true);
      const all = await events.readFrom(start);
      const results = all.filter(
        (e) => e.kind === 'availability_result' && e.payload.attemptId === 'mvp-check-1',
      );
      expect(results).toHaveLength(1);
    } finally {
      await context.close();
    }
  });
});
