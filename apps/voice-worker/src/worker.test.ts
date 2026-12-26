import assert from 'node:assert/strict';
import test from 'node:test';
import { opener, parseJobMetadata, sessionCapSeconds, workerConfig } from './config.js';
import { parseRespellings, speakText } from './speech.js';

test('the worker never takes a production agent name', () => {
  assert.equal(workerConfig({ LIVEKIT_AGENT_NAME: 'james-voice' }).agentName, 'voice-agent-sandbox');
  assert.equal(
    workerConfig({ LIVE_AVATAR_AGENT_NAME: 'my-sandbox' }).agentName,
    'my-sandbox',
  );
});

test('every arm discloses that it is an AI', () => {
  assert.match(opener('anam'), /AI avatar/);
  assert.match(opener('none'), /AI voice/);
});

test('odd dispatch data falls back to voice only', () => {
  assert.equal(parseJobMetadata('not json').provider, 'none');
  assert.equal(parseJobMetadata(JSON.stringify({ provider: 'tavus' })).provider, 'none');
  assert.equal(
    parseJobMetadata(JSON.stringify({ provider: 'anam', sessionId: 's1', arm: 'live-anam' })).provider,
    'anam',
  );
  assert.equal(sessionCapSeconds(180, 300), 180);
  assert.equal(sessionCapSeconds(300, 180), 180);
});

test('speech pauses between sentences and drops web addresses', () => {
  const said = speakText(
    'See https://example.com today. Simuland.ai is next. It costs 2.5 dollars',
    parseRespellings('{"simuland.ai":"Simuland"}'),
  );
  assert.doesNotMatch(said, /https|simuland\.ai/i);
  assert.match(said, /<break/);
  assert.match(said, /2\.5 dollars/);
  assert.doesNotMatch(speakText('One. Two', [], false), /break/);
});

test('LemonSlice needs one face source and keeps its provider', () => {
  assert.equal(parseJobMetadata(JSON.stringify({provider:'lemonslice',arm:'live-lemonslice'})).provider,'lemonslice');
  const byId=workerConfig({LEMONSLICE_API_KEY:'k',LEMONSLICE_AVATAR_ID:'a',LEMONSLICE_IMAGE_URL:'https://x/y.jpg'});
  assert.equal(byId.lemonsliceAvatarId,'a'); assert.equal(byId.lemonsliceImageUrl,null);
});
