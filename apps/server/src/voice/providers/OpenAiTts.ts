import { config } from '../../config.js';
import type { TtsProvider } from './types.js';

// Streamed, because waiting for the whole file would hide the real delay.
export class OpenAiTts implements TtsProvider {
  readonly id = 'openai:gpt-4o-mini-tts';
  isAvailable(): boolean { return Boolean(config.OPENAI_API_KEY); }
  async *synthesize(text: string, signal?: AbortSignal): AsyncIterable<Buffer> {
    const response = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: config.OPENAI_REALTIME_VOICE, input: text, response_format: 'pcm' }),
      signal,
    });
    if (!response.ok || !response.body) throw new Error(`OpenAI TTS failed: ${response.status}`);
    for await (const chunk of response.body) yield Buffer.from(chunk);
  }
}
