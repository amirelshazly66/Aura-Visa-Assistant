import { test, expect, CTRL_BASE, SIM_BASE } from './fixtures';

/**
 * Local stabilization regressions:
 *  - reinjection after reload (no duplicate handlers, SW survives)
 *  - UNKNOWN_PAGE explain-why on the control center payload
 *  - markers-missing regression for /booking/parameters (the reported bug)
 */

interface BridgeEvent {
  kind: string;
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

  /** Current end position of the harness event log (does not advance the cursor). */
  async mark(): Promise<number> {
    const res = await fetch(`${CTRL_BASE}/events`);
    const body = (await res.json()) as { events: BridgeEvent[]; cursor: number };
    return body.cursor;
  }

  /** All events after the given position (does not advance the cursor). */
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

const sendCommand = async (kind: string, payload: Record<string, unknown> = {}): Promise<unknown> => {
  const res = await fetch(`${CTRL_BASE}/command`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ installationId: await installationId(), kind, payload }),
  });
  return (await res.json()) as unknown;
};

test.describe.serial('stabilization regressions', () => {
  let events: HarnessEvents;

  test.beforeEach(async () => {
    events = new HarnessEvents();
  });

  test('state_changed always carries the detection with its explanation', async ({ extension }) => {
    const { page } = extension;
    await events.read();
    await page.goto(`${SIM_BASE}/booking/parameters`);
    const ev = await events.waitFor(
      (e) => e.kind === 'state_changed' && (e.payload.status as { workflowState?: string }).workflowState === 'BOOKING_PARAMETERS',
      { label: 'state_changed:BOOKING_PARAMETERS' },
    );
    const detection = ev.payload.detection as { explanation?: { reason?: string } };
    expect(detection).toBeDefined();
    expect(detection.explanation?.reason).toBe('route-matched');
  });

  test('page reload reinjects cleanly: second check works, no duplicate results', async ({ extension }) => {
    const { page } = extension;
    await events.read();
    const start = await events.mark();
    await page.goto(`${SIM_BASE}/booking/parameters`);
    await events.waitForWorkflow('BOOKING_PARAMETERS');
    await page.goto(`${SIM_BASE}/booking/availability`);
    await events.waitForWorkflow('READY_FOR_AVAILABILITY');

    await sendCommand('check_once', { attemptId: 'reinject-1' });
    await events.waitFor(
      (e) => e.kind === 'availability_result' && e.payload.attemptId === 'reinject-1',
      { label: 'availability_result:reinject-1' },
    );

    // reload: new content-script instance must reinject and keep working
    await page.reload();
    await events.waitForWorkflow('READY_FOR_AVAILABILITY');

    await sendCommand('check_once', { attemptId: 'reinject-2' });
    await events.waitFor(
      (e) => e.kind === 'availability_result' && e.payload.attemptId === 'reinject-2',
      { label: 'availability_result:reinject-2' },
    );

    await new Promise((r) => setTimeout(r, 1200));
    const all = await events.readFrom(start);
    const results = all.filter((e) => e.kind === 'availability_result');
    // exactly the two expected attempts: no strays, no duplicates
    expect(results.map((e) => (e.payload as { attemptId?: string }).attemptId).sort()).toEqual(['reinject-1', 'reinject-2']);
  });

  test('UNKNOWN_PAGE explains why on an unmapped route', async ({ extension }) => {
    const { page } = extension;
    await events.read();
    await page.goto(`${SIM_BASE}/nonsense/route`);
    const ev = await events.waitFor(
      (e) => e.kind === 'state_changed' && (e.payload.status as { workflowState?: string }).workflowState === 'UNKNOWN_PAGE',
      { label: 'state_changed:UNKNOWN_PAGE' },
    );
    const detection = ev.payload.detection as { explanation?: { reason?: string; expectedMarkers?: string[] } };
    expect(detection.explanation?.reason).toBe('no-route-match');
    expect(detection.explanation?.expectedMarkers?.length).toBeGreaterThan(0);
  });

  test('markers-missing regression: /booking/parameters without its elements is UNKNOWN_PAGE with explanation', async ({ extension }) => {
    const { page } = extension;
    await events.read();
    await page.goto(`${SIM_BASE}/booking/parameters`);
    await events.waitForWorkflow('BOOKING_PARAMETERS');

    // strip every element the parameters page requires (the reported bug scenario)
    await page.evaluate(() => {
      for (const sel of ['select[name="visaType"]', 'select[name="center"]', 'select[name="schedule"]', 'button[data-aura="nextButton"]']) {
        document.querySelector(sel)?.remove();
      }
    });

    const ev = await events.waitFor(
      (e) =>
        e.kind === 'state_changed' &&
        (e.payload.status as { workflowState?: string }).workflowState === 'UNKNOWN_PAGE',
      { label: 'state_changed:UNKNOWN_PAGE after marker removal' },
    );
    const detection = ev.payload.detection as {
      explanation?: { reason?: string; matchedRoute?: string; expectedMarkers?: string[]; foundMarkers?: string[] };
    };
    expect(detection.explanation?.reason).toBe('markers-missing');
    expect(detection.explanation?.matchedRoute).toBe('parameters');
    expect(detection.explanation?.expectedMarkers?.length).toBeGreaterThan(0);
    expect(detection.explanation?.foundMarkers).toEqual([]);
  });
});