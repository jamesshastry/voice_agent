// Comparing live calls, without claiming more than the sample can support.
//
// Voice only is a floor for delay, not a rival product. It feels faster
// partly because there's no face to disappoint.

export interface LiveRating {
  whole: number;
  voice: number;
  /** Null for voice only. There was no face to judge. */
  face: number | null;
  idle: number | null;
  lipSync: number | null;
  notes: string;
  /** Script steps the transcript shows, filled in by the server. */
  skipped: string[];
}

export interface SessionLike {
  arm: string;
  provider: string;
  participant: string;
  status: string;
  metrics: string | null;
  rating: string | null;
  reservedMicros: number;
  costMicros?: number | null;
  isTest?: boolean;
  workerRegion: string;
}

const parse = <T>(raw: string | null): T | null => {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

const average = (values: number[]): number | null =>
  values.length ? Number((values.reduce((a, b) => a + b, 0) / values.length).toFixed(2)) : null;

/** What the transcript can't show. We flag it instead of assuming it happened. */
export function skippedScriptSteps(transcript: Array<{ role: string; text: string }>): string[] {
  const said = transcript.filter((turn) => turn.role === 'user');
  const skipped: string[] = [];
  if (said.length < 2) skipped.push('interruption');
  if (said.length < 4) skipped.push('long pause', 'hard name', 'impossible request');
  return skipped;
}

export interface ArmResults {
  arm: string;
  provider: string;
  calls: number;
  people: number;
  ratedPeople: number;
  failedCalls: number;
  workerCoverage: number;
  ratings: number;
  whole: number | null;
  voice: number | null;
  face: number | null;
  idle: number | null;
  lipSync: number | null;
  medianFirstAudioMs: number | null;
  medianFirstVideoMs: number | null;
  medianDurationMs: number | null;
  reservedUsd: number;
  medianResponseMs: number | null;
  medianLlmTtftMs: number | null;
  medianTtsTtfbMs: number | null;
  medianEndOfUtteranceMs: number | null;
  splitTurns: number;
  interruptions: number;
  estimatedUsd: number | null;
  regions: string[];
}

export function compareArms(sessions: SessionLike[]): {
  arms: ArmResults[];
  winner: string | null;
  warning: string | null;
} {
  const ended = sessions.filter((session) => session.status === 'ENDED' && !session.isTest);
  const byArm = new Map<string, SessionLike[]>();
  for (const session of ended) byArm.set(session.arm, [...(byArm.get(session.arm) ?? []), session]);

  const arms: ArmResults[] = [...byArm.entries()].map(([arm, group]) => {
    const ratings = group.map((s) => parse<LiveRating>(s.rating)).filter(Boolean) as LiveRating[];
    const boxes = group.map((s) => parse<Record<string, any>>(s.metrics) ?? {});
    const metrics = boxes.map((b) => (b.browser ?? b) as Record<string, number>);
    const worker = boxes.map((b) => b.worker?.summary).filter(Boolean) as Array<Record<string, any>>;
    const w = (key: string) => worker.map((x) => x[key]).filter((v): v is number => typeof v === 'number');
    const pick = (key: string) =>
      metrics.map((m) => m[key]).filter((v): v is number => typeof v === 'number');
    const score = (key: 'whole' | 'voice' | 'face' | 'idle' | 'lipSync') =>
      average(ratings.map((r) => r[key]).filter((v): v is number => typeof v === 'number'));
    return {
      arm,
      provider: group[0]?.provider ?? '',
      calls: group.length,
      people: new Set(group.map((s) => s.participant.trim().toLowerCase())).size,
      ratedPeople: new Set(group.filter((s)=>s.rating).map((s)=>s.participant.trim().toLowerCase())).size,
      failedCalls: sessions.filter((s)=>s.arm===arm && s.status==='FAILED' && !s.isTest).length,
      workerCoverage: group.length ? worker.length/group.length : 0,
      ratings: ratings.length,
      whole: score('whole'),
      voice: score('voice'),
      face: score('face'),
      idle: score('idle'),
      lipSync: score('lipSync'),
      medianFirstAudioMs: median(pick('firstAudioMs')),
      medianFirstVideoMs: median(pick('firstVideoMs')),
      medianDurationMs: median(pick('durationMs')),
      reservedUsd: Number((group.reduce((sum, s) => sum + s.reservedMicros, 0) / 1_000_000).toFixed(2)),
      medianResponseMs: median(worker.flatMap((x) => Array.isArray(x.responseMs) ? x.responseMs : [])),
      medianLlmTtftMs: median(w('llmTtftMs')),
      medianTtsTtfbMs: median(w('ttsTtfbMs')),
      medianEndOfUtteranceMs: median(w('endOfUtteranceDelayMs')),
      splitTurns: w('splitTurns').reduce((a,b)=>a+b,0),
      interruptions: w('interruptions').reduce((a,b)=>a+b,0),
      estimatedUsd: group.some((s)=>s.costMicros) ? Number((group.reduce((n,s)=>n+(s.costMicros??0),0)/1_000_000).toFixed(2)) : null,
      regions: [...new Set(group.map((s) => s.workerRegion))],
    };
  });

  // Faces compete with faces. The control stays out of the ranking.
  const faces = arms.filter((arm) => arm.provider !== 'none');
  const people = new Set(ended.map((s) => s.participant.trim().toLowerCase())).size;
  const ranked=[...faces].sort((a,b)=>(b.whole??-1)-(a.whole??-1));
  const tie=ranked.length>=2 && ranked[0]?.whole===ranked[1]?.whole;
  const enough = faces.length >= 2 && !tie && faces.every((arm) => arm.calls >= 5 && arm.ratings >= 5 && arm.ratedPeople >= 3);
  return {
    arms: arms.sort((a, b) => a.arm.localeCompare(b.arm)),
    winner: enough
      ? (ranked[0]?.arm ?? null)
      : null,
    warning: enough
      ? null
      : `No winner yet${tie ? ', because the leading faces tie' : ''}. Every face needs five rated calls from at least three people.`,
  };
}
