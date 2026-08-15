import { isTerminalTargetStatus, type TaskTargetStatus } from '../state/taskTarget.js';

export type AttemptEndAction = 'ignore' | 'retry' | 'exhausted';

/**
 * A telephony outcome is not proof that the playbook succeeded. Only the
 * TaskTarget state, changed by a captured response or opt-out, is authoritative.
 */
export function decideAttemptEnd(
  targetStatus: TaskTargetStatus,
  attemptCount: number,
  maxAttempts: number,
): AttemptEndAction {
  if (isTerminalTargetStatus(targetStatus)) return 'ignore';
  return attemptCount >= maxAttempts ? 'exhausted' : 'retry';
}
