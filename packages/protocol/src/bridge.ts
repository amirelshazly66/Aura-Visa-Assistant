import type { Envelope, MessageKind } from '@aura/validation';

/**
 * LocalBridge abstraction.
 *
 * Transport-agnostic: the MVP uses an authenticated localhost WebSocket;
 * a NativeMessagingBridge can be added later without changing business logic.
 *
 * Extension side = client (sends c2d events, receives d2c commands).
 * Desktop side = server (sends d2c commands, receives c2d events).
 */
export interface LocalBridge {
  connect(): Promise<void>;
  disconnect(): void;
  isConnected(): boolean;
  /** Send an envelope. Throws when disconnected. */
  send(envelope: Envelope): Promise<void>;
  /** Subscribe to inbound envelopes. Returns unsubscribe fn. */
  subscribe(listener: (envelope: Envelope) => void): () => void;
  /** Connection state listener. Returns unsubscribe fn. */
  onStateChange(listener: (connected: boolean) => void): () => void;
  health(): { connected: boolean; transport: string; latencyMs?: number };
}

export type BridgeEvent = { type: 'connected' } | { type: 'disconnected' } | { type: 'message'; envelope: Envelope };

export interface BridgeListeners {
  onEvent?: (e: BridgeEvent) => void;
}

export const buildEnvelope = (
  direction: 'd2c' | 'c2d',
  installationId: string,
  kind: MessageKind,
  payload: unknown,
  requestId?: string,
): Envelope => ({
  version: 1,
  direction,
  installationId,
  kind,
  payload,
  requestId,
  sentAt: new Date().toISOString(),
});