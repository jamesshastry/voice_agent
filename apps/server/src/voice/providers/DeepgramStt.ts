import { config } from '../../config.js';
import type { SttProvider } from './types.js';

export class DeepgramStt implements SttProvider {
  readonly id = 'deepgram:nova-3';

  isAvailable(): boolean {
    return Boolean(config.DEEPGRAM_API_KEY);
  }

  async transcribe(pcm16: Buffer): Promise<{ text: string }> {
    if (!config.DEEPGRAM_API_KEY) throw new Error('DEEPGRAM_API_KEY is not configured');
    const response = await fetch(
      'https://api.deepgram.com/v1/listen?model=nova-3&encoding=linear16&sample_rate=24000&channels=1',
      {
        method: 'POST',
        headers: {
          Authorization: `Token ${config.DEEPGRAM_API_KEY}`,
          'Content-Type': 'audio/raw',
        },
        body: pcm16,
      },
    );
    if (!response.ok) throw new Error(`Deepgram STT failed: ${response.status} ${await response.text()}`);
    const body = (await response.json()) as {
      results?: { channels?: Array<{ alternatives?: Array<{ transcript?: string }> }> };
    };
    return {
      text: body.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? '',
    };
  }
}
