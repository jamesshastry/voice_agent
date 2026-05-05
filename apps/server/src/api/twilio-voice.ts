import type { FastifyPluginAsync } from 'fastify';
import { bridgeToMediaStream } from '../integrations/twilio.js';
import { routeInboundCall } from '../orchestration/CallbackRouter.js';
import { dispatcher } from '../orchestration/OutreachDispatcher.js';
import { prisma } from '../db/client.js';
import { requireUser } from './_helpers.js';
import { nextAttemptOutcome } from '../state/attempt.js';
import type { CallOutcome } from '../state/attempt.js';

export const twilioVoiceRoutes: FastifyPluginAsync = async (app) => {
  /** Twilio hits this when an outbound call is picked up. */
  app.post('/twilio/voice/answered', async (req, reply) => {
    const { attemptId } = req.query as { attemptId?: string };
    if (!attemptId) {
      return reply.status(400).type('text/xml').send(`<Response><Hangup/></Response>`);
    }
    return reply.type('text/xml').send(bridgeToMediaStream(attemptId));
  });

  /** Inbound calls (callbacks from people the agent previously called). */
  app.post('/twilio/voice/inbound', async (req, reply) => {
    const body = req.body as { From?: string };
    const fromE164 = body.From ?? '';
    const user = await requireUser();
    const result = await routeInboundCall(fromE164, user.id);
    return reply.type('text/xml').send(result.twiml);
  });

  /** Twilio status callbacks: ringing, answered, completed, no-answer, etc. */
  app.post('/twilio/voice/status', async (req, reply) => {
    const { attemptId } = req.query as { attemptId?: string };
    const body = req.body as {
      CallStatus?: string;
      AnsweredBy?: string;
    };
    if (!attemptId) return reply.status(400).send();

    const attempt = await prisma.callAttempt.findUnique({ where: { id: attemptId } });
    if (!attempt) return reply.status(404).send();
    if (attempt.outcome !== 'IN_PROGRESS') return reply.status(200).send();

    let nextOutcome: CallOutcome | null = null;
    if (body.AnsweredBy === 'machine_start') {
      nextOutcome = nextAttemptOutcome(attempt.outcome as CallOutcome, {
        type: 'amd_machine_detected',
      });
    } else if (
      body.CallStatus === 'no-answer' ||
      body.CallStatus === 'busy' ||
      body.CallStatus === 'failed' ||
      body.CallStatus === 'completed'
    ) {
      nextOutcome = nextAttemptOutcome(attempt.outcome as CallOutcome, {
        type: 'twilio_status',
        status: body.CallStatus,
      });
    }

    if (nextOutcome) {
      await prisma.callAttempt.update({
        where: { id: attemptId },
        data: { outcome: nextOutcome, endedAt: new Date() },
      });
      // Route to dispatcher for retry/voicemail/give-up logic
      await dispatcher.handleAttemptEnded(attempt.taskTargetId, nextOutcome);
    }
    return reply.status(200).send();
  });
};
