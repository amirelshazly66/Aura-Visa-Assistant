import { defineConfig } from 'vite';
import { resolve } from 'node:path';

const bridgeUrl = process.env.AURA_BRIDGE_URL ?? 'ws://127.0.0.1:8765';
const siteDiagnostics = process.env.SITE_DIAGNOSTICS === 'true';

/**
 * Content script build: single-entry IIFE (content scripts cannot be ES modules).
 */
export default defineConfig({
  define: {
    __AURA_BRIDGE_URL__: JSON.stringify(bridgeUrl),
    __SITE_DIAGNOSTICS__: JSON.stringify(siteDiagnostics),
  },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    rollupOptions: {
      input: {
        content: resolve(__dirname, 'src/content/index.ts'),
      },
      output: {
        entryFileNames: 'content.js',
        format: 'iife',
      },
    },
  },
});