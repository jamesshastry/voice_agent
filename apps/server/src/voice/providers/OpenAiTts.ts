import OpenAI from 'openai';
import { config } from '../../config.js';
import type { TtsProvider } from './types.js';

const openai = new OpenAI({ apiKey: config.OPENAI_API_KEY });

export class OpenAiTts implements TtsProvider {
  readonly id = 'openai:gpt-4o-mini-tts';

  isAvailable(): boolean {
    return Boolean(config.OPENAI_API_KEY);
  }

  async *synthesize(text: string): AsyncIterable<Buffer> {
    const response = await openai.audio.speech.create({
      model: 'gpt-4o-mini-tts',
      voice: config.OPENAI_REALTIME_VOICE,
      input: text,
      response_format: 'pcm',
    });
    yield Buffer.from(await response.arrayBuffer());
  }
}
