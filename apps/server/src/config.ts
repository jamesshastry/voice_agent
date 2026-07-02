import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  SERVER_PORT: z.coerce.number().int().positive().default(3000),
  SERVER_HOST: z.string().default('0.0.0.0'),

  PUBLIC_BASE_URL: z.string().url(),

  DATABASE_URL: z.string().min(1),

  OPENAI_API_KEY: z.string().min(1),
  OPENAI_REALTIME_MODEL: z.string().default('gpt-realtime'),
  OPENAI_REALTIME_VOICE: z.string().default('marin'),
  OPENAI_TEXT_MODEL: z.string().default('gpt-4o-mini'),

  DEEPGRAM_API_KEY: z.string().optional(),
  ELEVENLABS_API_KEY: z.string().optional(),
  ELEVENLABS_VOICE_ID: z.string().optional(),
  CARTESIA_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),

  TWILIO_ACCOUNT_SID: z.string().min(1),
  TWILIO_AUTH_TOKEN: z.string().min(1),
  TWILIO_PHONE_NUMBER: z.string().regex(/^\+[1-9]\d{6,14}$/, 'must be E.164'),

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
