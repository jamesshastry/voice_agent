import assert from 'node:assert/strict';
import test from 'node:test';
import { buildTwilioRequestUrl } from './twilio-url.js';

test('Twilio signature URLs preserve webhook query strings and WebSocket schemes', () => {
  assert.equal(
    buildTwilioRequestUrl(
      'https://voice.example.com',
      '/twilio/voice/status?attemptId=abc',
      false,
    ),
    'https://voice.example.com/twilio/voice/status?attemptId=abc',
  );
  assert.equal(
    buildTwilioRequestUrl(
      'https://voice.example.com',
      '/twilio/media-stream/abc',
      true,
    ),
    'wss://voice.example.com/twilio/media-stream/abc',
  );
});
