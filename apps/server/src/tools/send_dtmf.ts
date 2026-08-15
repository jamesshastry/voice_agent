import { z } from 'zod';
import type { ToolDef } from './types.js';
import { prisma } from '../db/client.js';
import { sendDtmfDigits } from '../integrations/twilio.js';

const schema = z.object({
  digits: z
    .string()
    .regex(/^[0-9*#]+$/)
    .describe('DTMF digits to press, e.g. "2" or "1234"'),
});

export const sendDtmf: ToolDef<typeof schema, { acknowledged: true; sent: boolean }> = {
  name: 'send_dtmf',
  description:
    'Press keypad digits during a phone call (for IVR navigation). Use when the IVR says "press N for X".',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['digits'],
    properties: { digits: { type: 'string', pattern: '^[0-9*#]+$' } },
  },
  schema,
  async execute({ digits }, ctx) {
    if (ctx.sendDtmf) {
      return { acknowledged: true, sent: await ctx.sendDtmf(digits) };
    }

    const attempt = await prisma.callAttempt.findFirst({
      where: {
        outcome: 'IN_PROGRESS',
        twilioCallSid: { not: null },
        ...(ctx.conversationId
          ? { conversationId: ctx.conversationId }
          : ctx.taskTargetId
            ? { taskTargetId: ctx.taskTargetId }
            : {}),
      },
      orderBy: { startedAt: 'desc' },
    });

    if (!attempt?.twilioCallSid) {
      return { acknowledged: true, sent: false };
    }

    await sendDtmfDigits(attempt.twilioCallSid, digits);
    return { acknowledged: true, sent: true };
  },
};
