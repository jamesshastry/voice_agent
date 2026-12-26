// Live call reservations in Postgres.
//
// Caps fail closed. If the database can't answer, this throws and the route
// refuses the call, because a provider bills minutes that nobody can cap
// after the fact.

import { prisma } from '../../db/client.js';
import { checkCaps, dayStart, isStale, monthStart, reservedMicros, type CapReason } from './caps.js';
import type { LiveArm, LiveSettings } from './settings.js';

// One lock for every reservation, so two people clicking at once can't both
// pass a cap that only had room for one call.
const RESERVATION_LOCK = 727_271;

export type Reservation =
  | { ok: true; sessionId: string; reservedMicros: number }
  | { ok: false; reason: CapReason };

export async function reserveLiveSession(input: {
  arm: LiveArm;
  settings: LiveSettings;
  participant: string;
  roomName: string;
  recordingOptIn: boolean;
  isTest?: boolean;
  now?: Date;
}): Promise<Reservation> {
  const now = input.now ?? new Date();
  const reservation = reservedMicros(input.arm, input.settings.sessionSeconds);

  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${RESERVATION_LOCK})`;

      const open = await tx.liveSession.findMany({
        where: { participant: input.participant, endedAt: null, status: { in: ['RESERVED', 'RUNNING'] } },
        select: { createdAt: true, sessionSeconds: true },
      });
      const [callsTodayForPerson, callsToday, month] = await Promise.all([
        tx.liveSession.count({
          where: { participant: input.participant, createdAt: { gte: dayStart(now) } },
        }),
        tx.liveSession.count({ where: { createdAt: { gte: dayStart(now) } } }),
        tx.liveSession.aggregate({
          where: { provider: input.arm.provider, createdAt: { gte: monthStart(now) } },
          _sum: { reservedMicros: true },
        }),
      ]);

      const reason = checkCaps(
        {
          activeForPerson: open.filter((s) => !isStale(s.createdAt, s.sessionSeconds, now)).length,
          callsTodayForPerson,
          callsToday,
          reservedMicrosThisMonth: month._sum.reservedMicros ?? 0,
        },
        input.settings,
        reservation,
      );
      if (reason) return { ok: false as const, reason };

      const session = await tx.liveSession.create({
        data: {
          arm: input.arm.id,
          provider: input.arm.provider,
          participant: input.participant,
          roomName: input.roomName,
          sessionSeconds: input.settings.sessionSeconds,
          workerRegion: input.settings.workerRegion,
          reservedMicros: reservation,
          recordingOptIn: input.recordingOptIn,
          isTest: input.isTest ?? false,
          createdAt: now,
        },
        select: { id: true },
      });
      return { ok: true as const, sessionId: session.id, reservedMicros: reservation };
    },
    // A cold Neon can take a while, and a person is waiting to talk.
    { timeout: 10_000, maxWait: 5_000 },
  );
}

function metricBox(raw: string | null): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw ?? '{}') as Record<string, unknown>;
    // Early calls stored browser timings flat. Keep reading them.
    return parsed.browser || parsed.worker ? parsed : { browser: parsed };
  } catch { return {}; }
}

export async function endLiveSession(input: {
  sessionId: string; endReason: string; transcript?: unknown; metrics?: Record<string, number>;
}): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "LiveSession" WHERE id = ${input.sessionId} FOR UPDATE`;
    const session = await tx.liveSession.findUnique({ where: { id: input.sessionId }, select: { endedAt: true, metrics: true } });
    if (!session || session.endedAt) return false;
    const box = metricBox(session.metrics);
    if (input.metrics) box.browser = input.metrics;
    await tx.liveSession.update({ where: { id: input.sessionId }, data: {
      status: input.endReason === 'error' ? 'FAILED' : 'ENDED',
      endReason: input.endReason, endedAt: new Date(),
      transcript: input.transcript === undefined ? undefined : JSON.stringify(input.transcript),
      metrics: JSON.stringify(box),
    }});
    return true;
  });
}

export async function saveWorkerMetrics(sessionId: string, worker: unknown, costMicros: number): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "LiveSession" WHERE id = ${sessionId} FOR UPDATE`;
    const session = await tx.liveSession.findUnique({ where: { id: sessionId }, select: { metrics: true } });
    if (!session) return false;
    const box = metricBox(session.metrics);
    box.worker = worker;
    await tx.liveSession.update({ where: { id: sessionId }, data: { metrics: JSON.stringify(box), costMicros } });
    return true;
  });
}
