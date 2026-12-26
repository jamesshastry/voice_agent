// Worker-clock events for one live call. No transcript text travels here,
// because the browser already saves captions and timings don't need words.

export interface LiveEvent {
  at: number;
  name: string;
  data?: Record<string, number | string | boolean>;
}

export class Trace {
  private readonly events: LiveEvent[] = [];
  constructor(private readonly startedAt = Date.now()) {}

  mark(name: string, data?: LiveEvent['data'], at = Date.now()): void {
    if (this.events.length >= 600) return;
    this.events.push({ at: Math.max(0, at - this.startedAt), name, ...(data ? { data } : {}) });
  }

  all(): LiveEvent[] {
    return [...this.events];
  }
}

/** Keep only flat numbers and short labels from a provider metric. */
export function flatMetric(metric: unknown): Record<string, number | string | boolean> {
  const out: Record<string, number | string | boolean> = {};
  if (!metric || typeof metric !== 'object') return out;
  for (const [key, value] of Object.entries(metric)) {
    if (key === 'requestId' || key === 'speechId' || key === 'segmentId') continue;
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
    else if (typeof value === 'boolean') out[key] = value;
    else if (typeof value === 'string' && value.length <= 60) out[key] = value;
  }
  const metadata = (metric as { metadata?: { modelProvider?: unknown; modelName?: unknown } }).metadata;
  if (typeof metadata?.modelProvider === 'string') out.modelProvider = metadata.modelProvider.slice(0, 60);
  if (typeof metadata?.modelName === 'string') out.modelName = metadata.modelName.slice(0, 60);
  return out;
}
