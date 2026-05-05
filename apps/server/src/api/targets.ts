import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db/client.js';
import { requireUser } from './_helpers.js';

const targetCreateSchema = z.object({
  kind: z.enum(['person', 'business']),
  name: z.string().min(1),
  phoneE164: z.string().regex(/^\+[1-9]\d{6,14}$/),
  email: z.string().email().optional().or(z.literal('')),
  ivrHints: z.string().optional(),
  hours: z.string().optional(),
  notes: z.string().optional(),
});

const targetUpdateSchema = targetCreateSchema.partial();

export const targetRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/targets', async (req) => {
    const user = await requireUser();
    const kind = (req.query as { kind?: string }).kind;
    return prisma.target.findMany({
      where: { userId: user.id, ...(kind ? { kind } : {}) },
      orderBy: { name: 'asc' },
    });
  });

  app.post('/api/targets', async (req, reply) => {
    const user = await requireUser();
    const body = targetCreateSchema.parse(req.body);
    try {
      const created = await prisma.target.create({
        data: { ...body, userId: user.id, email: body.email || null },
      });
      return reply.status(201).send(created);
    } catch (err: unknown) {
      if (err && typeof err === 'object' && 'code' in err && err.code === 'P2002') {
        return reply.status(409).send({ error: 'phone_already_exists' });
      }
      throw err;
    }
  });

  app.put('/api/targets/:id', async (req, reply) => {
    const user = await requireUser();
    const { id } = req.params as { id: string };
    const body = targetUpdateSchema.parse(req.body);
    const target = await prisma.target.findFirst({ where: { id, userId: user.id } });
    if (!target) return reply.status(404).send({ error: 'not_found' });
    return prisma.target.update({
      where: { id },
      data: { ...body, email: body.email === '' ? null : body.email },
    });
  });

  app.delete('/api/targets/:id', async (req, reply) => {
    const user = await requireUser();
    const { id } = req.params as { id: string };
    const target = await prisma.target.findFirst({ where: { id, userId: user.id } });
    if (!target) return reply.status(404).send({ error: 'not_found' });
    await prisma.target.delete({ where: { id } });
    return reply.status(204).send();
  });
};
