// The one brain every live arm shares.
//
// The model and prompt stay fixed here, on the server, and the worker can't
// change them per provider. If the brain changed with the face, the result
// would say nothing about faces. This follows chaijai's api/voice/llm.js.

import { createHash, timingSafeEqual } from 'node:crypto';

export const LIVE_SYSTEM_PROMPT = `You are the voice in a live avatar experiment. A person is talking with you to judge how the conversation feels, not to get work done.

Speak in plain, simple English. Keep answers short, usually one or two sentences, because a person has to listen to every word. Ask at most one question at a time.

You are an AI, and you said so when the call started. Don't claim to be human. You don't have tools, a calendar, or the internet, so don't promise to book, look up, or send anything. When you can't answer, say so plainly and offer what you can talk about instead.

Don't use lists, headings, or symbols that sound odd out loud. If the person pauses or interrupts, just follow what they say next.`;

export const LIVE_DISCLOSURE =
  "Hi, I'm an AI avatar with a cloned voice, and this call is part of an experiment.";

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

const MAX_TURNS = 24;
export const MAX_TEXT_MESSAGES = 100;
const MAX_TURN_CHARS = 2_000;

/** Compare secrets without leaking their length through timing. */
export function sameSecret(given: string, expected: string): boolean {
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(expected).digest();
  return timingSafeEqual(a, b) && given.length === expected.length;
}

function contentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter(
        (part): part is { type: 'text'; text: string } =>
          Boolean(part) && typeof part === 'object' &&
          (part as { type?: unknown }).type === 'text' &&
          typeof (part as { text?: unknown }).text === 'string',
      )
      .map((part) => part.text)
      .join(' ');
  }
  return '';
}

/**
 * Keep capped user and assistant turns that end with the person speaking.
 * System and tool messages get dropped, because the prompt is ours.
 */
export function toTurns(raw: unknown): ChatTurn[] | null {
  if (!Array.isArray(raw)) return null;
  const turns: ChatTurn[] = [];
  for (const message of raw) {
    if (!message || typeof message !== 'object') continue;
    const { role, content } = message as { role?: unknown; content?: unknown };
    if (role !== 'user' && role !== 'assistant') continue;
    const text = contentText(content).trim().slice(0, MAX_TURN_CHARS);
    if (text) turns.push({ role, content: text });
  }
  const kept = turns.slice(-MAX_TURNS);
  while (kept.length && kept[0]?.role !== 'user') kept.shift();
  return kept.length && kept[kept.length - 1]?.role === 'user' ? kept : null;
}

export function countUserMessages(raw: unknown): number {
  return Array.isArray(raw) ? raw.filter((m:any)=>m?.role==='user' && contentText(m.content).trim()).length : 0;
}

/** The request we send the model. The worker doesn't choose any of this. */
export function brainRequest(model: string, turns: ChatTurn[], stream: boolean) {
  return {
    model,
    messages: [{ role: 'system', content: LIVE_SYSTEM_PROMPT }, ...turns],
    stream,
    temperature: 0.7,
    max_tokens: 220,
  };
}
