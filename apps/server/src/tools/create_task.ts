import type { ToolDef } from './types.js';
import { createTaskForUser, taskCreateSchema } from '../tasks/service.js';

type Result = { taskId: string; title: string; status: string };

export const createTask: ToolDef<typeof taskCreateSchema, Result> = {
  name: 'create_task',
  description:
    'Create a task after the user explicitly confirms the complete plan. This immediately starts outreach.',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['kind', 'title', 'context', 'params', 'targets'],
    properties: {
      kind: {
        type: 'string',
        enum: ['group_coordination', 'doctor_appointment', 'automotive_service'],
      },
      title: { type: 'string' },
      context: { type: 'string' },
      params: { type: 'object', additionalProperties: true },
      targets: {
        type: 'array',
        minItems: 1,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['targetId', 'playbookParams'],
          properties: {
            targetId: { type: 'string' },
            playbookParams: { type: 'object', additionalProperties: true },
          },
        },
      },
    },
  },
  schema: taskCreateSchema,
  async execute(args, ctx) {
    const task = await createTaskForUser(ctx.userId, args);
    return { taskId: task.id, title: task.title, status: task.status };
  },
};
