import OpenAI, { toFile } from 'openai';
import { config } from '../../config.js';
import type { SttProvider } from './types.js';
import { encodePcm16MonoWav } from '../wav.js';

const openai = new OpenAI({ apiKey: config.OPENAI_API_KEY });

export class OpenAiTranscribeStt implements SttProvider {
  readonly id = 'openai:gpt-4o-transcribe';

  isAvailable(): boolean {
    return Boolean(config.OPENAI_API_KEY);
  }

  async transcribe(pcm16: Buffer): Promise<{ text: string }> {
    const file = await toFile(encodePcm16MonoWav(pcm16), 'turn.wav', { type: 'audio/wav' });
    const result = await openai.audio.transcriptions.create({
      file,
      model: 'gpt-4o-transcribe',
    });
    return { text: result.text };
  }
}
