import { z } from 'zod';
import type { ToolDef } from './types.js';
import { prisma } from '../db/client.js';

const schema = z.object({
  taskId: z.string(),
});

type Result = {
  taskId: string;
  status: string;
  title: string;
  kind: string;
  targets: Array<{ name: string; status: string; attemptCount: number }>;
};

export const getTaskStatus: ToolDef<typeof schema, Result> = {
  name: 'get_task_status',
  description: 'Get the current status of a task and its per-target progress.',
  schema,
  async execute({ taskId }, ctx) {
    const task = await prisma.task.findFirst({
      where: { id: taskId, userId: ctx.userId },
      include: { targets: { include: { target: true } } },
    });
    if (!task) throw new Error(`Task not found: ${taskId}`);
    return {
      taskId: task.id,
      status: task.status,
      title: task.title,
      kind: task.kind,
      targets: task.targets.map((tt) => ({
        name: tt.target.name,
        status: tt.status,
        attemptCount: tt.attemptCount,
      })),
    };
  },
};
