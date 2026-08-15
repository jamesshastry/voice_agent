/**
 * Pure state machine for CallAttempt. No DB, no side effects.
 */

export type CallOutcome =
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'NO_ANSWER'
  | 'VOICEMAIL'
  | 'BUSY'
  | 'FAILED'
  | 'DECLINED'
  | 'CANCELLED';

export type CallAttemptEvent =
  | { type: 'call_completed_with_response' }
  | { type: 'twilio_status'; status: 'no-answer' | 'busy' | 'failed' | 'completed' }
  | { type: 'amd_machine_detected' }
  | { type: 'declined_by_target' }
  | { type: 'cancelled_by_user' };

const TERMINAL: ReadonlySet<CallOutcome> = new Set([
  'COMPLETED',
  'NO_ANSWER',
  'VOICEMAIL',
  'BUSY',
  'FAILED',
  'DECLINED',
  'CANCELLED',
]);

export function isTerminalAttemptOutcome(o: CallOutcome): boolean {
  return TERMINAL.has(o);
}

export function nextAttemptOutcome(current: CallOutcome, event: CallAttemptEvent): CallOutcome {
  if (TERMINAL.has(current)) {
    throw new Error(`CallAttempt already terminal: ${current} (event: ${event.type})`);
  }

  if (current !== 'IN_PROGRESS') {
    throw new Error(`Unexpected non-terminal outcome: ${current}`);
  }

  switch (event.type) {
    case 'call_completed_with_response':
      return 'COMPLETED';
    case 'amd_machine_detected':
      return 'VOICEMAIL';
    case 'declined_by_target':
      return 'DECLINED';
    case 'cancelled_by_user':
      return 'CANCELLED';
    case 'twilio_status':
      switch (event.status) {
        case 'no-answer':
          return 'NO_ANSWER';
        case 'busy':
          return 'BUSY';
        case 'failed':
          return 'FAILED';
        case 'completed':
          return 'COMPLETED';
      }
      throw new Error(`Unhandled twilio_status: ${String(event.status)}`);
  }

  throw new Error(`Illegal attempt transition from ${current}`);
}
