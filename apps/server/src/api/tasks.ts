import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db/client.js';
import { requireUser } from './_helpers.js';
import { cancelTaskForUser, createTaskForUser, TaskServiceError } from '../tasks/service.js';
import { twilioConfigured } from '../integrations/twilio.js';
import { dispatcher } from '../orchestration/OutreachDispatcher.js';

export const taskRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/tasks', async (req) => {
    const user = await requireUser();
    const { status, kind } = req.query as { status?: string; kind?: string };
    return prisma.task.findMany({
      where: { userId: user.id, ...(status ? { status } : {}), ...(kind ? { kind } : {}) },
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
          include: {
            target: true,
            attempts: { orderBy: { startedAt: 'asc' } },
            messages: { orderBy: { createdAt: 'asc' } },
            responses: { orderBy: { capturedAt: 'asc' } },
            conversations: {
              orderBy: { startedAt: 'asc' },
              include: { turns: { orderBy: { at: 'asc' } } },
            },
          },
        },
      },
    });
    if (!task) return reply.status(404).send({ error: 'not_found' });
    return task;
  });

  app.post('/api/tasks', async (req, reply) => {
    if (!twilioConfigured) {
      return reply.status(503).send({ error: 'Phone tasks need Twilio keys and a number. Live avatars and replay work without them.' });
    }
    const user = await requireUser();
    try {
      return reply.status(201).send(await createTaskForUser(user.id, req.body));
    } catch (error) {
      if (error instanceof TaskServiceError || error instanceof z.ZodError) {
        throw app.httpErrors.badRequest(error.message);
      }
      throw error;
    }
  });

  app.delete('/api/tasks/:id', async (req, reply) => {
    const user = await requireUser();
    const { id } = req.params as { id: string };
    try {
      await cancelTaskForUser(user.id, id);
      return reply.status(204).send();
    } catch (error) {
      if (error instanceof TaskServiceError) {
        const status = error.message.startsWith('Task not found') ? 404 : 409;
        return reply.status(status).send({ error: error.message });
      }
      throw error;
    }
  });

  app.post('/api/tasks/:id/targets/:taskTargetId/retry', async (req, reply) => {
    const user = await requireUser();
    const { id, taskTargetId } = req.params as { id: string; taskTargetId: string };
    const taskTarget = await prisma.taskTarget.findFirst({
      where: { id: taskTargetId, taskId: id, task: { userId: user.id } },
      include: { task: true },
    });
    if (!taskTarget) return reply.status(404).send({ error: 'not_found' });
    if (!['RUNNING', 'AWAITING_RESPONSES'].includes(taskTarget.task.status)) {
      return reply.status(409).send({ error: 'task_terminal' });
    }
    if (taskTarget.status !== 'CONTACTING') {
      return reply.status(409).send({ error: 'target_not_retryable' });
    }
    const started = await dispatcher.retryNow(taskTargetId);
    if (!started) return reply.status(409).send({ error: 'attempt_in_progress' });
    return reply.status(202).send({ accepted: true });
  });
};
