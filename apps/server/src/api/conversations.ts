import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db/client.js';
import { requireUser } from './_helpers.js';

const turnSchema = z
  .object({
    role: z.enum(['user', 'agent', 'system']),
    text: z.string().optional(),
    toolCall: z.record(z.unknown()).optional(),
  })
  .refine((value) => value.text || value.toolCall, 'turn requires text or toolCall');

export const conversationRoutes: FastifyPluginAsync = async (app) => {
  app.post('/api/conversations', async (_request, reply) => {
    const user = await requireUser();
    const conversation = await prisma.conversation.create({
      data: { userId: user.id, channel: 'web_realtime' },
    });
    return reply.status(201).send(conversation);
  });

  app.post('/api/conversations/:id/turns', async (request, reply) => {
    const user = await requireUser();
    const { id } = request.params as { id: string };
    const body = turnSchema.parse(request.body);
    const conversation = await prisma.conversation.findFirst({
      where: { id, userId: user.id, channel: 'web_realtime' },
      select: { id: true },
    });
    if (!conversation) return reply.status(404).send({ error: 'not_found' });
    return reply.status(201).send(
      await prisma.turn.create({
        data: {
          conversationId: id,
          role: body.role,
          text: body.text,
          toolCall: body.toolCall ? JSON.stringify(body.toolCall) : null,
        },
      }),
    );
  });

  app.post('/api/conversations/:id/end', async (request, reply) => {
    const user = await requireUser();
    const { id } = request.params as { id: string };
    const ended = await prisma.conversation.updateMany({
      where: { id, userId: user.id, channel: 'web_realtime', endedAt: null },
      data: { endedAt: new Date() },
    });
    if (ended.count === 0) return reply.status(404).send({ error: 'not_found' });
    return reply.status(204).send();
  });
};
