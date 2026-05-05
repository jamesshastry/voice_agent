/**
 * Pure state machine for TaskTarget. No DB, no side effects.
 */

export type TaskTargetStatus =
  | 'PENDING'
  | 'CONTACTING'
  | 'RESPONDED'
  | 'UNREACHABLE'
  | 'OPTED_OUT';

export type TaskTargetEvent =
  | { type: 'dispatcher_picked_up' }
  | { type: 'response_recorded' }
  | { type: 'sms_reply_parsed' }
  | { type: 'attempts_exhausted' }
  | { type: 'opted_out' };

const TERMINAL: ReadonlySet<TaskTargetStatus> = new Set([
  'RESPONDED',
  'UNREACHABLE',
  'OPTED_OUT',
]);

export function isTerminalTargetStatus(s: TaskTargetStatus): boolean {
  return TERMINAL.has(s);
}

export function nextTaskTargetStatus(
  current: TaskTargetStatus,
  event: TaskTargetEvent,
): TaskTargetStatus {
  if (TERMINAL.has(current)) {
    throw new Error(`TaskTarget already terminal: ${current} (event: ${event.type})`);
  }

  switch (current) {
    case 'PENDING':
      if (event.type === 'dispatcher_picked_up') return 'CONTACTING';
      break;
    case 'CONTACTING':
      if (event.type === 'response_recorded' || event.type === 'sms_reply_parsed') {
        return 'RESPONDED';
      }
      if (event.type === 'attempts_exhausted') return 'UNREACHABLE';
      if (event.type === 'opted_out') return 'OPTED_OUT';
      break;
  }

  throw new Error(`Illegal task-target transition: ${current} + ${event.type}`);
}
