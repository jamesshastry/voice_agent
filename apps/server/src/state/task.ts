/**
 * Pure state machine for Task. No DB, no side effects.
 * Caller persists the new state.
 */

export type TaskStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'AWAITING_RESPONSES'
  | 'SUMMARIZING'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED';

export type TaskEvent =
  | { type: 'worker_picked_up' }
  | { type: 'targets_dispatched' }
  | { type: 'all_targets_settled' }
  | { type: 'timeout_reached' }
  | { type: 'summary_written' }
  | { type: 'fatal_error' }
  | { type: 'user_cancelled' };

const TERMINAL: ReadonlySet<TaskStatus> = new Set(['COMPLETED', 'FAILED', 'CANCELLED']);

export function isTerminalTaskStatus(s: TaskStatus): boolean {
  return TERMINAL.has(s);
}

export function nextTaskStatus(current: TaskStatus, event: TaskEvent): TaskStatus {
  if (TERMINAL.has(current)) {
    throw new Error(`Task already terminal: ${current} (event: ${event.type})`);
  }

  if (event.type === 'user_cancelled') return 'CANCELLED';
  if (event.type === 'fatal_error') return 'FAILED';

  switch (current) {
    case 'PENDING':
      if (event.type === 'worker_picked_up') return 'RUNNING';
      break;
    case 'RUNNING':
      if (event.type === 'targets_dispatched') return 'AWAITING_RESPONSES';
      break;
    case 'AWAITING_RESPONSES':
      if (event.type === 'all_targets_settled' || event.type === 'timeout_reached') {
        return 'SUMMARIZING';
      }
      break;
    case 'SUMMARIZING':
      if (event.type === 'summary_written') return 'COMPLETED';
      break;
  }

  throw new Error(`Illegal task transition: ${current} + ${event.type}`);
}
