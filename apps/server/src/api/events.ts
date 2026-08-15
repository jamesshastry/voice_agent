import type { FastifyPluginAsync } from 'fastify';
import { subscribe } from '../orchestration/EventBus.js';
import type { AppEvent } from '../orchestration/EventBus.js';

/**
 * Server-Sent Events stream of all app events.
 * Frontend dashboard subscribes for live updates without polling.
 */
export const eventRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/events', async (req, reply) => {
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    reply.raw.write(`: connected ${new Date().toISOString()}\n\n`);

    const unsubscribers = (
      [
        'task.created',
        'task.completed',
        'task.failed',
        'task.cancelled',
        'taskTarget.dispatched',
        'taskTarget.responded',
        'taskTarget.unreachable',
        'taskTarget.optedOut',
        'callAttempt.started',
        'callAttempt.ended',
        'message.sent',
        'message.updated',
        'message.received',
      ] satisfies AppEvent['type'][]
    ).map((type) =>
      subscribe(type, (e) => {
        try {
          reply.raw.write(`event: ${type}\ndata: ${JSON.stringify(e)}\n\n`);
        } catch {
          // client probably disconnected
        }
      }),
    );

    // Heartbeat every 20s to keep proxies happy
    const heartbeat = setInterval(() => {
      try {
        reply.raw.write(`: ping ${Date.now()}\n\n`);
      } catch {
        clearInterval(heartbeat);
      }
    }, 20_000);

    req.raw.on('close', () => {
      clearInterval(heartbeat);
      for (const u of unsubscribers) u();
    });
  });
};
