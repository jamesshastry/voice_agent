// Live avatar experiments: setup checks, capped room tokens, and the
// shared brain the worker calls. There's no login by design, so caps and
// a private deployment carry the weight. Read docs/13 before changing this.

import type { FastifyPluginAsync } from 'fastify';
import { RoomServiceClient } from 'livekit-server-sdk';
import { z } from 'zod';
import { config } from '../config.js';
import { prisma } from '../db/client.js';
import { MAX_TEXT_MESSAGES, brainRequest, countUserMessages, sameSecret, toTurns } from '../voice/live/brain.js';
import { capMessage } from '../voice/live/caps.js';
import {
  armStatuses,
  findArm,
  liveMissing,
  liveSettings,
  type LiveSettings,
} from '../voice/live/settings.js';
import { createLiveRoomToken, dispatchMetadata, newLiveRoom } from '../voice/live/session.js';
import { endLiveSession, reserveLiveSession, saveWorkerMetrics } from '../voice/live/store.js';
import { compareArms, skippedScriptSteps } from '../voice/live/results.js';
import { estimatedCostMicros, summarizeWorker } from '../voice/live/trace.js';

const sessionSchema = z.object({
  armId: z.string().min(1).max(40),
  participant: z.string().trim().min(1).max(60),
  testCall: z.boolean().default(false),
});

const endSchema = z.object({
  endReason: z.enum(['person-left', 'limit', 'error']),
  transcript: z
    .array(z.object({ role: z.enum(['user', 'assistant']), text: z.string().max(2_000) }))
    .max(200)
    .optional(),
  // Browser-clock timings only. The worker will report its own clock later,
  // and nobody should subtract one clock from the other.
  metrics: z.record(z.string().max(60), z.number().finite()).optional(),
});

const score = z.number().int().min(1).max(5);
const ratingSchema = z.object({
  whole: score,
  voice: score,
  face: score.nullable().default(null),
  idle: score.nullable().default(null),
  lipSync: score.nullable().default(null),
  notes: z.string().max(1_000).default(''),
});

type Check = { state: 'ready' | 'missing' | 'error' | 'unknown'; detail: string };

async function databaseCheck(): Promise<Check> {
  try {
    const rows = await prisma.$queryRaw<Array<{ present: boolean }>>`
      SELECT to_regclass('"LiveSession"') IS NOT NULL AS present`;
    return rows[0]?.present
      ? { state: 'ready', detail: 'Postgres answered, and the live call table is there.' }
      : {
          state: 'missing',
          detail: 'Postgres answered, but the live call table is not there yet. Run npm run db:migrate.',
        };
  } catch {
    return { state: 'error', detail: 'Postgres did not answer. Live calls stay off until it does.' };
  }
}

async function livekitCheck(settings: LiveSettings): Promise<Check> {
  if (!settings.livekitUrl || !settings.livekitApiKey || !settings.livekitApiSecret) {
    return { state: 'missing', detail: 'Set LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET.' };
  }
  try {
    const host = settings.livekitUrl.replace(/^ws/, 'http');
    const client = new RoomServiceClient(host, settings.livekitApiKey, settings.livekitApiSecret);
    // A read-only call proves the keys work. Room names stay on the server.
    await Promise.race([
      client.listRooms(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5_000)),
    ]);
    return { state: 'ready', detail: 'LiveKit accepted the keys.' };
  } catch {
    return { state: 'error', detail: 'LiveKit did not accept the keys, or it did not answer in time.' };
  }
}

export const liveRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/experiments/live/setup', async () => {
    const settings = liveSettings(process.env);
    const [database, livekit] = await Promise.all([databaseCheck(), livekitCheck(settings)]);
    return {
      // No key values and no face ids ever leave the server here.
      checks: {
        database,
        livekit,
        brain: !settings.present.has('OPENAI_API_KEY')
          ? { state: 'missing', detail: 'OPENAI_API_KEY is missing or still a placeholder. The shared brain needs a real key.' }
          : settings.llmSecret
            ? { state: 'ready', detail: `The worker can call the shared brain (${config.OPENAI_TEXT_MODEL}).` }
            : { state: 'missing', detail: 'Set LIVE_LLM_SECRET to a long random value, on the server and the worker.' },
        worker: {
          state: 'unknown',
          detail: `LiveKit does not tell us if "${settings.agentName}" is registered. Run npm run dev:worker, or deploy the worker to LiveKit Cloud.`,
        },
        voice: settings.present.has('ELEVENLABS_VOICE')
          ? { state: 'ready', detail: 'ElevenLabs will speak, with the cloned voice you set.' }
          : { state: 'unknown', detail: 'No ElevenLabs voice is set, so the worker will use an OpenAI voice.' },
      },
      agentName: settings.agentName,
      workerRegion: settings.workerRegion,
      limits: {
        sessionSeconds: settings.sessionSeconds,
        dailyCalls: settings.dailyCalls,
        dailyCallsPerPerson: settings.dailyCallsPerPerson,
        monthlyBudgetUsd: settings.monthlyBudgetUsd,
      },
      arms: armStatuses(settings).map(({ arm, state, missing, maxCallUsd }) => ({
        id: arm.id,
        provider: arm.provider,
        label: arm.label,
        note: arm.note,
        keyUrl: arm.keyUrl,
        state,
        missing,
        maxCallUsd,
        sessionSeconds: Math.min(settings.sessionSeconds, arm.sessionSeconds),
      })),
    };
  });

  app.post('/api/experiments/live/sessions', async (req, reply) => {
    const body = sessionSchema.parse(req.body ?? {});
    const base = liveSettings(process.env);
    const missing = liveMissing(base);
    if (missing.length) {
      return reply.status(503).send({
        error: `Live calls need ${missing.join(', ')}. Add the values and restart the server.`,
      });
    }
    const arm = findArm(body.armId);
    const settings = { ...base, sessionSeconds: body.testCall ? 10 : Math.min(base.sessionSeconds, arm?.sessionSeconds ?? base.sessionSeconds) };
    const status = armStatuses(settings).find((candidate) => candidate.arm.id === body.armId);
    if (!arm || !status) return reply.status(404).send({ error: 'That live arm does not exist.' });
    if (status.state === 'not-built') {
      return reply.status(409).send({ error: `${arm.label} is not built yet.` });
    }
    if (status.state === 'missing-keys') {
      return reply.status(503).send({
        error: `${arm.label} needs ${status.missing.join(', ')}. Add the values and restart the server.`,
      });
    }

    const { roomName, identity } = newLiveRoom();
    let reservation;
    try {
      reservation = await reserveLiveSession({
        arm,
        settings,
        participant: body.participant.trim().replace(/\s+/g, ' '),
        roomName,
        recordingOptIn: false,
        isTest: body.testCall,
      });
    } catch (err) {
      // Caps fail closed: a silent database means no call.
      req.log.error({ err }, 'live call reservation failed');
      return reply.status(503).send({ error: 'The database did not answer, so no live call can start.' });
    }
    if (!reservation.ok) return reply.status(429).send({ error: capMessage(reservation.reason) });

    try {
      const participantToken = await createLiveRoomToken({
        settings,
        roomName,
        identity,
        metadata: dispatchMetadata({
          sessionId: reservation.sessionId,
          arm,
          maxSessionSeconds: settings.sessionSeconds,
        }),
      });
      return {
        sessionId: reservation.sessionId,
        serverUrl: settings.livekitUrl,
        participantToken,
        arm: arm.id,
        provider: arm.provider,
        sessionSeconds: settings.sessionSeconds,
        maxCallUsd: status.maxCallUsd,
        workerRegion: settings.workerRegion,
      };
    } catch (err) {
      req.log.error({ err }, 'live room token failed');
      await endLiveSession({ sessionId: reservation.sessionId, endReason: 'error' }).catch(() => undefined);
      return reply.status(502).send({ error: 'The room token could not be made. No call started.' });
    }
  });

  app.post('/api/experiments/live/sessions/:id/end', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = endSchema.parse(req.body ?? {});
    const ended = await endLiveSession({
      sessionId: id,
      endReason: body.endReason,
      transcript: body.transcript,
      metrics: body.metrics,
    });
    return ended ? { ok: true } : reply.status(404).send({ error: 'That live call is not open.' });
  });

  app.post('/api/experiments/live/sessions/:id/worker-metrics', async (req, reply) => {
    const settings = liveSettings(process.env);
    const auth = req.headers.authorization ?? '';
    const given = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!settings.llmSecret || !given || !sameSecret(given, settings.llmSecret)) {
      return reply.status(401).send({ error: 'Unauthorized' });
    }
    const { id } = req.params as { id: string };
    const body = z.object({
      durationMs: z.number().finite().min(0).max(3_600_000),
      events: z.array(z.object({
        at: z.number().finite().min(0), name: z.string().max(60),
        data: z.record(z.string().max(60), z.union([z.number().finite(), z.string().max(120), z.boolean()])).optional(),
      })).max(600),
    }).parse(req.body ?? {});
    const session = await prisma.liveSession.findUnique({ where: { id }, select: { arm: true, provider: true } });
    if (!session) return reply.status(404).send({ error: 'That live call does not exist.' });
    const summary = summarizeWorker(body.events);
    const arm = findArm(session.arm);
    const cost = estimatedCostMicros({ provider: session.provider, durationMs: body.durationMs, summary, costPerMinuteUsd: arm?.costPerMinuteUsd ?? 0 });
    await saveWorkerMetrics(id, { clock: 'worker', durationMs: body.durationMs, events: body.events, summary, costState: 'estimated-pending-provider' }, cost);
    return { ok: true, summary };
  });

  app.post('/api/experiments/live/sessions/:id/rating', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = ratingSchema.parse(req.body ?? {});
    const session = await prisma.liveSession.findUnique({
      where: { id },
      select: { provider: true, transcript: true, rating: true, endedAt: true, status: true },
    });
    if (!session) return reply.status(404).send({ error: 'That live call does not exist.' });
    if (!session.endedAt || session.status !== 'ENDED') return reply.status(409).send({ error: 'That call did not finish cleanly, so it cannot be rated.' });
    if (session.rating) return reply.status(409).send({ error: 'That call already has a rating.' });
    let transcript: Array<{ role: string; text: string }> = [];
    try {
      transcript = JSON.parse(session.transcript ?? '[]') as typeof transcript;
    } catch {
      transcript = [];
    }
    const control = session.provider === 'none';
    await prisma.liveSession.update({
      where: { id },
      data: {
        rating: JSON.stringify({
          ...body,
          // Voice only has no face, idle face, or lip sync to judge.
          face: control ? null : body.face,
          idle: control ? null : body.idle,
          lipSync: control ? null : body.lipSync,
          skipped: skippedScriptSteps(transcript),
        }),
      },
    });
    return reply.status(201).send({ ok: true });
  });

  app.get('/api/experiments/live/results', async () => {
    const sessions = await prisma.liveSession.findMany({
      orderBy: { createdAt: 'desc' },
      take: 500,
      select: {
        id: true, arm: true, provider: true, participant: true, status: true,
        endReason: true, metrics: true, rating: true, reservedMicros: true, costMicros: true,
        workerRegion: true, createdAt: true,
      },
    });
    return { ...compareArms(sessions), sessions: sessions.slice(0, 30) };
  });

  app.get('/api/experiments/live/export', async (_req, reply) => {
    const settings = liveSettings(process.env);
    const sessions = await prisma.liveSession.findMany({ orderBy: { createdAt: 'asc' }, take: 500 });
    const results = compareArms(sessions);
    const lines = [
      '# Live avatar results', '',
      `Exported ${new Date().toISOString()}. Worker ${settings.agentName}, region ${settings.workerRegion}.`,
      `Call limit ${settings.sessionSeconds} seconds. Prices were read on 2026-12-25 and bundle the face, voice, speech input, model, and LiveKit.`,
      '', results.warning ?? `Leading face: ${results.winner}.`, '',
      '| Arm | Calls | People | Rated | Whole | First audio | First video | Reply | Split | Est. $ |',
      '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
      ...results.arms.map((a) => `| ${a.arm} | ${a.calls} | ${a.people} | ${a.ratings} | ${a.whole ?? 'n/a'} | ${a.medianFirstAudioMs ?? 'n/a'} | ${a.medianFirstVideoMs ?? 'n/a'} | ${a.medianResponseMs ?? 'n/a'} | ${a.splitTurns} | ${a.estimatedUsd ?? 'pending'} |`),
      '', '## Calls', '',
      'Browser and worker timings stay separate. No transcript text is included, because results should travel without private words.', '',
      ...sessions.map((x) => `- ${x.createdAt.toISOString()} ${x.arm} by ${x.participant}, ${x.status}/${x.endReason ?? 'open'}, region ${x.workerRegion}, rating ${x.rating ?? 'none'}, metrics ${x.metrics ?? 'none'}`),
    ];
    return reply.type('text/markdown').header('content-disposition', 'attachment; filename="live-avatar-results.md"').send(lines.join('\n') + '\n');
  });

  // The shared brain, in the shape the LiveKit worker expects. The worker is
  // the only caller, and a secret guards it.
  // Text works without a microphone. It uses the same brain and caps, and
  // it stays out of voice results because typing isn't a voice test.
  app.post('/api/experiments/live/text', async (req, reply) => {
    const body = z.object({ participant: z.string().trim().min(1).max(60), messages: z.unknown() }).parse(req.body ?? {});
    const settings = liveSettings(process.env);
    if (!settings.present.has('OPENAI_API_KEY')) return reply.status(503).send({ error: 'Text needs OPENAI_API_KEY.' });
    const turns = toTurns(body.messages);
    if (!turns) return reply.status(400).send({ error: 'Write a message first.' });
    if (countUserMessages(body.messages) > MAX_TEXT_MESSAGES) return reply.status(429).send({ error: `This text conversation has reached ${MAX_TEXT_MESSAGES} messages.` });
    const upstream = await fetch('https://api.openai.com/v1/chat/completions', {
      method:'POST', headers:{'Content-Type':'application/json',Authorization:`Bearer ${config.OPENAI_API_KEY}`},
      body: JSON.stringify(brainRequest(config.OPENAI_TEXT_MODEL, turns, false)), signal: AbortSignal.timeout(30_000),
    });
    if (!upstream.ok) return reply.status(502).send({ error: 'The model did not answer.' });
    const data = await upstream.json() as any;
    return { text: data.choices?.[0]?.message?.content ?? '' };
  });

  app.post('/api/experiments/live/llm', async (req, reply) => {
    const settings = liveSettings(process.env);
    if (!settings.llmSecret) return reply.status(404).send({ error: 'Not found' });
    const auth = req.headers.authorization ?? '';
    const given = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
    if (!given || !sameSecret(given, settings.llmSecret)) {
      return reply.status(401).send({ error: { message: 'Unauthorized', type: 'authentication_error' } });
    }

    const body = (req.body ?? {}) as { messages?: unknown; stream?: unknown };
    const turns = toTurns(body.messages);
    if (!turns) {
      return reply.status(400).send({ error: { message: 'messages must end with a user message' } });
    }
    const stream = body.stream === true;
    const upstream = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.OPENAI_API_KEY}`,
      },
      body: JSON.stringify(brainRequest(config.OPENAI_TEXT_MODEL, turns, stream)),
      signal: AbortSignal.timeout(45_000),
    });
    if (!upstream.ok || !upstream.body) {
      req.log.warn({ status: upstream.status }, 'live brain upstream failed');
      return reply.status(502).send({ error: { message: 'The model did not answer.' } });
    }
    if (!stream) return reply.type('application/json').send(await upstream.text());

    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
    });
    const reader = upstream.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        reply.raw.write(value);
      }
    } catch { reply.raw.destroy(); }
    finally { if (!reply.raw.destroyed) reply.raw.end(); }
    return reply;
  });
};
