// One deliberate failure at a time, so recovery can be measured.

import type { LlmProvider, SttProvider, TtsProvider } from './providers/types.js';

export type FailureProfile = 'none' | 'delayed-llm' | 'stt-timeout' | 'tts-timeout' | 'rate-limit';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function failureProviders(profile: FailureProfile, p: { stt: SttProvider; llm: LlmProvider; tts: TtsProvider }) {
  if (profile === 'none') return p;
  return {
    stt: profile === 'stt-timeout'
      ? { ...p.stt, transcribe: async () => { await sleep(50); throw new Error('Injected speech input timeout'); } }
      : p.stt,
    llm: profile === 'delayed-llm' || profile === 'rate-limit'
      ? { ...p.llm, streamChat: async (input: any) => {
          if (profile === 'rate-limit') throw new Error('Injected provider rate limit (429)');
          await sleep(1500); return p.llm.streamChat(input);
        } }
      : p.llm,
    tts: profile === 'tts-timeout'
      ? { ...p.tts, synthesize: async function* () { await sleep(50); throw new Error('Injected voice timeout'); } }
      : p.tts,
  };
}
