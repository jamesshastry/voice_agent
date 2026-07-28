import { z } from 'zod';
import type { Playbook } from './types.js';
import OpenAI from 'openai';
import { config } from '../config.js';

const openai = new OpenAI({ apiKey: config.OPENAI_API_KEY });

const taskParamsSchema = z.object({}).passthrough();

const targetParamsSchema = z.object({
  ask: z.string().min(1).describe('What to ask this specific person'),
});

const responseSchema = z.object({
  availableDates: z.array(z.string()).default([]),
  blocked: z.array(z.string()).default([]),
  notes: z.string().default(''),
  confidence: z.enum(['high', 'medium', 'low']).default('medium'),
});

export const groupCoordination: Playbook<
  typeof taskParamsSchema,
  typeof targetParamsSchema,
  typeof responseSchema
> = {
  kind: 'group_coordination',
  targetKind: 'person',
  taskParamsSchema,
  targetParamsSchema,
  responseSchema,
  defaultTimeoutMs: 24 * 60 * 60 * 1000, // 24 hours
  outreachTools: ['record_response', 'mark_unavailable', 'end_call'],
  needsCredentials: false,

  buildOutreachPrompt(ctx) {
    const ask = (ctx.targetPlaybookParams.ask ?? '') as string;
    return `
You are a friendly, concise AI assistant calling on behalf of ${ctx.user.name}.

The event being planned:
${ctx.task.context}

You're calling ${ctx.target.name}.

Your single goal on this call:
${ask}

Guidelines:
- Open with a warm greeting and identify yourself: "Hi ${ctx.target.name}, this is ${ctx.user.name}'s assistant calling about ${ctx.task.title}."
- Get to the question quickly; don't ramble.
- If they're busy or it's a bad time, ask if they'd prefer a callback or text.
- Listen carefully and capture concrete dates / preferences / answers.
- When you've captured the answer, call the record_response tool with the structured payload, then call end_call.
- If they decline to participate or it's a wrong number, call mark_unavailable then end_call.
- Be warm but efficient. Aim for under 90 seconds.
`.trim();
  },

  buildVoicemailScript(ctx) {
    return `Hi, this is ${ctx.user.name}'s AI assistant calling about ${ctx.task.title}. Please give us a call back at this number, or reply by text. Thanks!`;
  },

  async summarize({ user, task, targets }) {
    const lines: string[] = [];
    lines.push(`Task: ${task.title}`);
    lines.push(`Context: ${task.context}`);
    lines.push('');
    lines.push('Per-person responses:');
    for (const { target, taskTarget, responses } of targets) {
      const latest = responses.at(-1);
      if (!latest) {
        lines.push(`- ${target.name}: ${taskTarget.status}`);
      } else {
        const payload = JSON.parse(latest.payload) as z.infer<typeof responseSchema>;
        lines.push(
          `- ${target.name}: available ${payload.availableDates.join(', ') || '(none specified)'}; blocked ${payload.blocked.join(', ') || '(none)'}; ${payload.notes || ''}`,
        );
      }
    }

    const completion = await openai.chat.completions.create({
      model: config.OPENAI_TEXT_MODEL,
      messages: [
        {
          role: 'system',
          content:
            'You are a concise summarizer for a personal AI concierge. Given per-person responses to a coordination task, produce a 2-3 sentence summary plus a clear recommendation. Suitable to be read aloud.',
        },
        { role: 'user', content: lines.join('\n') },
      ],
    });

    const summary = completion.choices[0]?.message?.content?.trim() ?? lines.join('\n');

    const structured = {
      perPerson: targets.map(({ target, taskTarget, responses }) => ({
        name: target.name,
        status: taskTarget.status,
        latest: responses.at(-1) ? JSON.parse(responses.at(-1)!.payload) : null,
      })),
    };

    return { summary, structured };
  },
};
