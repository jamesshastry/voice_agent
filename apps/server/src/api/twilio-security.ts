import type { FastifyReply, FastifyRequest } from 'fastify';
import twilio from 'twilio';
import { config } from '../config.js';
import { buildTwilioRequestUrl } from './twilio-url.js';

export async function validateTwilioWebhook(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  if (!config.TWILIO_AUTH_TOKEN?.trim()) {
    await reply.status(503).send({ error: 'Twilio is not configured on this deployment.' });
    return;
  }
  if (!config.TWILIO_VALIDATE_SIGNATURES) return;

  const header = request.headers['x-twilio-signature'];
  const signature = Array.isArray(header) ? header[0] : header;
  const isWebSocket = request.headers.upgrade?.toLowerCase() === 'websocket';
  const url = buildTwilioRequestUrl(
    config.PUBLIC_BASE_URL,
    request.raw.url ?? request.url,
    isWebSocket,
  );
  const params = toStringParams(request.body);
  const valid =
    typeof signature === 'string' &&
    twilio.validateRequest(config.TWILIO_AUTH_TOKEN, signature, url, params);

  if (!valid) {
    request.log.warn({ url }, 'Rejected request with an invalid Twilio signature');
    await reply.status(403).send({ error: 'invalid_twilio_signature' });
  }
}

function toStringParams(body: unknown): Record<string, string> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return {};
  return Object.fromEntries(
    Object.entries(body).flatMap(([key, value]) =>
      typeof value === 'string' ? [[key, value] as const] : [],
    ),
  );
}
