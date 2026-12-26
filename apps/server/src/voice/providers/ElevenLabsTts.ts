import { config } from '../../config.js';
import type { TtsProvider } from './types.js';

export class ElevenLabsTts implements TtsProvider {
  readonly id: string;

  constructor(private readonly model = 'eleven_flash_v2_5') {
    this.id = `elevenlabs:${model}`;
  }

  isAvailable(): boolean {
    return Boolean((config.ELEVENLABS_API_KEY || config.ELEVEN_API_KEY) && config.ELEVENLABS_VOICE_ID);
  }

  async *synthesize(text: string, signal?: AbortSignal): AsyncIterable<Buffer> {
    if (!(config.ELEVENLABS_API_KEY || config.ELEVEN_API_KEY) || !config.ELEVENLABS_VOICE_ID) {
      throw new Error('ELEVENLABS_API_KEY and ELEVENLABS_VOICE_ID are required');
    }
    const response = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(config.ELEVENLABS_VOICE_ID)}/stream?output_format=pcm_24000`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': (config.ELEVENLABS_API_KEY || config.ELEVEN_API_KEY) as string,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text,
          model_id: this.model,
        }),
        signal,
      },
    );
    if (!response.ok || !response.body) {
      throw new Error(`ElevenLabs TTS failed: ${response.status} ${await response.text()}`);
    }
    for await (const chunk of response.body) {
      yield Buffer.from(chunk);
    }
  }
}
