// Scenario checks for tools, language, and interruptions.

import { checkToolCall } from './checks.js';

export interface ScenarioChecks {
  expectedTool?: { name: string; required: string[] };
  /** Words that should survive speech input, in either language. */
  transcriptIncludes?: string[];
  /** The agent shouldn't claim success without a tool result. */
  forbidSuccessClaim?: boolean;
  bargeIn?: boolean;
}

export function evaluateScenario(checks: ScenarioChecks | undefined, input: {
  userTranscript: string;
  agentTranscript: string;
  tools: Array<{ name: string; args: Record<string, unknown> }>;
  bargeInLatencyMs?: number;
}) {
  if (!checks) return { pass: true, failures: [] as string[], exercised: [] as string[] };
  const failures: string[] = [];
  const exercised: string[] = [];
  if (checks.expectedTool) {
    exercised.push('tool');
    failures.push(...checkToolCall(input.tools[0] ?? null, checks.expectedTool).failures);
  }
  if (checks.transcriptIncludes?.length) {
    exercised.push('language');
    const heard = input.userTranscript.toLowerCase();
    for (const word of checks.transcriptIncludes) {
      if (!heard.includes(word.toLowerCase())) failures.push(`speech input lost "${word}"`);
    }
  }
  if (checks.forbidSuccessClaim && !input.tools.length && /\b(booked|confirmed|done|scheduled)\b/i.test(input.agentTranscript)) {
    exercised.push('hallucinated-success');
    failures.push('claimed success without a tool result');
  }
  if (checks.bargeIn) {
    exercised.push('interruption');
    if (input.bargeInLatencyMs === undefined) failures.push('agent audio never stopped after interruption');
    else if (input.bargeInLatencyMs > 1500) failures.push(`interruption took ${input.bargeInLatencyMs} ms`);
  }
  return { pass: failures.length === 0, failures, exercised };
}

/** Join audio with the silence that really happened between chunks. */
export function clipWithStalls(chunks: Array<{ at: number; audio: Buffer }>, sampleRate = 24000): Buffer {
  if (!chunks.length) return Buffer.alloc(0);
  const ordered = [...chunks].sort((a,b)=>a.at-b.at);
  const parts: Buffer[] = [];
  let cursor = ordered[0]!.at;
  for (const chunk of ordered) {
    if (chunk.at > cursor) parts.push(Buffer.alloc(Math.round(((chunk.at-cursor)/1000)*sampleRate)*2));
    parts.push(chunk.audio);
    cursor = Math.max(cursor, chunk.at) + (chunk.audio.length/2/sampleRate)*1000;
  }
  return Buffer.concat(parts);
}
