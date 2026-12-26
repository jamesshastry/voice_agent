// Live avatar settings, read from the environment with safe limits.
// Pure, and it never returns a key value to a caller that shows data.
// A missing key means "skip this provider", not "crash the server".

export type LiveProviderId = 'anam' | 'lemonslice' | 'bey' | 'tavus' | 'none';

export interface LiveArm {
  id: string;
  provider: LiveProviderId;
  label: string;
  /** True when the worker can run this provider today. */
  built: boolean;
  /** Environment names this arm needs. Missing names skip the arm. */
  needs: string[];
  /** Worst-case cost for one minute, for budget checks before a call. */
  costPerMinuteUsd: number;
  sessionSeconds: number;
  /** Where a person gets a key. Shown on the setup screen. */
  keyUrl: string | null;
  note: string;
}

// Prices come from docs/13-live-avatar-experiments.md, read on 2026-12-25.
// Each number also allows for the voice, speech input, model, and LiveKit,
// because the cap must cover the whole call and not just the face.
export const LIVE_ARMS: readonly LiveArm[] = [
  {
    id: 'live-none',
    provider: 'none',
    label: 'Voice only (control)',
    built: true,
    needs: [],
    costPerMinuteUsd: 0.08,
    sessionSeconds: 900,
    keyUrl: null,
    note: 'No face. This tells you what a face costs in delay.',
  },
  {
    id: 'live-anam',
    provider: 'anam',
    label: 'Anam',
    built: true,
    needs: ['ANAM_API_KEY', 'ANAM_AVATAR_ID'],
    costPerMinuteUsd: 0.35,
    sessionSeconds: 300,
    keyUrl: 'https://lab.anam.ai/api-keys',
    note: 'The face chaijai runs in production.',
  },
  {
    id: 'live-lemonslice',
    provider: 'lemonslice',
    label: 'LemonSlice',
    built: true,
    needs: ['LEMONSLICE_API_KEY', 'LEMONSLICE_AVATAR'],
    costPerMinuteUsd: 0.3,
    sessionSeconds: 300,
    keyUrl: 'https://lemonslice.com',
    note: 'One image becomes the face, with the same brain and voice.',
  },
  {
    id: 'live-bey',
    provider: 'bey',
    label: 'Beyond Presence',
    built: false,
    needs: ['BEY_API_KEY'],
    costPerMinuteUsd: 0.3,
    sessionSeconds: 300,
    keyUrl: 'https://bey.dev',
    note: 'Planned after LemonSlice.',
  },
  {
    id: 'live-tavus',
    provider: 'tavus',
    label: 'Tavus',
    built: false,
    needs: ['TAVUS_API_KEY'],
    costPerMinuteUsd: 0.45,
    sessionSeconds: 300,
    keyUrl: 'https://platform.tavus.io',
    note: 'A pricey quality check. Its managed path would not share our brain.',
  },
];

export const DEFAULT_LIVE_AGENT_NAME = 'voice-agent-sandbox';

export interface LiveSettings {
  livekitUrl: string | null;
  livekitApiKey: string | null;
  livekitApiSecret: string | null;
  /** Our own dispatch name. Never reuse a production agent name here. */
  agentName: string;
  workerRegion: string;
  llmSecret: string | null;
  /** Names only. This lets the setup screen say what is missing. */
  present: ReadonlySet<string>;
  sessionSeconds: number;
  dailyCalls: number;
  dailyCallsPerPerson: number;
  monthlyBudgetUsd: number;
}

type Env = Record<string, string | undefined>;

const text = (env: Env, name: string): string | null => {
  const value = env[name]?.trim();
  if (!value) return null;
  // The example file ships placeholders. Calling them ready would fail a
  // call halfway in, instead of saying what's missing on the setup screen.
  if (/your[-_]|xxx|example|redacted|changeme/i.test(value)) return null;
  return value;
};

function bounded(env: Env, name: string, fallback: number, min: number, max: number): number {
  const value = Number(env[name]);
  if (!Number.isFinite(value) || env[name]?.trim() === '' || env[name] === undefined) return fallback;
  return Math.min(max, Math.max(min, value));
}

const TRACKED = [
  'LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET', 'OPENAI_API_KEY',
  'ANAM_API_KEY', 'ANAM_AVATAR_ID', 'LEMONSLICE_API_KEY', 'LEMONSLICE_AVATAR_ID', 'LEMONSLICE_IMAGE_URL', 'BEY_API_KEY', 'TAVUS_API_KEY',
  'DEEPGRAM_API_KEY',
] as const;

export function liveSettings(env: Env): LiveSettings {
  const present = new Set<string>(TRACKED.filter((name) => text(env, name)));
  // The voice counts as ready under either spelling of the ElevenLabs key.
  if ((text(env, 'ELEVENLABS_API_KEY') || text(env, 'ELEVEN_API_KEY')) && text(env, 'ELEVENLABS_VOICE_ID')) {
    present.add('ELEVENLABS_VOICE');
  }
  if (text(env, 'LEMONSLICE_AVATAR_ID') || text(env, 'LEMONSLICE_IMAGE_URL')) present.add('LEMONSLICE_AVATAR');
  if (text(env, 'LIVE_LLM_SECRET') || text(env, 'VOICE_LLM_SECRET')) present.add('LIVE_LLM_SECRET');

  return {
    livekitUrl: text(env, 'LIVEKIT_URL'),
    livekitApiKey: text(env, 'LIVEKIT_API_KEY'),
    livekitApiSecret: text(env, 'LIVEKIT_API_SECRET'),
    // Deliberately not LIVEKIT_AGENT_NAME. A copied production file would
    // point sandbox calls at a production worker, or the other way round.
    agentName: text(env, 'LIVE_AVATAR_AGENT_NAME') ?? DEFAULT_LIVE_AGENT_NAME,
    workerRegion: text(env, 'LIVE_AVATAR_WORKER_REGION') ?? 'local',
    llmSecret: text(env, 'LIVE_LLM_SECRET') ?? text(env, 'VOICE_LLM_SECRET'),
    present,
    sessionSeconds: Math.floor(bounded(env, 'LIVE_AVATAR_SESSION_SECONDS', 900, 30, 1800)),
    dailyCalls: Math.floor(bounded(env, 'LIVE_AVATAR_DAILY_CALLS', 20, 1, 500)),
    dailyCallsPerPerson: Math.floor(bounded(env, 'LIVE_AVATAR_DAILY_CALLS_PER_PERSON', 10, 1, 100)),
    monthlyBudgetUsd: bounded(env, 'LIVE_AVATAR_MONTHLY_BUDGET_USD', 20, 0, 10_000),
  };
}

export type ArmState = 'ready' | 'missing-keys' | 'not-built';

export interface ArmStatus {
  arm: LiveArm;
  state: ArmState;
  missing: string[];
  /** Worst-case cost of one full call, in dollars. */
  maxCallUsd: number;
}

export function armStatuses(settings: LiveSettings): ArmStatus[] {
  return LIVE_ARMS.map((arm) => {
    const missing = arm.needs.filter((name) => !settings.present.has(name));
    const state: ArmState = !arm.built ? 'not-built' : missing.length ? 'missing-keys' : 'ready';
    return {
      arm,
      state,
      missing,
      maxCallUsd: Number(((Math.min(settings.sessionSeconds, arm.sessionSeconds) / 60) * arm.costPerMinuteUsd).toFixed(2)),
    };
  });
}

export function findArm(id: string): LiveArm | null {
  return LIVE_ARMS.find((arm) => arm.id === id) ?? null;
}

/** What the whole live path needs before any arm can run. */
export function liveMissing(settings: LiveSettings): string[] {
  const missing: string[] = [];
  if (!settings.livekitUrl) missing.push('LIVEKIT_URL');
  if (!settings.livekitApiKey) missing.push('LIVEKIT_API_KEY');
  if (!settings.livekitApiSecret) missing.push('LIVEKIT_API_SECRET');
  if (!settings.llmSecret) missing.push('LIVE_LLM_SECRET');
  if (!settings.present.has('OPENAI_API_KEY')) missing.push('OPENAI_API_KEY');
  return missing;
}
