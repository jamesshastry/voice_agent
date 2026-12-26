import { AnthropicLlm } from './AnthropicLlm.js';
import { DeepgramStt } from './DeepgramStt.js';
import { ElevenLabsTts } from './ElevenLabsTts.js';
import { OpenAiLlm } from './OpenAiLlm.js';
import { OpenAiTranscribeStt } from './OpenAiTranscribeStt.js';
import { OpenAiTts } from './OpenAiTts.js';
import type { LlmProvider, SttProvider, TtsProvider } from './types.js';

export function getSttProvider(id: string): SttProvider {
  if (id.startsWith('deepgram')) return new DeepgramStt();
  if (id.startsWith('openai')) return new OpenAiTranscribeStt();
  throw new Error(`Unknown STT provider: ${id}`);
}

export function getLlmProvider(id: string): LlmProvider {
  if (id.startsWith('openai')) return new OpenAiLlm(id.split(':')[1]);
  if (id.startsWith('anthropic')) return new AnthropicLlm(id.split(':')[1] || undefined);
  throw new Error(`Unknown LLM provider: ${id}`);
}

export function getTtsProvider(id: string): TtsProvider {
  if (id.startsWith('elevenlabs')) return new ElevenLabsTts(id.split(':')[1]);
  if (id.startsWith('openai')) return new OpenAiTts();
  throw new Error(`Unknown TTS provider: ${id}`);
}
