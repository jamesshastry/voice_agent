import { z } from 'zod';
import type { ToolDef } from './types.js';
import { cancelTaskForUser } from '../tasks/service.js';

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
    await cancelTaskForUser(ctx.userId, taskId);
    return { cancelled: true };
  },
};
