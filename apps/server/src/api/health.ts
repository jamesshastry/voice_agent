import type { FastifyPluginAsync } from 'fastify';
import { prisma } from '../db/client.js';

export const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get('/healthz', async (_request, reply) => {
    let dbOk = false;
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbOk = true;
    } catch {
      // dbOk stays false
    }
    return reply.status(dbOk ? 200 : 503).send({
      ok: dbOk,
      db: dbOk,
      timestamp: new Date().toISOString(),
    });
  });
};
