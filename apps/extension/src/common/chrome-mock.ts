/**
 * Minimal chrome.* mock for unit tests (happy-dom environment).
 */
export function installChromeMock(): void {
  const storage: Record<string, unknown> = {};

  (globalThis as Record<string, unknown>).chrome = {
    storage: {
      local: {
        async get(keys: string[]) {
          const out: Record<string, unknown> = {};
          for (const k of keys) {
            if (k in storage) out[k] = storage[k];
          }
          return out;
        },
        async set(values: Record<string, unknown>) {
          Object.assign(storage, values);
        },
        async remove(keys: string[]) {
          for (const k of keys) delete storage[k];
        },
      },
    },
    runtime: {
      sendMessage: async () => undefined,
      onMessage: { addListener: () => undefined, removeListener: () => undefined },
      onStartup: { addListener: () => undefined },
      onInstalled: { addListener: () => undefined },
    },
    notifications: {
      create: async () => 'id',
    },
    tabs: {
      sendMessage: async () => undefined,
      query: async () => [],
    },
    sidePanel: {
      setPanelBehavior: async () => undefined,
    },
  };
}