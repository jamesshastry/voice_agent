import assert from 'node:assert/strict';
import test from 'node:test';
import { encodePcm16ToMulaw, synthesizeDtmfPcm16 } from './audio.js';

test('DTMF synthesis creates paced 8 kHz phone audio without redirecting the call', () => {
  const pcm = synthesizeDtmfPcm16('5');
  const mulaw = encodePcm16ToMulaw(pcm);

  assert.equal(pcm.length, 4_480);
  assert.equal(mulaw.length, 2_240);
  assert.ok(mulaw.some((sample) => sample !== 0xff));
  assert.throws(() => synthesizeDtmfPcm16('A'));
});
