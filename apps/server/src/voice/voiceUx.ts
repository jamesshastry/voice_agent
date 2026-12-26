// Conversation feel, with the raw numbers kept in front of any score.

import type { DerivedTurnMetrics } from './metrics.js';
import { percentile } from './stats.js';

export interface VoiceUx {
  turns: number;
  deadAirRate: number | null;
  missedResponseRate: number;
  errorRate: number;
  p50Ms: number | null;
  p95Ms: number | null;
  bargeIn: 'not exercised' | number;
  score: number | null;
  weights: string;
}

export function voiceUx(rows: DerivedTurnMetrics[]): VoiceUx {
  const delays = rows.map((r) => r.e2eLatencyMs).filter((v): v is number => typeof v === 'number');
  const barge = rows.map((r) => r.bargeInLatencyMs).filter((v): v is number => typeof v === 'number');
  const missed = rows.length ? (rows.length - delays.length) / rows.length : 0;
  const errors = rows.length ? rows.filter((r) => r.errorCount > 0).length / rows.length : 0;
  const p50 = percentile(delays, 0.5);
  return {
    turns: rows.length,
    deadAirRate: delays.length ? delays.filter((d) => d > 2000).length / delays.length : null,
    missedResponseRate: missed,
    errorRate: errors,
    p50Ms: p50,
    p95Ms: percentile(delays, 0.95),
    bargeIn: barge.length ? (percentile(barge, 0.5) ?? 0) : 'not exercised',
    // A navigation aid only. Missing audio hurts most, then errors, then delay.
    score: rows.length && p50 !== null
      ? Math.max(0, Math.round(100 - missed * 60 - errors * 25 - Math.min(15, p50 / 200)))
      : null,
    weights: '100 - 60×missed - 25×errors - up to 15 for delay',
  };
}
