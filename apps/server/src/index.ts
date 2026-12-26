import Fastify from 'fastify';
import cors from '@fastify/cors';
import sensible from '@fastify/sensible';
import websocket from '@fastify/websocket';

import { config } from './config.js';
import { prisma } from './db/client.js';

import { healthRoutes } from './api/health.js';
import { userRoutes } from './api/users.js';
import { targetRoutes } from './api/targets.js';
import { taskRoutes } from './api/tasks.js';
import { sessionRoutes } from './api/sessions.js';
import { eventRoutes } from './api/events.js';
import { twilioVoiceRoutes } from './api/twilio-voice.js';
import { twilioSmsRoutes } from './api/twilio-sms.js';
import { mediaStreamRoutes } from './api/media-stream.js';
import { experimentRoutes } from './api/experiments.js';
import { liveRoutes } from './api/live.js';
import { conversationRoutes } from './api/conversations.js';

import { startTaskWorker, stopTaskWorker } from './orchestration/TaskWorker.js';
import { startNotifier } from './orchestration/Notifier.js';
import { scheduleQueue } from './orchestration/ScheduleQueue.js';
import { twilioConfigured } from './integrations/twilio.js';

async function bootstrap(): Promise<void> {
  const app = Fastify({
    logger: {
      transport:
        process.env.NODE_ENV === 'production'
          ? undefined
          : { target: 'pino-pretty', options: { colorize: true } },
    },
    trustProxy: true,
    bodyLimit: 4 * 1024 * 1024,
  });

  // Twilio webhooks send application/x-www-form-urlencoded
  app.addContentTypeParser(
    'application/x-www-form-urlencoded',
    { parseAs: 'string' },
    (_req, body, done) => {
      try {
        const parsed = Object.fromEntries(new URLSearchParams(body as string));
        done(null, parsed);
      } catch (err) {
        done(err as Error);
      }
    },
  );

  await app.register(sensible);
  await app.register(cors, {
    origin: config.WEB_ORIGIN ?? true,
    credentials: true,
  });
  await app.register(websocket);

  // Routes
  await app.register(healthRoutes);
  await app.register(userRoutes);
  await app.register(targetRoutes);
  await app.register(taskRoutes);
  await app.register(sessionRoutes);
  await app.register(eventRoutes);
  await app.register(conversationRoutes);
  await app.register(twilioVoiceRoutes);
  await app.register(twilioSmsRoutes);
  await app.register(mediaStreamRoutes);
  await app.register(experimentRoutes);
  await app.register(liveRoutes);

  // Phone work is the only always-on part. Without Twilio, this is a plain
  // request-and-response API, so Vercel can run it and Fly isn't needed.
  if (twilioConfigured && !process.env.VERCEL) {
    startTaskWorker();
    startNotifier();
  }

  // Start listening
  await app.listen({ port: config.SERVER_PORT, host: config.SERVER_HOST });
  app.log.info(`🎙️  Voice agent server listening on ${config.SERVER_HOST}:${config.SERVER_PORT}`);
  app.log.info(`📡  Public base URL: ${config.PUBLIC_BASE_URL}`);

  const shutdown = async (signal: string): Promise<void> => {
    app.log.info(`Received ${signal}, shutting down...`);
    stopTaskWorker();
    scheduleQueue.clear();
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

bootstrap().catch((err) => {
  console.error('Failed to start:', err);
  process.exit(1);
});
