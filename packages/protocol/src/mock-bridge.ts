import type { Envelope } from '@aura/validation';
import { buildEnvelope, type LocalBridge } from './bridge';

export interface MockBridgePair {
  desktop: LocalBridge;
  extension: LocalBridge;
}

/**
 * In-memory pair used by unit tests and Control Center dev mode.
 * Mirrors the semantics of the real bridge (d2c / c2d direction validation
 * is enforced by the envelope schema).
 */
export function createMockBridgePair(
  installationId: string,
  desktopLabel: string = 'mock-desktop',
): MockBridgePair {
  const toExtension = new Set<(env: Envelope) => void>();
  const toDesktop = new Set<(env: Envelope) => void>();
  const desktopStates = new Set<(c: boolean) => void>();
  const extensionStates = new Set<(c: boolean) => void>();

  let desktopConnected = false;
  let extensionConnected = false;

  const desktop: LocalBridge = {
    async connect() {
      desktopConnected = true;
      extensionConnected = true;
      desktopStates.forEach((l) => l(true));
      extensionStates.forEach((l) => l(true));
    },
    disconnect() {
      desktopConnected = false;
      extensionConnected = false;
      desktopStates.forEach((l) => l(false));
      extensionStates.forEach((l) => l(false));
    },
    isConnected: () => desktopConnected,
    async send(envelope: Envelope) {
      if (!desktopConnected) throw new Error('bridge not connected');
      toExtension.forEach((l) => l(envelope));
    },
    subscribe(listener) {
      toDesktop.add(listener);
      return () => toDesktop.delete(listener);
    },
    onStateChange(listener) {
      desktopStates.add(listener);
      return () => desktopStates.delete(listener);
    },
    health: () => ({ connected: desktopConnected, transport: 'mock' }),
  };

  const extension: LocalBridge = {
    async connect() {
      desktopConnected = true;
      extensionConnected = true;
      desktopStates.forEach((l) => l(true));
      extensionStates.forEach((l) => l(true));
    },
    disconnect() {
      desktopConnected = false;
      extensionConnected = false;
      desktopStates.forEach((l) => l(false));
      extensionStates.forEach((l) => l(false));
    },
    isConnected: () => extensionConnected,
    async send(envelope: Envelope) {
      if (!extensionConnected) throw new Error('bridge not connected');
      toDesktop.forEach((l) => l(envelope));
    },
    subscribe(listener) {
      toExtension.add(listener);
      return () => toExtension.delete(listener);
    },
    onStateChange(listener) {
      extensionStates.add(listener);
      return () => extensionStates.delete(listener);
    },
    health: () => ({ connected: extensionConnected, transport: 'mock' }),
  };

  return { desktop, extension };
}

export const mockEvent = (
  installationId: string,
  kind: 'state_changed' | 'availability_result' | 'human_required' | 'warning' | 'log',
  payload: unknown,
): Envelope => buildEnvelope('c2d', installationId, kind, payload);