import type { FastifyPluginAsync } from 'fastify';
import { prisma } from '../db/client.js';
import { getCredentials, upsertCredentials } from '../credentials/repo.js';
import { z } from 'zod';

export const userRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/me', async () => {
    const user = await prisma.user.findFirst();
    if (!user) return { user: null };
    const credentials = await getCredentials(user.id);
    return { user, credentials };
  });

  const credSchema = z.object({
    dob: z.string().optional(),
    insuranceProvider: z.string().optional(),
    insuranceMemberId: z.string().optional(),
    defaultReasonForVisit: z.string().optional(),
    extra: z.record(z.string()).optional(),
  });

  app.put('/api/me/credentials', async (req, reply) => {
    const user = await prisma.user.findFirst();
    if (!user) return reply.status(404).send({ error: 'no_user' });
    const body = credSchema.parse(req.body);
    await upsertCredentials(user.id, body);
    return { ok: true };
  });
};
