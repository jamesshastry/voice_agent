import type { FastifyPluginAsync } from 'fastify';
import { bridgeMediaStream, bridgeOrchestratorMediaStream } from '../realtime/MediaBridge.js';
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

  app.get(
    '/twilio/orchestrator-stream/:conversationId',
    { websocket: true },
    async (socket, req) => {
      const { conversationId } = req.params as { conversationId: string };
      await bridgeOrchestratorMediaStream(socket, conversationId);
    },
  );
};
