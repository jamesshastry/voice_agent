import type { ArmConfig } from './types.js';

export const DEFAULT_ARMS: readonly ArmConfig[] = [
  {
    id: 'baseline',
    label: 'Baseline S2S server-WS marin',
    architecture: 's2s',
    path: 'server-WS',
    llm: 'gpt-realtime',
    voice: 'marin',
    vadSilenceMs: 600,
  },
  {
    id: 's2s-cedar-fast-vad',
    label: 'S2S server-WS cedar fast VAD',
    architecture: 's2s',
    path: 'server-WS',
    llm: 'gpt-realtime',
    voice: 'cedar',
    vadSilenceMs: 450,
  },
  {
    id: 'cascaded-openai',
    label: 'Cascaded OpenAI baseline',
    architecture: 'cascaded',
    path: 'server-WS',
    stt: 'openai:gpt-4o-transcribe',
    llm: 'openai:gpt-4o-mini',
    tts: 'openai:gpt-4o-mini-tts',
  },
  {
    id: 'cascaded-deepgram-elevenlabs',
    label: 'Cascaded Deepgram + OpenAI + ElevenLabs',
    architecture: 'cascaded',
    path: 'server-WS',
    stt: 'deepgram:nova-3',
    llm: 'openai:gpt-4o-mini',
    tts: 'elevenlabs:eleven_flash_v2_5',
  },
  {
    id: 'cascaded-anthropic',
    label: 'Cascaded OpenAI speech + Anthropic Haiku',
    architecture: 'cascaded',
    path: 'server-WS',
    stt: 'openai:gpt-4o-transcribe',
    llm: 'anthropic:claude-haiku-5-5',
    tts: 'openai:gpt-4o-mini-tts',
  },
  {
    id: 'browser-webrtc',
    label: 'Browser WebRTC S2S',
    architecture: 'browser-webrtc',
    path: 'browser-WebRTC',
    llm: 'gpt-realtime',
    voice: 'marin',
    vadSilenceMs: 600,
  },
];

export const DEFAULT_ANCHOR_SCENARIOS = [
  'coaching_reflective',
  'doctor_appointment',
  'difficult_conversation',
] as const;

export function defaultMatrix(): Array<{ arm: string; scenario: string }> {
  return DEFAULT_ARMS.flatMap((arm) =>
    DEFAULT_ANCHOR_SCENARIOS.map((scenario) => ({ arm: arm.id, scenario })),
  );
}
