import OpenAI, { toFile } from 'openai';
import { config } from '../../config.js';
import type { SttProvider } from './types.js';

const openai = new OpenAI({ apiKey: config.OPENAI_API_KEY });

export class OpenAiTranscribeStt implements SttProvider {
  readonly id = 'openai:gpt-4o-transcribe';

  isAvailable(): boolean {
    return Boolean(config.OPENAI_API_KEY);
  }

  async transcribe(pcm16: Buffer): Promise<{ text: string }> {
    const file = await toFile(pcm16, 'turn.pcm', { type: 'audio/pcm' });
    const result = await openai.audio.transcriptions.create({
      file,
      model: 'gpt-4o-transcribe',
    });
    return { text: result.text };
  }
}
