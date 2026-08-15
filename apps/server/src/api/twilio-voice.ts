import type { FastifyPluginAsync } from 'fastify';
import { bridgeOrchestratorToMediaStream, bridgeToMediaStream } from '../integrations/twilio.js';
import {
  routeInboundCall,
  routeInboundIdentification,
  routeInboundSelection,
} from '../orchestration/CallbackRouter.js';
import { dispatcher } from '../orchestration/OutreachDispatcher.js';
import { prisma } from '../db/client.js';
import { requireUser } from './_helpers.js';
import { nextAttemptOutcome } from '../state/attempt.js';
import type { CallOutcome } from '../state/attempt.js';
import { getPlaybook } from '../playbooks/index.js';
import { validateTwilioWebhook } from './twilio-security.js';
import { emit } from '../orchestration/EventBus.js';

export const twilioVoiceRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preValidation', validateTwilioWebhook);
  /** Twilio hits this when an outbound call is picked up. */
  app.post('/twilio/voice/answered', async (req, reply) => {
    const { attemptId } = req.query as { attemptId?: string };
    const body = req.body as { AnsweredBy?: string };
    if (!attemptId) {
      return reply.status(400).type('text/xml').send(`<Response><Hangup/></Response>`);
    }
    if (body.AnsweredBy === 'machine_start') {
      return reply.type('text/xml').send(await voicemailTwiml(attemptId));
    }
    return reply.type('text/xml').send(bridgeToMediaStream(attemptId));
  });

  /** Inbound calls (callbacks from people the agent previously called). */
  app.post('/twilio/voice/inbound', async (req, reply) => {
    const body = req.body as { From?: string; CallSid?: string };
    const fromE164 = body.From ?? '';
    const user = await requireUser();
    if (fromE164 === user.phoneE164) {
      const conversation = await prisma.conversation.create({
        data: { userId: user.id, channel: 'voice_inbound' },
      });
      return reply
        .type('text/xml')
        .send(bridgeOrchestratorToMediaStream(conversation.id));
    }
    const result = await routeInboundCall(fromE164, user.id, body.CallSid);
    return reply.type('text/xml').send(result.twiml);
  });

  app.post('/twilio/voice/inbound/resolve', async (req, reply) => {
    const { targetId } = req.query as { targetId?: string };
    const body = req.body as { Digits?: string; SpeechResult?: string; CallSid?: string };
    if (!targetId) {
      return reply.status(400).type('text/xml').send(`<Response><Hangup/></Response>`);
    }
    const user = await requireUser();
    const selection = body.Digits || body.SpeechResult || '';
    const result = await routeInboundSelection(targetId, user.id, selection, body.CallSid);
    return reply.type('text/xml').send(result.twiml);
  });

  app.post('/twilio/voice/inbound/identify', async (req, reply) => {
    const body = req.body as { SpeechResult?: string; CallSid?: string };
    const user = await requireUser();
    const result = await routeInboundIdentification(
      user.id,
      body.SpeechResult ?? '',
      body.CallSid,
    );
    return reply.type('text/xml').send(result.twiml);
  });

  app.post('/twilio/voice/notify', async (req, reply) => {
    const { taskId } = req.query as { taskId?: string };
    if (!taskId) return reply.status(400).type('text/xml').send(`<Response><Hangup/></Response>`);
    const task = await prisma.task.findUnique({ where: { id: taskId } });
    const message = task?.resultSummary
      ? `${task.title}. ${task.resultSummary}`
      : 'Your task is complete. Please check the dashboard for details.';
    return reply.type('text/xml').send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>${escapeXml(message)}</Say>
  <Hangup/>
</Response>`);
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
      const updated = await prisma.callAttempt.updateMany({
        where: { id: attemptId, outcome: 'IN_PROGRESS' },
        data: { outcome: nextOutcome, endedAt: new Date() },
      });
      // Route to dispatcher for retry/voicemail/give-up logic
      if (updated.count > 0) {
        emit({ type: 'callAttempt.ended', callAttemptId: attemptId, outcome: nextOutcome });
        await dispatcher.handleAttemptEnded(attempt.taskTargetId, nextOutcome);
      }
    }
    return reply.status(200).send();
  });
};

async function voicemailTwiml(attemptId: string): Promise<string> {
  const attempt = await prisma.callAttempt.findUnique({
    where: { id: attemptId },
    include: {
      taskTarget: {
        include: { task: { include: { user: true } }, target: true },
      },
    },
  });
  if (!attempt) return `<Response><Hangup/></Response>`;

  const playbook = getPlaybook(attempt.taskTarget.task.kind);
  const script = playbook.buildVoicemailScript?.({
    user: attempt.taskTarget.task.user,
    task: attempt.taskTarget.task,
  });

  if (attempt.outcome === 'IN_PROGRESS') {
    const nextOutcome = nextAttemptOutcome(attempt.outcome as CallOutcome, {
      type: 'amd_machine_detected',
    });
    const updated = await prisma.callAttempt.updateMany({
      where: { id: attemptId, outcome: 'IN_PROGRESS' },
      data: { outcome: nextOutcome, endedAt: new Date() },
    });
    if (updated.count > 0) {
      emit({ type: 'callAttempt.ended', callAttemptId: attemptId, outcome: nextOutcome });
      await dispatcher.handleAttemptEnded(attempt.taskTargetId, nextOutcome);
    }
  }

  if (!script) return `<Response><Hangup/></Response>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>${escapeXml(script)}</Say>
  <Hangup/>
</Response>`;
}

function escapeXml(s: string): string {
  return s.replace(/[<>&'"]/g, (c) => {
    switch (c) {
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '&':
        return '&amp;';
      case "'":
        return '&apos;';
      case '"':
        return '&quot;';
    }
    return c;
  });
}
