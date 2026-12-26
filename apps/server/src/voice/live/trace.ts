// Turning live events into numbers a report can defend.
//
// Every duration stays inside one clock. Browser timings and worker timings
// live in separate boxes, and this code never subtracts one from the other.

export interface LiveEvent {
  /** Milliseconds from the start of that clock's work. */
  at: number;
  name: string;
  data?: Record<string, number | string | boolean>;
}

export interface WorkerSummary {
  avatarJoinMs: number | null;
  /** Person stops speaking to the agent starting, per answered turn. */
  responseMs: number[];
  medianResponseMs: number | null;
  llmTtftMs: number | null;
  ttsTtfbMs: number | null;
  endOfUtteranceDelayMs: number | null;
  transcriptionDelayMs: number | null;
  userTurns: number;
  agentTurns: number;
  splitTurns: number;
  interruptions: number;
  falseInterruptions: number;
  errors: number;
  promptTokens: number;
  completionTokens: number;
  speechCharacters: number;
  speechAudioMs: number;
  sttAudioMs: number;
}

export function medianOf(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const m = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? (sorted[m] as number) : ((sorted[m - 1] as number) + (sorted[m] as number)) / 2;
}

const num = (event: LiveEvent, key: string): number | null =>
  typeof event.data?.[key] === 'number' ? (event.data[key] as number) : null;

export function summarizeWorker(events: LiveEvent[]): WorkerSummary {
  const ordered = [...events].sort((a, b) => a.at - b.at);
  const responseMs: number[] = [];
  let userStoppedAt: number | null = null;
  let heardFinal = false;
  let seenAgent = false;
  let agentSpeaking = false;
  let interruptions = 0;
  let finalsSinceAgent = 0;
  let splitTurns = 0;

  for (const event of ordered) {
    if (event.name === 'user_state' && event.data?.state === 'speaking') {
      if (agentSpeaking) interruptions += 1;
      userStoppedAt = null;
    }
    if (event.name === 'user_state' && event.data?.state === 'listening') userStoppedAt = event.at;
    if (event.name === 'user_final') {
      heardFinal = true;
      finalsSinceAgent += 1;
      if (finalsSinceAgent > 1) splitTurns += 1;
    }
    if (event.name === 'agent_state') {
      agentSpeaking = event.data?.state === 'speaking';
      if (agentSpeaking) {
        finalsSinceAgent = 0;
        if (seenAgent && heardFinal && userStoppedAt !== null && event.at >= userStoppedAt) {
          responseMs.push(event.at - userStoppedAt);
          userStoppedAt = null;
          heardFinal = false;
        }
        seenAgent = true;
      }
    }
  }

  const metric = (type: string, key: string) =>
    ordered
      .filter((e) => e.name === 'metric' && e.data?.type === type)
      .map((e) => num(e, key))
      .filter((v): v is number => v !== null && v > 0);
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

  return {
    avatarJoinMs: ordered.find((e) => e.name === 'face_ready')?.at ?? null,
    responseMs,
    medianResponseMs: medianOf(responseMs),
    llmTtftMs: medianOf(metric('llm_metrics', 'ttftMs')),
    ttsTtfbMs: medianOf(metric('tts_metrics', 'ttfbMs')),
    endOfUtteranceDelayMs: medianOf(metric('eou_metrics', 'endOfUtteranceDelayMs')),
    transcriptionDelayMs: medianOf(metric('eou_metrics', 'transcriptionDelayMs')),
    userTurns: ordered.filter((e) => e.name === 'user_final').length,
    agentTurns: ordered.filter((e) => e.name === 'agent_state' && e.data?.state === 'speaking').length,
    splitTurns,
    interruptions,
    falseInterruptions: ordered.filter((e) => e.name === 'false_interruption').length,
    errors: ordered.filter((e) => e.name === 'error').length,
    promptTokens: sum(metric('llm_metrics', 'promptTokens')),
    completionTokens: sum(metric('llm_metrics', 'completionTokens')),
    speechCharacters: sum(metric('tts_metrics', 'charactersCount')),
    speechAudioMs: sum(metric('tts_metrics', 'audioDurationMs')),
    sttAudioMs: sum(metric('stt_metrics', 'audioDurationMs')),
  };
}

/**
 * An estimated cost from usage we saw. Providers bill late and in their own
 * units, so the report calls this pending rather than final.
 */
export function estimatedCostMicros(input: {
  provider: string;
  durationMs: number;
  summary: WorkerSummary;
  costPerMinuteUsd: number;
}): number {
  // The arm price already bundles face, voice, speech input, model, and
  // LiveKit. Time is the honest driver we can measure for every provider.
  void input.provider;
  void input.summary;
  return Math.round((input.durationMs / 60_000) * input.costPerMinuteUsd * 1_000_000);
}
