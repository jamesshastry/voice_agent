import assert from 'node:assert/strict';
import test from 'node:test';
import { nextAttemptOutcome } from './attempt.js';

test('call attempt outcomes distinguish normal transport completion and user cancellation', () => {
  assert.equal(
    nextAttemptOutcome('IN_PROGRESS', { type: 'twilio_status', status: 'completed' }),
    'COMPLETED',
  );
  assert.equal(
    nextAttemptOutcome('IN_PROGRESS', { type: 'cancelled_by_user' }),
    'CANCELLED',
  );
  assert.throws(() => nextAttemptOutcome('COMPLETED', { type: 'cancelled_by_user' }));
});
