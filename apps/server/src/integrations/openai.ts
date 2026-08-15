import OpenAI from 'openai';
import { config } from '../config.js';

export const openai = new OpenAI({ apiKey: config.OPENAI_API_KEY });

/**
 * Mint an ephemeral Realtime token for the browser to use directly.
 * The browser opens a WebRTC connection to OpenAI using this token,
 * never exposing the long-lived API key.
 */
export interface EphemeralSession {
  client_secret: { value: string; expires_at: number };
  id: string;
  model: string;
  voice: string;
}

export async function createEphemeralRealtimeSession(opts: {
  systemPrompt: string;
  voice?: string;
  tools?: Array<{ name: string; description: string; parameters: unknown }>;
}): Promise<EphemeralSession> {
  // Uses the OpenAI Realtime "client_secret" flow.
  // See https://platform.openai.com/docs/guides/realtime — endpoint may evolve.
  const res = await fetch('https://api.openai.com/v1/realtime/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
      'OpenAI-Beta': 'realtime=v1',
    },
    body: JSON.stringify({
      model: config.OPENAI_REALTIME_MODEL,
      voice: opts.voice ?? config.OPENAI_REALTIME_VOICE,
      instructions: opts.systemPrompt,
      input_audio_transcription: { model: config.OPENAI_TRANSCRIPTION_MODEL },
      tools: opts.tools?.map((t) => ({
        type: 'function',
        name: t.name,
        description: t.description,
        parameters: t.parameters,
      })),
    }),
  });
  if (!res.ok) {
    throw new Error(`OpenAI Realtime session create failed: ${res.status} ${await res.text()}`);
  }
  return (await res.json()) as EphemeralSession;
}
