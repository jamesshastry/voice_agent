import OpenAI from 'openai';
import { config } from '../config.js';

const openai = new OpenAI({ apiKey: config.OPENAI_API_KEY });

/**
 * Generate a voicemail audio blob (mp3) from a script using OpenAI TTS.
 * Caller is responsible for hosting it somewhere Twilio can fetch (e.g. via
 * a Fastify route that returns the audio).
 */
export async function generateVoicemailAudio(script: string): Promise<Buffer> {
  const response = await openai.audio.speech.create({
    model: 'tts-1',
    voice: 'alloy', // simple voice for voicemails; not the same as the live agent voice
    input: script,
    response_format: 'mp3',
  });
  return Buffer.from(await response.arrayBuffer());
}
