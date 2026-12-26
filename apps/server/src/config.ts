import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

// npm workspace scripts run with apps/server as cwd, while the documented
// environment file lives at the repository root. Resolve it from this module
// so dev and compiled builds load the same file.
loadDotenv({ path: resolve(dirname(fileURLToPath(import.meta.url)), '../../../.env') });

const schema = z.object({
  SERVER_PORT: z.coerce.number().int().positive().default(3000),
  SERVER_HOST: z.string().default('0.0.0.0'),

  PUBLIC_BASE_URL: z.string().url().default('http://localhost:3000'),

  DATABASE_URL: z.string().min(1),

  OPENAI_API_KEY: z.string().min(1),
  OPENAI_REALTIME_MODEL: z.string().default('gpt-realtime'),
  OPENAI_REALTIME_VOICE: z.string().default('marin'),
  OPENAI_TRANSCRIPTION_MODEL: z.string().default('gpt-4o-mini-transcribe'),
  OPENAI_TEXT_MODEL: z.string().default('gpt-4o-mini'),

  DEEPGRAM_API_KEY: z.string().optional(),
  ELEVENLABS_API_KEY: z.string().optional(),
  // Chaijai and the LiveKit plugin use this shorter name.
  ELEVEN_API_KEY: z.string().optional(),
  ELEVENLABS_VOICE_ID: z.string().optional(),
  CARTESIA_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),

  // Live avatar experiments. All optional: a missing key skips a provider
  // with a plain reason. Numbers stay as text here, and live/settings.ts
  // gives them safe limits.
  LIVEKIT_URL: z.string().optional(),
  LIVEKIT_API_KEY: z.string().optional(),
  LIVEKIT_API_SECRET: z.string().optional(),
  LIVE_AVATAR_AGENT_NAME: z.string().optional(),
  LIVE_AVATAR_WORKER_REGION: z.string().optional(),
  LIVE_LLM_SECRET: z.string().optional(),
  VOICE_LLM_SECRET: z.string().optional(),
  ANAM_API_KEY: z.string().optional(),
  ANAM_AVATAR_ID: z.string().optional(),
  LEMONSLICE_API_KEY: z.string().optional(),
  LEMONSLICE_AVATAR_ID: z.string().optional(),
  LEMONSLICE_IMAGE_URL: z.string().optional(),
  BEY_API_KEY: z.string().optional(),
  TAVUS_API_KEY: z.string().optional(),
  LIVE_AVATAR_SESSION_SECONDS: z.string().optional(),
  LIVE_AVATAR_DAILY_CALLS: z.string().optional(),
  LIVE_AVATAR_DAILY_CALLS_PER_PERSON: z.string().optional(),
  LIVE_AVATAR_MONTHLY_BUDGET_USD: z.string().optional(),

  // Phone work is optional. Live avatars and replay run without Twilio.
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_PHONE_NUMBER: z
    .string()
    .regex(/^\+[1-9]\d{6,14}$/, 'must be E.164')
    .optional()
    .or(z.literal('')),
  TWILIO_VALIDATE_SIGNATURES: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),

  SEED_USER_NAME: z.string().min(1),
  SEED_USER_PHONE_E164: z.string().regex(/^\+[1-9]\d{6,14}$/, 'must be E.164'),
  SEED_USER_EMAIL: z.string().email().optional().or(z.literal('')),

  WEB_ORIGIN: z.string().url().optional(),
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Invalid environment variables:');
  console.error(parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const config = parsed.data;
export type Config = typeof config;
