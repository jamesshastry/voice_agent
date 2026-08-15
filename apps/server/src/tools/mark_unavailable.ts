import { z } from 'zod';
import type { ToolDef } from './types.js';
import { prisma } from '../db/client.js';
import { emit } from '../orchestration/EventBus.js';

const schema = z.object({
  reason: z.string().describe('Why the target is opting out / unavailable'),
});

export const markUnavailable: ToolDef<typeof schema, { acknowledged: true }> = {
  name: 'mark_unavailable',
  description:
    'Mark this target as unavailable / opted-out. Use when they explicitly decline or say wrong number.',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['reason'],
    properties: { reason: { type: 'string' } },
  },
  schema,
  async execute({ reason }, ctx) {
    if (!ctx.taskTargetId) throw new Error('mark_unavailable requires taskTargetId in context');
    await prisma.taskTarget.updateMany({
      where: {
        id: ctx.taskTargetId,
        status: { notIn: ['RESPONDED', 'UNREACHABLE', 'OPTED_OUT'] },
      },
      data: { status: 'OPTED_OUT', lastActionAt: new Date() },
    });
    await prisma.callAttempt.updateMany({
      where: { taskTargetId: ctx.taskTargetId, outcome: 'IN_PROGRESS' },
      data: { outcome: 'DECLINED', endedAt: new Date() },
    });
    await prisma.response.create({
      data: {
        taskTargetId: ctx.taskTargetId,
        source: 'voice',
        payload: JSON.stringify({ unavailable: true, reason }),
      },
    });
    emit({ type: 'taskTarget.optedOut', taskTargetId: ctx.taskTargetId });
    return { acknowledged: true };
  },
};
