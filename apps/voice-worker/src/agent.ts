// One LiveKit worker for every live face, following chaijai's voice worker.
//
// Speech input, the shared brain, and the voice stay fixed across arms. The
// dispatch only chooses the face, so a result can say something about faces.
// The worker starts the face before the session, speaks the disclosure
// first, and ends the call itself when the time runs out.

import {
  ServerOptions,
  cli,
  defineAgent,
  inference,
  log,
  voice,
  type JobContext,
} from '@livekit/agents';
import * as anam from '@livekit/agents-plugin-anam';
import * as lemonslice from '@livekit/agents-plugin-lemonslice';
import * as deepgram from '@livekit/agents-plugin-deepgram';
import * as elevenlabs from '@livekit/agents-plugin-elevenlabs';
import * as openai from '@livekit/agents-plugin-openai';
import OpenAI from 'openai';
import { fileURLToPath } from 'node:url';
import {
  GOODBYE,
  opener,
  parseJobMetadata,
  sessionCapSeconds,
  workerConfig,
  type WorkerConfig,
} from './config.js';
import { parseRespellings, speechTransform } from './speech.js';
import { Trace, flatMetric } from './trace.js';

const GOODBYE_PLAYOUT_MS = 12_000;

/** Faces live in one small registry, so a stranger can add a provider here. */
const AVATARS = {
  none: async (_cfg: WorkerConfig, _session: voice.AgentSession, _ctx: JobContext) => undefined,
  anam: async (cfg: WorkerConfig, session: voice.AgentSession, ctx: JobContext) => {
    if (!cfg.anamAvatarId) throw new Error('Anam needs ANAM_API_KEY and ANAM_AVATAR_ID on the worker.');
    const avatar = new anam.AvatarSession({
      personaConfig: { name: cfg.anamName, avatarId: cfg.anamAvatarId, avatarModel: cfg.anamAvatarModel },
    });
    await avatar.start(session, ctx.room);
  },
  lemonslice: async (cfg: WorkerConfig, session: voice.AgentSession, ctx: JobContext) => {
    if (!cfg.lemonsliceAvatarId && !cfg.lemonsliceImageUrl) {
      throw new Error('LemonSlice needs LEMONSLICE_API_KEY plus LEMONSLICE_AVATAR_ID or LEMONSLICE_IMAGE_URL on the worker.');
    }
    const avatar = new lemonslice.AvatarSession({
      ...(cfg.lemonsliceAvatarId ? { agentId: cfg.lemonsliceAvatarId } : { agentImageUrl: cfg.lemonsliceImageUrl as string }),
      agentPrompt: 'a warm person talking',
      agentIdlePrompt: 'a calm person listening',
      idleTimeout: 60,
      audioSampleRate: 24000,
      model: cfg.lemonsliceModel,
      extraPayload: { simulcast: true, aspectRatio: '2x3' },
    });
    await avatar.start(session, ctx.room);
  },
};

export default defineAgent({
  entry: async (ctx: JobContext) => {
    const logger = log().child({ module: 'live-avatar' });
    const cfg = workerConfig(process.env);
    if (cfg.missing.length) {
      throw new Error(`The live worker is missing ${cfg.missing.join(', ')}.`);
    }
    // The ElevenLabs plugin reads the shorter name.
    process.env.ELEVEN_API_KEY ||= process.env.ELEVENLABS_API_KEY;

    const meta = parseJobMetadata(ctx.job.metadata, `live-${ctx.job.id}`);
    const capSeconds = sessionCapSeconds(cfg.maxSessionSeconds, meta.maxSessionSeconds);
    const dispatchedAt = Date.now();
    const trace = new Trace(dispatchedAt);

    // The shared brain. No retries, because a retried turn would answer twice.
    const client = new OpenAI({
      apiKey: cfg.llmSecret,
      baseURL: cfg.apiUrl,
      maxRetries: 0,
      timeout: 45_000,
      defaultHeaders: {
        'x-session-id': meta.sessionId,
        ...(process.env.VERCEL_PROTECTION_BYPASS
          ? { 'x-vercel-protection-bypass': process.env.VERCEL_PROTECTION_BYPASS }
          : {}),
      },
      fetch: (_input, init) => fetch(cfg.llmUrl, init),
    });

    const usesElevenLabs = Boolean(cfg.elevenVoiceId);
    if (!usesElevenLabs && !process.env.OPENAI_API_KEY?.trim()) {
      throw new Error('The live worker needs an ElevenLabs voice or OPENAI_API_KEY.');
    }
    const session = new voice.AgentSession({
      stt:
        cfg.sttVia === 'deepgram'
          ? new deepgram.STT({ model: cfg.deepgramModel, language: 'en' })
          : new inference.STT({ model: `deepgram/${cfg.deepgramModel}`, language: 'en' }),
      llm: new openai.LLM({ client, model: 'shared-brain' }),
      tts: usesElevenLabs
        ? new elevenlabs.TTS({
            voiceId: cfg.elevenVoiceId as string,
            model: cfg.elevenModel,
            voiceSettings: {
              stability: 0.5,
              similarity_boost: 0.9,
              style: 0.2,
              use_speaker_boost: true,
              speed: cfg.elevenSpeed,
            },
            enableSsmlParsing: true,
          })
        : new openai.TTS({ model: 'gpt-4o-mini-tts', voice: 'ash' }),
      ttsTextTransforms: [
        'filter_markdown',
        'filter_emoji',
        speechTransform(parseRespellings(process.env.LIVE_SPEECH_RESPELLINGS), usesElevenLabs),
      ],
      turnHandling: { preemptiveGeneration: { preemptiveTts: true } },
    });

    session.on(voice.AgentSessionEventTypes.Error, (event) =>
      logger.warn({ error: String(event.error), sessionId: meta.sessionId }, 'live session error'),
    );
    let lastSpeechAt = Date.now();
    session.on(voice.AgentSessionEventTypes.UserStateChanged, (e) => {
      if (e.newState === 'speaking') lastSpeechAt = Date.now();
      trace.mark('user_state', { state: e.newState }, e.speechTimestamp ?? e.createdAt);
    });
    session.on(voice.AgentSessionEventTypes.AgentStateChanged, (e) => {
      if (e.newState === 'speaking') lastSpeechAt = Date.now();
      trace.mark('agent_state', { state: e.newState }, e.createdAt);
    });
    session.on(voice.AgentSessionEventTypes.UserInputTranscribed, (e) => {
      if (e.isFinal) trace.mark('user_final', { characters: e.transcript.length }, e.createdAt);
    });
    session.on(voice.AgentSessionEventTypes.MetricsCollected, (e) =>
      trace.mark('metric', flatMetric(e.metrics), e.createdAt));
    session.on(voice.AgentSessionEventTypes.AgentFalseInterruption, () => trace.mark('false_interruption'));
    session.on(voice.AgentSessionEventTypes.OverlappingSpeech, () => trace.mark('overlapping_speech'));
    session.on(voice.AgentSessionEventTypes.Error, () => trace.mark('error'));

    let reporting: Promise<void> | null = null;
    const report = (reason: string): Promise<void> => {
      reporting ??= (async () => {
      trace.mark('close', { reason });
      for (let attempt = 0; attempt < 3; attempt++) {
       try {
        const response = await fetch(`${cfg.apiUrl}/api/experiments/live/sessions/${encodeURIComponent(meta.sessionId)}/worker-metrics`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${cfg.llmSecret}`,
            ...(process.env.VERCEL_PROTECTION_BYPASS
              ? { 'x-vercel-protection-bypass': process.env.VERCEL_PROTECTION_BYPASS }
              : {}),
          },
          body: JSON.stringify({ events: trace.all(), durationMs: Date.now() - dispatchedAt }),
          signal: AbortSignal.timeout(10_000),
        });
        if (response.ok) return;
        logger.warn({ status: response.status, attempt, sessionId: meta.sessionId }, 'worker metrics refused');
       } catch (err) {
        logger.warn({ error: String(err), attempt, sessionId: meta.sessionId }, 'worker metrics did not save');
       }
       await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      }
      })();
      return reporting;
    };
    session.on(voice.AgentSessionEventTypes.Close, (event) => {
      logger.info({ reason: event.reason, sessionId: meta.sessionId, provider: meta.provider }, 'live session closed');
      void report(String(event.reason));
    });
    ctx.addShutdownCallback(async () => { await report('job_shutdown'); });

    await ctx.connect();
    ctx.room.on('dataReceived', (payload: Uint8Array, _participant: unknown, _kind: unknown, topic?: string) => {
      if (topic !== 'lemonslice') return;
      try {
        const data = JSON.parse(new TextDecoder().decode(payload)) as Record<string, any>;
        trace.mark(`lemonslice_${String(data.type ?? 'event')}`, {
          ...(typeof data.time_to_first_push === 'number' ? { timeToFirstPushMs: data.time_to_first_push * 1000 } : {}),
          ...(typeof data.tts_audio_delay === 'boolean' ? { ttsAudioDelay: data.tts_audio_delay } : {}),
          ...(typeof data.fatal === 'boolean' ? { fatal: data.fatal } : {}),
        });
      } catch { logger.warn('LemonSlice sent an unreadable event'); }
    });

    // The face first. It replaces the session's audio output, and starting
    // it second can lose speech that was already waiting.
    await AVATARS[meta.provider](cfg, session, ctx);
    trace.mark('face_ready', { provider: meta.provider });
    logger.info(
      {
        sessionId: meta.sessionId,
        arm: meta.arm,
        provider: meta.provider,
        // Worker clock only. Don't subtract browser timings from this.
        avatarJoinMs: Date.now() - dispatchedAt,
        clock: 'worker',
      },
      'live face ready',
    );

    await session.start({
      agent: new voice.Agent({
        // The server owns the prompt and ignores system messages.
        instructions: 'The system prompt is applied by the server.',
      }),
      room: ctx.room,
      inputOptions: { textEnabled: false, deleteRoomOnClose: true },
      outputOptions: { syncTranscription: false },
      // Recording is a choice a person makes later, never a default.
      record: false,
    });

    session.say(opener(meta.provider), { allowInterruptions: false });

    // A hard limit here, because the browser countdown is only a courtesy.
    const timers: ReturnType<typeof setTimeout>[] = [];
    timers.push(
      setTimeout(() => {
        logger.info({ sessionId: meta.sessionId, capSeconds }, 'live session limit reached');
        try {
          session.say(GOODBYE, { allowInterruptions: false });
        } catch {
          // The session is already closing.
        }
        timers.push(
          setTimeout(() => {
            session.shutdown({ reason: 'max_session_length' });
            ctx.deleteRoom().catch(() => undefined);
            ctx.shutdown('max session length');
          }, GOODBYE_PLAYOUT_MS),
        );
      }, capSeconds * 1000),
    );
    // Idle calls still bill face and room minutes. Warn once, then hang up.
    let warned = false;
    const idle = setInterval(() => {
      const quietMs = Date.now() - lastSpeechAt;
      if (quietMs > 45_000 && !warned) {
        warned = true;
        try { session.say("I haven't heard anything for a while, so I'll end the call soon.", { allowInterruptions: true }); } catch {}
        lastSpeechAt = Date.now() - 45_000; // goodbye still gets its 15 seconds
      } else if (quietMs > 60_000) {
        clearInterval(idle);
        trace.mark('idle_timeout');
        session.shutdown({ reason: 'idle_timeout' });
        ctx.deleteRoom().catch(() => undefined);
        ctx.shutdown('idle timeout');
      }
      if (quietMs < 45_000) warned = false;
    }, 1000);
    ctx.addShutdownCallback(async () => {
      clearInterval(idle);
      for (const timer of timers) clearTimeout(timer);
    });
  },
});

cli.runApp(
  new ServerOptions({
    agent: fileURLToPath(import.meta.url),
    agentName: workerConfig(process.env).agentName,
    port: Number(process.env.PORT) || undefined,
  }),
);
