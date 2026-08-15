import { z } from 'zod';
import type { ToolDef } from './types.js';
import { prisma } from '../db/client.js';

const schema = z.object({
  taskId: z.string().optional(),
  query: z.string().optional(),
});

type Result = {
  taskId: string;
  status: string;
  title: string;
  kind: string;
  resultSummary: string | null;
  completedAt: Date | null;
  targets: Array<{ name: string; status: string; attemptCount: number }>;
};

export const getTaskStatus: ToolDef<typeof schema, Result> = {
  name: 'get_task_status',
  description: 'Get the current status of a task and its per-target progress.',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      taskId: { type: 'string', description: 'Exact task ID, when known' },
      query: { type: 'string', description: 'Words from the task title, when the ID is not known' },
    },
  },
  schema,
  async execute({ taskId, query }, ctx) {
    const task = await prisma.task.findFirst({
      where: {
        userId: ctx.userId,
        ...(taskId ? { id: taskId } : {}),
        ...(!taskId && query ? { title: { contains: query, mode: 'insensitive' } } : {}),
      },
      include: { targets: { include: { target: true } } },
      orderBy: { createdAt: 'desc' },
    });
    if (!task) throw new Error(`Task not found${taskId ? `: ${taskId}` : ''}`);
    return {
      taskId: task.id,
      status: task.status,
      title: task.title,
      kind: task.kind,
      resultSummary: task.resultSummary,
      completedAt: task.completedAt,
      targets: task.targets.map((tt) => ({
        name: tt.target.name,
        status: tt.status,
        attemptCount: tt.attemptCount,
      })),
    };
  },
};
