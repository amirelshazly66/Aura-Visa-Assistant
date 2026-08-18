import { test as base, chromium, type BrowserContext, type Page } from '@playwright/test';
import { resolve, dirname } from 'node:path';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));

export const CTRL_BASE = 'http://127.0.0.1:8799';
export const SIM_BASE = 'http://127.0.0.1:4100';

export const EXTENSION_PATH = resolve(__dirname, '../apps/extension/dist');

export interface ExtensionFixture {
  context: BrowserContext;
  page: Page;
  extensionId: string;
}

/**
 * Launches Chromium once per worker with the real MV3 extension loaded.
 * The extension ID is generated per profile; the harness allows any
 * chrome-extension:// origin (dev-only), so no ID synchronization is needed.
 */
export const test = base.extend<{}, { extension: ExtensionFixture }>({
  extension: [
    async ({}, use) => {
      const userDataDir = mkdtempSync(resolve(tmpdir(), 'aura-e2e-'));
      const context = await chromium.launchPersistentContext(userDataDir, {
        channel: 'chromium',
        headless: true,
        args: [
          `--disable-extensions-except=${EXTENSION_PATH}`,
          `--load-extension=${EXTENSION_PATH}`,
        ],
      });
      const page = context.pages()[0] ?? (await context.newPage());

      let extensionId = '';
      for (let i = 0; i < 50 && !extensionId; i++) {
        const sws = context.serviceWorkers();
        for (const sw of sws) {
          const m = /^chrome-extension:\/\/([a-p]{32})\//.exec(sw.url());
          if (m) {
            extensionId = m[1];
            break;
          }
        }
        if (!extensionId) await new Promise((r) => setTimeout(r, 200));
      }
      if (!extensionId) throw new Error('extension service worker not found');

      // wait until the SW has connected to the bridge (this proves boot finished)
      let connected = false;
      for (let i = 0; i < 80 && !connected; i++) {
        try {
          const res = await fetch(`${CTRL_BASE}/installed`);
          const body = (await res.json()) as { installations: string[] };
          connected = body.installations.length > 0;
        } catch {
          // harness not up yet
        }
        if (!connected) await new Promise((r) => setTimeout(r, 250));
      }
      if (!connected) throw new Error('extension never reached the bridge');

      // clear any events left over from a reused harness instance
      await fetch(`${CTRL_BASE}/reset`, { method: 'POST' });

      await use({ context, page, extensionId });
      await context.close();
    },
    { scope: 'worker' },
  ],
});

export { expect } from '@playwright/test';