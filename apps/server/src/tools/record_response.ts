import { z } from 'zod';
import type { ToolDef } from './types.js';
import { prisma } from '../db/client.js';

const schema = z.object({
  payload: z
    .record(z.unknown())
    .describe('Structured response payload, schema defined by the playbook'),
  source: z.enum(['voice', 'sms']).default('voice'),
});

export const recordResponse: ToolDef<typeof schema, { responseId: string }> = {
  name: 'record_response',
  description:
    'Record a structured response captured from the target. Use when the target has answered the ask.',
  schema,
  async execute({ payload, source }, ctx) {
    if (!ctx.taskTargetId) throw new Error('record_response requires taskTargetId in context');
    const created = await prisma.response.create({
      data: {
        taskTargetId: ctx.taskTargetId,
        payload: JSON.stringify(payload),
        source,
      },
    });
    return { responseId: created.id };
  },
};
