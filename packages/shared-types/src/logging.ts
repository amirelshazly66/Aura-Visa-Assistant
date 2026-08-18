export type LogLevel = 'debug' | 'info' | 'warning' | 'error';

export interface SanitizedLogEntry {
  ts: string;
  installationId: string;
  accountLabel: string;
  workflowState: string;
  route: string;
  eventType: string;
  durationMs?: number;
  errorCode?: string;
  availabilityStatus?: string;
}

export const FORBIDDEN_LOG_FIELDS = [
  'password',
  'otp',
  'passport',
  'phone',
  'email',
  'applicant',
  'filename',
  'file path',
  'payment',
  'card',
  'input value',
] as const;

export const LOG_MAX_FIELD_LENGTH = 120;