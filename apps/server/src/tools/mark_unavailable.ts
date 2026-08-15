import { z } from 'zod';
import type { ToolDef } from './types.js';
import { prisma } from '../db/client.js';
import { emit } from '../orchestration/EventBus.js';
import { nextTaskTargetStatus } from '../state/taskTarget.js';
import type { TaskTargetStatus } from '../state/taskTarget.js';
import { nextAttemptOutcome } from '../state/attempt.js';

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
    const taskTarget = await prisma.taskTarget.findUnique({ where: { id: ctx.taskTargetId } });
    if (!taskTarget) throw new Error(`Task target not found: ${ctx.taskTargetId}`);
    const nextStatus = nextTaskTargetStatus(taskTarget.status as TaskTargetStatus, {
      type: 'opted_out',
    });
    await prisma.taskTarget.updateMany({
      where: {
        id: ctx.taskTargetId,
        status: { notIn: ['RESPONDED', 'UNREACHABLE', 'OPTED_OUT'] },
      },
      data: { status: nextStatus, lastActionAt: new Date() },
    });
    await prisma.callAttempt.updateMany({
      where: { taskTargetId: ctx.taskTargetId, outcome: 'IN_PROGRESS' },
      data: {
        outcome: nextAttemptOutcome('IN_PROGRESS', { type: 'declined_by_target' }),
        endedAt: new Date(),
      },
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
