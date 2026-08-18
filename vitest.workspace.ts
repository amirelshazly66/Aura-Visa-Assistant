import { defineWorkspace } from 'vitest/config';

export default defineWorkspace([
  {
    test: {
      name: 'packages',
      include: ['packages/*/src/**/*.test.ts'],
      environment: 'node',
      environmentMatchGlobs: [
        ['packages/almaviva-adapter/**', 'jsdom'],
        ['packages/selector-config/**', 'jsdom'],
      ],
    },
  },
  {
    test: {
      name: 'extension',
      include: ['apps/extension/src/**/*.test.ts'],
      environment: 'happy-dom',
    },
  },
  {
    test: {
      name: 'simulator',
      include: ['mock/almaviva-simulator/src/**/*.test.ts'],
      environment: 'node',
    },
  },
{
    test: {
      name: 'control-center',
      include: ['apps/control-center/src/**/*.test.ts'],
      environment: 'node',
    },
  },
]);
