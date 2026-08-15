import { z } from 'zod';
import type { ToolDef } from './types.js';
import { prisma } from '../db/client.js';
import { emit } from '../orchestration/EventBus.js';
import { getPlaybook } from '../playbooks/index.js';
import { nextTaskTargetStatus } from '../state/taskTarget.js';
import type { TaskTargetStatus } from '../state/taskTarget.js';
import { nextAttemptOutcome } from '../state/attempt.js';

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
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['payload'],
    properties: {
      payload: { type: 'object', additionalProperties: true },
      source: { type: 'string', enum: ['voice', 'sms'], default: 'voice' },
    },
  },
  schema,
  async execute({ payload, source }, ctx) {
    if (!ctx.taskTargetId) throw new Error('record_response requires taskTargetId in context');
    const taskTarget = await prisma.taskTarget.findUnique({
      where: { id: ctx.taskTargetId },
      include: { task: true },
    });
    if (!taskTarget) throw new Error(`Task target not found: ${ctx.taskTargetId}`);
    const playbook = getPlaybook(taskTarget.task.kind);
    const validatedPayload = playbook.responseSchema.parse(payload);
    const taskParams = playbook.taskParamsSchema.parse(JSON.parse(taskTarget.task.params));
    playbook.validateResponse?.(validatedPayload, taskParams);
    const created = await prisma.response.create({
      data: {
        taskTargetId: ctx.taskTargetId,
        payload: JSON.stringify(validatedPayload),
        source,
      },
    });
    const nextStatus = nextTaskTargetStatus(taskTarget.status as TaskTargetStatus, {
      type: 'response_recorded',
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
        outcome: nextAttemptOutcome('IN_PROGRESS', { type: 'call_completed_with_response' }),
        endedAt: new Date(),
      },
    });
    emit({ type: 'taskTarget.responded', taskTargetId: ctx.taskTargetId });
    return { responseId: created.id };
  },
};
