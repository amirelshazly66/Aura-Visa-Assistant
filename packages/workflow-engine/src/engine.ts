import {
  HUMAN_REQUIRED_STATES,
  initialState,
  workflowReducer,
  type WorkflowEvent,
  type WorkflowSnapshot,
} from './state-machine';
import type { PageDetection } from '@aura/shared-types';

export interface WorkflowEngineOptions {
  /**
   * Max permitted CHECK operations per minute for one account.
   * Delays exist only for operational reliability / website limits.
   */
  maxChecksPerMinute?: number;
}

export interface CheckDecision {
  allowed: boolean;
  reason?: 'cooldown' | 'in_flight' | 'terminal_state' | 'rate_limited' | 'ok';
}

/**
 * Account-level workflow engine: state + per-account guard rules
 * (one in-flight operation, cooldown, terminal state awareness).
 */
export class WorkflowEngine {
  private snapshot: WorkflowSnapshot = initialState();
  private inFlight = false;
  private checkTimestamps: number[] = [];
  private readonly maxChecksPerMinute: number;

  constructor(private readonly options: WorkflowEngineOptions = {}) {
    this.maxChecksPerMinute = options.maxChecksPerMinute ?? 4;
  }

  getState(): WorkflowSnapshot {
    return this.snapshot;
  }

  get isInFlight(): boolean {
    return this.inFlight;
  }

  dispatch(event: WorkflowEvent): WorkflowSnapshot {
    this.snapshot = workflowReducer(this.snapshot, event);
    return this.snapshot;
  }

  onPageDetected(detection: PageDetection, cause: 'rehydration' | 'navigation' | 'mutation' | 'command' = 'rehydration'): WorkflowSnapshot {
    return this.dispatch({ type: 'PAGE_DETECTED', state: detection.state, cause });
  }

  beginCheck(): CheckDecision {
    if (this.inFlight) return { allowed: false, reason: 'in_flight' };
    const terminal = ['RATE_LIMITED', 'SECURITY_WARNING', 'UNKNOWN_PAGE', 'CAPTCHA_HANDOFF', 'STOPPED'] as const;
    if (terminal.includes(this.snapshot.state as (typeof terminal)[number])) {
      return { allowed: false, reason: 'terminal_state' };
    }
    if (this.snapshot.state === 'RATE_LIMITED') return { allowed: false, reason: 'rate_limited' };
    const nowMs = Date.now();
    this.checkTimestamps = this.checkTimestamps.filter((t) => nowMs - t < 60_000);
    if (this.checkTimestamps.length >= this.maxChecksPerMinute) {
      return { allowed: false, reason: 'cooldown' };
    }
    this.checkTimestamps.push(nowMs);
    this.inFlight = true;
    this.dispatch({ type: 'CHECK_STARTED' });
    return { allowed: true };
  }

  endCheck(): void {
    this.inFlight = false;
    this.dispatch({ type: 'OPERATION_COMPLETED' });
  }

  stop(): WorkflowSnapshot {
    this.inFlight = false;
    return this.dispatch({ type: 'STOP' });
  }

  requiresHuman(): boolean {
    return HUMAN_REQUIRED_STATES.includes(this.snapshot.state);
  }

  toJSON(): WorkflowSnapshot {
    return this.snapshot;
  }
}