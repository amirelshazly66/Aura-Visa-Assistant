import { FORBIDDEN_LOG_FIELDS, LOG_MAX_FIELD_LENGTH } from '@aura/shared-types';

/**
 * Log redaction.
 * Only the explicitly allowed fields may appear in logs; anything else is scrubbed.
 */

const FORBIDDEN_PATTERNS: RegExp[] = [
  /\bpassword\b/i,
  /\botp\b/i,
  /\bpassport\b/i,
  /\b(?:phone|telephone|mobile)\b/i,
  /\bemail\b/i,
  /\bfilename\b/i,
  /\bpayment\b/i,
  /\bcard\b/i,
  /\bapplicant\b/i,
];

export const REDACTED = '[REDACTED]';

export function sanitizeText(raw: string): string {
  let out = raw.slice(0, LOG_MAX_FIELD_LENGTH);
  for (const pattern of FORBIDDEN_PATTERNS) {
    out = out.replace(pattern, REDACTED);
  }
  return out;
}

export interface SanitizeRule {
  /** key names that are allowed to pass through */
  allowedKeys: readonly string[];
}

const DEFAULT_ALLOWED_KEYS = [
  'ts',
  'installationId',
  'accountId',
  'accountLabel',
  'label',
  'workflowState',
  'profileState',
  'loginState',
  'humanGate',
  'route',
  'eventType',
  'durationMs',
  'errorCode',
  'availabilityStatus',
  'level',
  'message',
  'code',
  'severity',
  'state',
  'ok',
  'result',
  'requestId',
  'attemptId',
  'connected',
  'uptimeMs',
  'checkedAt',
  'reports',
  'date',
  'slots',
  'time',
  'status',
  'center',
  'visaType',
  'profileId',
  'confidence',
  'signatures',
  'urlPath',
  'title',
] as const;

/**
 * Deep-redact a loggable object: keeps only allowed keys, redacts everything else.
 */
export function sanitizeObject(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (!DEFAULT_ALLOWED_KEYS.includes(key as (typeof DEFAULT_ALLOWED_KEYS)[number])) {
      out[key] = REDACTED;
      continue;
    }
    if (value === null || value === undefined) {
      out[key] = value;
    } else if (typeof value === 'string') {
      out[key] = sanitizeText(value);
    } else if (typeof value === 'object' && !Array.isArray(value)) {
      out[key] = sanitizeObject(value as Record<string, unknown>);
    } else if (Array.isArray(value)) {
      out[key] = value.map((item) =>
        typeof item === 'object' && item !== null
          ? sanitizeObject(item as Record<string, unknown>)
          : typeof item === 'string'
            ? sanitizeText(item)
            : item,
      );
    } else {
      out[key] = value;
    }
  }
  return out;
}

/** Quick check used by tests: returns true when forbidden content is absent. */
export function containsForbiddenContent(entry: string): boolean {
  return FORBIDDEN_LOG_FIELDS.some((field) => entry.toLowerCase().includes(field.toLowerCase()));
}

export function redactAnyValue(value: string): string {
  return sanitizeText(value);
}