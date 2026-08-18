import { defineConfig } from '@playwright/test';

/**
 * E2E: real extension (MV3) + mock simulator + reference bridge server.
 * The harness (e2e/harness.ts) must be running; Playwright starts it via
 * webServer when not already up.
 */
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:4100',
    channel: 'chromium',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npx tsx e2e/harness.ts',
    url: 'http://127.0.0.1:8799/health',
    reuseExistingServer: true,
    timeout: 30_000,
  },
  projects: [{ name: 'chromium' }],
});