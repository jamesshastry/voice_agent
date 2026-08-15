import { z } from 'zod';
import { prisma } from '../db/client.js';
import { emit } from '../orchestration/EventBus.js';
import { dispatcher } from '../orchestration/OutreachDispatcher.js';
import { getPlaybook, listPlaybookKinds } from '../playbooks/index.js';
import { nextTaskStatus } from '../state/task.js';
import type { TaskStatus } from '../state/task.js';

export const taskCreateSchema = z.object({
  kind: z.string().refine((kind) => listPlaybookKinds().includes(kind), 'unknown task kind'),
  title: z.string().trim().min(1),
  context: z.string(),
  params: z.record(z.unknown()),
  targets: z
    .array(
      z.object({
        targetId: z.string(),
        playbookParams: z.record(z.unknown()),
      }),
    )
    .min(1)
    .refine(
      (targets) => new Set(targets.map((target) => target.targetId)).size === targets.length,
      'duplicate targets are not allowed',
    ),
});

export class TaskServiceError extends Error {}

export async function createTaskForUser(userId: string, input: unknown) {
  const body = taskCreateSchema.parse(input);
  const playbook = getPlaybook(body.kind);
  const taskParams = playbook.taskParamsSchema.parse(body.params);

  try {
    playbook.validateTargetCount?.(taskParams, body.targets.length);
  } catch (error) {
    throw new TaskServiceError(error instanceof Error ? error.message : String(error));
  }

  const validatedTargets = await Promise.all(
    body.targets.map(async (item) => {
      const target = await prisma.target.findFirst({
        where: { id: item.targetId, userId },
      });
      if (!target) throw new TaskServiceError(`Target not found: ${item.targetId}`);
      if (target.kind !== playbook.targetKind) {
        throw new TaskServiceError(`${body.kind} tasks require ${playbook.targetKind} targets`);
      }
      return {
        targetId: target.id,
        playbookParams: playbook.targetParamsSchema.parse(item.playbookParams),
      };
    }),
  );

  const task = await prisma.task.create({
    data: {
      userId,
      kind: body.kind,
      title: body.title,
      context: body.context,
      params: JSON.stringify(taskParams),
      timeoutAt: new Date(Date.now() + playbook.defaultTimeoutMs),
      targets: {
        create: validatedTargets.map((target) => ({
          targetId: target.targetId,
          playbookParams: JSON.stringify(target.playbookParams),
        })),
      },
    },
  });

  emit({ type: 'task.created', taskId: task.id });
  return task;
}

export async function cancelTaskForUser(userId: string, taskId: string) {
  const task = await prisma.task.findFirst({
    where: { id: taskId, userId },
    include: { targets: { select: { id: true } } },
  });
  if (!task) throw new TaskServiceError(`Task not found: ${taskId}`);
  if (['COMPLETED', 'CANCELLED', 'FAILED'].includes(task.status)) {
    throw new TaskServiceError('Task is already in a terminal state');
  }

  const status = nextTaskStatus(task.status as TaskStatus, { type: 'user_cancelled' });
  const updated = await prisma.task.updateMany({
    where: { id: taskId, status: task.status },
    data: { status, completedAt: new Date() },
  });
  if (updated.count === 0) throw new TaskServiceError('Task state changed; refresh and try again');
  await dispatcher.cancelTaskOutreach(task.targets.map((target) => target.id));
  emit({ type: 'task.cancelled', taskId });
  return prisma.task.findUniqueOrThrow({ where: { id: taskId } });
}
