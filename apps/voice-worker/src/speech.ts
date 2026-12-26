// What the voice says, as opposed to what the transcript shows.
//
// Chaijai learned this the hard way: a domain comes back letter by letter,
// and a cloned voice runs sentences together. Respellings come from
// LIVE_SPEECH_RESPELLINGS as JSON, for example {"simuland.ai":"Simuland"}.

import { TransformStream, type ReadableStream } from 'node:stream/web';

export const SENTENCE_BREAK = ' <break time="0.35s" /> ';

export function parseRespellings(raw: string | undefined): Array<[RegExp, string]> {
  if (!raw?.trim()) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
    return Object.entries(parsed)
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[0].length > 0)
      .slice(0, 50)
      .map(([from, to]) => [new RegExp(`\\b${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), to]);
  } catch {
    return [];
  }
}

/**
 * Respell names, drop web addresses, and pause between sentences. A pause
 * needs a capital after it, so decimals and abbreviations keep flowing.
 */
export function speakText(
  text: string,
  respellings: Array<[RegExp, string]> = [],
  sentenceBreaks = true,
): string {
  const said = respellings.reduce(
    (current, [pattern, say]) => current.replace(pattern, say),
    text.replace(/https?:\/\/\S+/g, ''),
  );
  // Only ElevenLabs reads the break tag. Another voice would say it out loud.
  return sentenceBreaks ? said.replace(/([.!?])\s+(?=[A-Z"'])/g, `$1${SENTENCE_BREAK}`) : said;
}

/**
 * Apply speakText to a stream. Text waits for the last space, so a word cut
 * across chunks never gets respelled half-way.
 */
export function speechTransform(respellings: Array<[RegExp, string]>, sentenceBreaks = true) {
  return (input: ReadableStream<string>): ReadableStream<string> => {
    let pending = '';
    return input.pipeThrough(
      new TransformStream<string, string>({
        transform(chunk, controller) {
          pending += chunk;
          let cut = Math.max(pending.lastIndexOf(' '), pending.lastIndexOf('\n'));
          while (cut > 0 && /[.!?]\s*$/.test(pending.slice(0, cut + 1))) {
            const before = pending.slice(0, cut);
            cut = Math.max(before.lastIndexOf(' '), before.lastIndexOf('\n'));
          }
          if (cut < 0) return;
          const ready = pending.slice(0, cut + 1);
          pending = pending.slice(cut + 1);
          const out = speakText(ready, respellings, sentenceBreaks);
          if (out) controller.enqueue(out);
        },
        flush(controller) {
          const out = speakText(pending, respellings, sentenceBreaks);
          if (out) controller.enqueue(out);
          pending = '';
        },
      }),
    );
  };
}
