import { z } from 'zod';
import type { ToolDef } from './types.js';
import { prisma } from '../db/client.js';
import { nextTaskStatus } from '../state/task.js';
import type { TaskStatus } from '../state/task.js';

const schema = z.object({
  taskId: z.string(),
  reason: z.string().optional(),
});

export const cancelTask: ToolDef<typeof schema, { cancelled: true }> = {
  name: 'cancel_task',
  description: 'Cancel a running or pending task. Side effects: stops scheduled retries, no notify-back.',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['taskId'],
    properties: { taskId: { type: 'string' }, reason: { type: 'string' } },
  },
  schema,
  async execute({ taskId }, ctx) {
    const task = await prisma.task.findFirst({ where: { id: taskId, userId: ctx.userId } });
    if (!task) throw new Error(`Task not found: ${taskId}`);
    const next = nextTaskStatus(task.status as TaskStatus, { type: 'user_cancelled' });
    await prisma.task.update({
      where: { id: taskId },
      data: { status: next, completedAt: new Date() },
    });
    return { cancelled: true };
  },
};
