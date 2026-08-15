import assert from 'node:assert/strict';
import test from 'node:test';
import { decideAttemptEnd } from './outreachDecision.js';

test('an ended call retries until a structured response settles the target', () => {
  assert.equal(decideAttemptEnd('CONTACTING', 1, 3), 'retry');
  assert.equal(decideAttemptEnd('CONTACTING', 3, 3), 'exhausted');
  assert.equal(decideAttemptEnd('RESPONDED', 1, 3), 'ignore');
  assert.equal(decideAttemptEnd('OPTED_OUT', 1, 3), 'ignore');
});
