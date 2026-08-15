import type { FastifyPluginAsync } from 'fastify';
import { bridgeMediaStream } from '../realtime/MediaBridge.js';
import { validateTwilioWebhook } from './twilio-security.js';

/**
 * WebSocket endpoint that Twilio Media Streams connect to.
 * URL format: wss://<host>/twilio/media-stream/:attemptId
 *
 * Requires @fastify/websocket to be registered before this plugin.
 */
export const mediaStreamRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preValidation', validateTwilioWebhook);
  app.get(
    '/twilio/media-stream/:attemptId',
    { websocket: true },
    async (socket, req) => {
      const { attemptId } = req.params as { attemptId: string };
      await bridgeMediaStream(socket, attemptId);
    },
  );
};
