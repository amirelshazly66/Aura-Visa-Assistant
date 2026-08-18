import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

const bridgeUrl = process.env.AURA_BRIDGE_URL ?? 'ws://127.0.0.1:8765';
const siteDiagnostics = process.env.SITE_DIAGNOSTICS === 'true';

/**
 * App build: background service worker + side panel as ES modules.
 */
export default defineConfig({
  plugins: [react()],
  define: {
    __AURA_BRIDGE_URL__: JSON.stringify(bridgeUrl),
    __SITE_DIAGNOSTICS__: JSON.stringify(siteDiagnostics),
  },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    rollupOptions: {
      input: {
        background: resolve(__dirname, 'src/background/index.ts'),
        sidepanel: resolve(__dirname, 'src/sidepanel/main.tsx'),
      },
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: 'assets/[name][extname]',
        format: 'es',
      },
    },
  },
});