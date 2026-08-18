/**
 * Pairing security primitives.
 * Uses the Web Crypto API (available in browsers and Node >= 18).
 * Localhost-only loopback transport; random pairing secret; HMAC challenges.
 */

export const PAIRING_SECRET_BYTES = 32;
export const PAIRING_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const PAIRING_CODE_LENGTH = 6;

function randomValues(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  crypto.getRandomValues(buf);
  return buf;
}

export function randomHex(bytes: number = PAIRING_SECRET_BYTES): string {
  return Array.from(randomValues(bytes))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function randomPairingCode(): string {
  const out: string[] = [];
  for (const byte of randomValues(PAIRING_CODE_LENGTH)) {
    out.push(PAIRING_CODE_ALPHABET[byte % PAIRING_CODE_ALPHABET.length]!);
  }
  return out.join('');
}

/** RFC 4122 v4 uuid used for installationId / requestId. */
export function uuid(): string {
  const bytes = randomValues(16);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes).map((b) => b.toString(16).padStart(2, '0'));
  return `${hex.slice(0, 4).join('')}-${hex.slice(4, 6).join('')}-${hex.slice(6, 8).join('')}-${hex.slice(8, 10).join('')}-${hex.slice(10, 16).join('')}`;
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export interface SecretStore {
  /**
   * Server side: secret stored for a specific installation.
   * Client side: the local secret (no installationId argument).
   */
  getSecret(installationId?: string): Promise<string | null>;
  setSecret(secret: string, installationId?: string): Promise<void>;
  clearSecret(installationId?: string): Promise<void>;
}

export interface MemorySecretStore extends SecretStore {
  /** secrets keyed by installationId; '' is the client-side single-secret key */
  secrets: Map<string, string>;
  /** legacy pre-seeded secret returned for any installation when none stored */
  defaultSecret: string | null;
}

export function createMemorySecretStore(initial: string | null = null): MemorySecretStore {
  const secrets = new Map<string, string>();
  return {
    secrets,
    defaultSecret: initial,
    async getSecret(installationId) {
      if (installationId === undefined) {
        return this.secrets.get('') ?? this.defaultSecret;
      }
      return this.secrets.get(installationId) ?? this.defaultSecret;
    },
    async setSecret(secret, installationId) {
      this.secrets.set(installationId ?? '', secret);
    },
    async clearSecret(installationId) {
      this.secrets.delete(installationId ?? '');
    },
  };
}