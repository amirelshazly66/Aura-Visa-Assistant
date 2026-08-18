import type { HumanGate, LoginState, ProfileState, VisaType, WorkflowState } from './workflow-states';
import type { AvailabilityResult } from './availability';

export interface ScheduleConfig {
  enabled: boolean;
  /** local time "HH:mm:ss" */
  time?: string;
  /** 0=Sunday .. 6=Saturday */
  daysOfWeek?: number[];
}

/** Non-sensitive preferences only. Never credentials. */
export interface AccountPreferences {
  preferredSlot?: string;
  notes?: string;
}

export interface AccountConfig {
  /** stable id, e.g. "acc-001" */
  accountId: string;
  /** friendly operator label (Arabic ok). */
  label: string;
  /** chrome/edge profile identifier, e.g. "profile-001". */
  profileId: string;
  visaType: VisaType;
  center: string;
  schedule?: ScheduleConfig;
  preferences?: AccountPreferences;
}

export type WarningSeverity = 'info' | 'warning' | 'critical';

export interface SanitizedWarning {
  severity: WarningSeverity;
  code: string;
  message: string;
  detectedAt: string;
}

export interface AccountStatus {
  accountId: string;
  label: string;
  profileId: string;
  visaType: VisaType;
  center: string;
  /** extension bridge connection */
  connected: boolean;
  profileState: ProfileState;
  loginState: LoginState;
  workflowState: WorkflowState;
  humanGate: HumanGate;
  lastCheckAt?: string;
  lastResult?: AvailabilityResult;
  warnings: SanitizedWarning[];
  updatedAt: string;
}

export type GlobalSafetyState = 'NORMAL' | 'GLOBAL_PAUSE';

export interface GlobalSafetyStatus {
  state: GlobalSafetyState;
  reason?: string;
  pausedAt?: string;
  pausedByAccountId?: string;
}

export const ACCOUNT_MODEL_VERSION = 1;

export const isAccountConfig = (value: unknown): value is AccountConfig => {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.accountId === 'string' &&
    typeof v.label === 'string' &&
    typeof v.profileId === 'string' &&
    typeof v.center === 'string' &&
    (typeof v.visaType === 'string' || v.visaType === undefined)
  );
};