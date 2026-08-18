import { test, expect, CTRL_BASE, SIM_BASE } from './fixtures';

interface BridgeEvent {
  kind: string;
  payload: Record<string, unknown>;
}

/** Cursor-based reader over the harness event log. */
class HarnessEvents {
  private cursor = 0;

  async read(): Promise<BridgeEvent[]> {
    const res = await fetch(`${CTRL_BASE}/events?since=${this.cursor}`);
    const body = (await res.json()) as { events: BridgeEvent[]; cursor: number };
    this.cursor = body.cursor;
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

  async drain(): Promise<void> {
    await this.read();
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

const setAvailability = async (availability: 'none' | 'slots' | 'no_slots'): Promise<void> => {
  await fetch(`${CTRL_BASE}/set-availability`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ availability }),
  });
};

test.describe.serial('extension <-> bridge <-> simulator', () => {
  let events: HarnessEvents;

  test.beforeEach(async ({ extension }) => {
    events = new HarnessEvents();
    await events.drain();
    await extension.page.goto(SIM_BASE);
    await events.waitFor(
      (e) => {
        const s = (e.payload.status as { workflowState?: string } | undefined)?.workflowState;
        return e.kind === 'state_changed' && (s === 'SIGNED_OUT' || s === 'AUTHENTICATED');
      },
      { label: 'home detection (SIGNED_OUT|AUTHENTICATED)' },
    );
  });

  test('detects pages through the booking flow and reports workflow states', async ({ extension }) => {
    const { page } = extension;

    await page.goto(`${SIM_BASE}/login`);
    await events.waitForWorkflow('SIGNED_OUT');

    // the SITE signs the operator in (never done by AURA automation)
    await page.request.post(`${SIM_BASE}/login?account=acc-e2e`);
    await page.goto(`${SIM_BASE}/booking/parameters`);
    await events.waitForWorkflow('BOOKING_PARAMETERS');

    await page.goto(`${SIM_BASE}/booking/terms`);
    await events.waitForWorkflow('NEEDS_TERMS_ACCEPTANCE');

    await page.goto(`${SIM_BASE}/booking/applicant`);
    await events.waitForWorkflow('APPLICANT_DETAILS');

    await page.goto(`${SIM_BASE}/booking/passport`);
    await events.waitForWorkflow('PASSPORT_DETAILS');

    await page.goto(`${SIM_BASE}/booking/documents`);
    await events.waitForWorkflow('NEEDS_DOCUMENT_UPLOAD');

    await page.goto(`${SIM_BASE}/booking/availability`);
    await events.waitForWorkflow('READY_FOR_AVAILABILITY');
  });

  test('check_once via the desktop command runs against the visible UI and reports slots', async ({ extension }) => {
    const { page } = extension;
    await page.goto(`${SIM_BASE}/booking/parameters`);
    await events.waitForWorkflow('BOOKING_PARAMETERS');

    await page.goto(`${SIM_BASE}/booking/availability`);
    await events.waitForWorkflow('READY_FOR_AVAILABILITY');

    const res = (await sendCommand('check_once', { attemptId: 'e2e-check-1' })) as { sent: boolean };
    expect(res.sent).toBe(true);

    const result = await events.waitFor(
      (e) => e.kind === 'availability_result' && e.payload.attemptId === 'e2e-check-1',
      { label: 'availability_result:e2e-check-1' },
    );
    const r = result.payload.result as { status: string; reports: { date: string; slots: unknown[] }[] };
    expect(r.status).toBe('slots_available');
    expect(r.reports.length).toBeGreaterThanOrEqual(1);
    expect(r.reports[0].slots.length).toBeGreaterThanOrEqual(3);

    await events.waitForWorkflow('SLOTS_AVAILABLE');
  });

  test('no_slots resolves the check without false positives', async ({ extension }) => {
    const { page } = extension;
    await setAvailability('no_slots');
    await page.goto(`${SIM_BASE}/booking/availability`);
    await events.waitForWorkflow('READY_FOR_AVAILABILITY');

    const res = (await sendCommand('check_once', { attemptId: 'e2e-check-2' })) as { sent: boolean };
    expect(res.sent).toBe(true);

    const result = await events.waitFor(
      (e) => e.kind === 'availability_result' && e.payload.attemptId === 'e2e-check-2',
      { label: 'availability_result:e2e-check-2' },
    );
    expect((result.payload.result as { status: string }).status).toBe('no_slots');
    await events.waitForWorkflow('NO_SLOTS');

    await setAvailability('slots');
  });

  test('rate-limited page blocks checks and reports a critical warning', async ({ extension }) => {
    const { page } = extension;
    await page.goto(`${SIM_BASE}/rate-limited`);
    await events.waitForWorkflow('RATE_LIMITED');

    const warning = await events.waitFor(
      (e) => e.kind === 'warning' && e.payload.code === 'RATE_LIMIT',
      { label: 'warning:RATE_LIMIT' },
    );
    expect((warning.payload as { severity?: string }).severity).toBe('critical');

    const res = (await sendCommand('check_once', { attemptId: 'e2e-check-3' })) as { sent: boolean };
    expect(res.sent).toBe(true);
    // the engine must refuse: no availability_result may appear
    await new Promise((r) => setTimeout(r, 1500));
    const all = await events.read();
    expect(all.filter((e) => e.kind === 'availability_result')).toHaveLength(0);
  });

  test('security-warning page never triggers automation', async ({ extension }) => {
    const { page } = extension;
    await page.goto(`${SIM_BASE}/security-warning`);
    await events.waitForWorkflow('SECURITY_WARNING');

    await new Promise((r) => setTimeout(r, 800));
    const all = await events.read();
    expect(all.filter((e) => e.kind === 'availability_result' || e.kind === 'check_completed')).toHaveLength(0);
  });

  test('STOP is terminal and blocks further checks (safety)', async ({ extension }) => {
    const { page } = extension;
    await page.goto(`${SIM_BASE}/booking/availability`);
    await events.waitForWorkflow('READY_FOR_AVAILABILITY');

    const res = (await sendCommand('stop')) as { sent: boolean };
    expect(res.sent).toBe(true);
    await events.waitForWorkflow('STOPPED');

    await sendCommand('check_once', { attemptId: 'e2e-check-4' });
    await new Promise((r) => setTimeout(r, 1500));
    const all = await events.read();
    expect(all.filter((e) => e.kind === 'availability_result')).toHaveLength(0);
  });
});