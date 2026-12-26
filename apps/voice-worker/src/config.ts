// Worker settings and dispatch checks. Pure, with no LiveKit imports, so
// offline tests can cover them. The shape follows chaijai's voice worker.

export const DEFAULT_AGENT_NAME = 'voice-agent-sandbox';
export const DEFAULT_MAX_SESSION_SECONDS = 900;
const MAX_SESSION_CEILING = 900;

/** The disclosure always comes first. No arm skips it for a cleaner test. */
export function opener(provider: string): string {
  return provider === 'none'
    ? "Hi, I'm an AI voice with a cloned voice, and this call is part of an experiment. Please ask me anything."
    : "Hi, I'm an AI avatar with a cloned voice, and this call is part of an experiment. Please ask me anything.";
}

export const GOODBYE =
  "We've reached the time limit for this call. Thanks for talking with me. Please add your rating while it's still fresh.";

export type Provider = 'anam' | 'lemonslice' | 'none';

export interface WorkerConfig {
  apiUrl: string;
  llmUrl: string;
  llmSecret: string;
  agentName: string;
  maxSessionSeconds: number;
  elevenVoiceId: string | null;
  elevenModel: string;
  elevenSpeed: number;
  deepgramModel: string;
  sttVia: 'deepgram' | 'inference';
  anamAvatarId: string | null;
  anamAvatarModel: string | undefined;
  anamName: string;
  lemonsliceAvatarId: string | null;
  lemonsliceImageUrl: string | null;
  lemonsliceModel: string | undefined;
  missing: string[];
}

const text = (env: Record<string, string | undefined>, name: string): string | null => {
  const value = env[name]?.trim();
  return value ? value : null;
};

const positiveInt = (value: unknown): number | null => {
  const n = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
};

export function workerConfig(env: Record<string, string | undefined>): WorkerConfig {
  // The server also holds the brain locally. On LiveKit Cloud, LIVE_API_URL
  // must point at the deployed API, because localhost won't be there.
  const apiUrl = (text(env, 'LIVE_API_URL') ?? 'http://localhost:3000').replace(/\/+$/, '');
  const llmSecret = text(env, 'LIVE_LLM_SECRET') ?? text(env, 'VOICE_LLM_SECRET');
  const missing = ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'].filter(
    (name) => !text(env, name),
  );
  if (!llmSecret) missing.push('LIVE_LLM_SECRET');

  return {
    apiUrl,
    llmUrl: `${apiUrl}/api/experiments/live/llm`,
    llmSecret: llmSecret ?? '',
    // Never LIVEKIT_AGENT_NAME. A copied production file must not let this
    // worker take production calls.
    agentName: text(env, 'LIVE_AVATAR_AGENT_NAME') ?? DEFAULT_AGENT_NAME,
    maxSessionSeconds: Math.min(
      positiveInt(env.LIVE_AVATAR_SESSION_SECONDS) ?? DEFAULT_MAX_SESSION_SECONDS,
      MAX_SESSION_CEILING,
    ),
    elevenVoiceId:
      (text(env, 'ELEVEN_API_KEY') || text(env, 'ELEVENLABS_API_KEY'))
        ? text(env, 'ELEVENLABS_VOICE_ID')
        : null,
    elevenModel: text(env, 'ELEVENLABS_MODEL') ?? 'eleven_flash_v2_5',
    // A cloned voice races at 1.0. Chaijai settled on 0.88.
    elevenSpeed: Math.min(Math.max(Number(env.ELEVENLABS_SPEED) || 0.88, 0.7), 1.2),
    deepgramModel: text(env, 'DEEPGRAM_MODEL') ?? 'nova-3',
    sttVia: text(env, 'DEEPGRAM_API_KEY') ? 'deepgram' : 'inference',
    anamAvatarId: text(env, 'ANAM_API_KEY') ? text(env, 'ANAM_AVATAR_ID') : null,
    anamAvatarModel: text(env, 'ANAM_AVATAR_MODEL') ?? undefined,
    anamName: text(env, 'ANAM_AVATAR_NAME') ?? 'Avatar',
    lemonsliceAvatarId: text(env, 'LEMONSLICE_API_KEY') ? text(env, 'LEMONSLICE_AVATAR_ID') : null,
    lemonsliceImageUrl: text(env, 'LEMONSLICE_API_KEY') && !text(env, 'LEMONSLICE_AVATAR_ID') ? text(env, 'LEMONSLICE_IMAGE_URL') : null,
    lemonsliceModel: text(env, 'LEMONSLICE_MODEL') ?? undefined,
    missing,
  };
}

export interface JobMetadata {
  sessionId: string;
  arm: string;
  provider: Provider;
  maxSessionSeconds: number | null;
}

const ID_RE = /^[\w.:-]{1,80}$/;

/**
 * The server signed this dispatch, so we trust its source. We still check
 * its shape, and anything odd falls back to the voice-only control.
 */
export function parseJobMetadata(raw: string | undefined, fallbackSessionId = 'live'): JobMetadata {
  let data: Record<string, unknown> = {};
  try {
    const parsed = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) data = parsed;
  } catch {
    // Defaults below.
  }
  const provider: Provider = data.provider === 'anam' || data.provider === 'lemonslice' ? data.provider : 'none';
  return {
    sessionId:
      typeof data.sessionId === 'string' && ID_RE.test(data.sessionId)
        ? data.sessionId
        : fallbackSessionId,
    arm: typeof data.arm === 'string' && ID_RE.test(data.arm) ? data.arm : 'live-none',
    provider,
    maxSessionSeconds: positiveInt(data.maxSessionSeconds),
  };
}

/** The shorter of the worker limit and the limit the server reserved. */
export function sessionCapSeconds(workerMax: number, tokenMax: number | null): number {
  return tokenMax ? Math.min(workerMax, tokenMax) : workerMax;
}
