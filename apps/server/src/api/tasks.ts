import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db/client.js';
import { requireUser } from './_helpers.js';
import { getPlaybook, listPlaybookKinds } from '../playbooks/index.js';
import { emit } from '../orchestration/EventBus.js';

const taskCreateSchema = z.object({
  kind: z.string().refine((k) => listPlaybookKinds().includes(k), 'unknown task kind'),
  title: z.string().min(1),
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

export const taskRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/tasks', async (req) => {
    const user = await requireUser();
    const status = (req.query as { status?: string }).status;
    return prisma.task.findMany({
      where: { userId: user.id, ...(status ? { status } : {}) },
      include: { targets: { include: { target: true } } },
      orderBy: { createdAt: 'desc' },
    });
  });

  app.get('/api/tasks/:id', async (req, reply) => {
    const user = await requireUser();
    const { id } = req.params as { id: string };
    const task = await prisma.task.findFirst({
      where: { id, userId: user.id },
      include: {
        targets: {
          include: { target: true, attempts: true, messages: true, responses: true },
        },
      },
    });
    if (!task) return reply.status(404).send({ error: 'not_found' });
    return task;
  });

  app.post('/api/tasks', async (req, reply) => {
    const user = await requireUser();
    const body = taskCreateSchema.parse(req.body);

    const playbook = getPlaybook(body.kind);
    const taskParams = playbook.taskParamsSchema.parse(body.params);
    try {
      playbook.validateTargetCount?.(taskParams, body.targets.length);
    } catch (err) {
      throw app.httpErrors.badRequest(err instanceof Error ? err.message : String(err));
    }

    // Validate targets exist + per-target params
    const validatedTargets = await Promise.all(
      body.targets.map(async (t) => {
        const target = await prisma.target.findFirst({
          where: { id: t.targetId, userId: user.id },
        });
        if (!target) throw new Error(`Target not found: ${t.targetId}`);
        if (target.kind !== playbook.targetKind) {
          throw app.httpErrors.badRequest(
            `${body.kind} tasks require ${playbook.targetKind} targets`,
          );
        }
        const params = playbook.targetParamsSchema.parse(t.playbookParams);
        return { targetId: target.id, playbookParams: params };
      }),
    );

    const task = await prisma.task.create({
      data: {
        userId: user.id,
        kind: body.kind,
        title: body.title,
        context: body.context,
        params: JSON.stringify(taskParams),
        timeoutAt: new Date(Date.now() + playbook.defaultTimeoutMs),
        targets: {
          create: validatedTargets.map((t) => ({
            targetId: t.targetId,
            playbookParams: JSON.stringify(t.playbookParams),
          })),
        },
      },
    });

    emit({ type: 'task.created', taskId: task.id });
    return reply.status(201).send(task);
  });

  app.delete('/api/tasks/:id', async (req, reply) => {
    const user = await requireUser();
    const { id } = req.params as { id: string };
    const task = await prisma.task.findFirst({ where: { id, userId: user.id } });
    if (!task) return reply.status(404).send({ error: 'not_found' });
    if (task.status === 'COMPLETED' || task.status === 'CANCELLED' || task.status === 'FAILED') {
      return reply.status(409).send({ error: 'task_terminal' });
    }
    await prisma.task.update({
      where: { id },
      data: { status: 'CANCELLED', completedAt: new Date() },
    });
    emit({ type: 'task.cancelled', taskId: id });
    return reply.status(204).send();
  });
};
