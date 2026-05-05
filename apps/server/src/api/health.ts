import type { FastifyPluginAsync } from 'fastify';
import { prisma } from '../db/client.js';

export const healthRoutes: FastifyPluginAsync = async (app) => {
  app.get('/healthz', async () => {
    let dbOk = false;
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbOk = true;
    } catch {
      // dbOk stays false
    }
    return { ok: true, db: dbOk, timestamp: new Date().toISOString() };
  });
};
