import type { FastifyPluginAsync } from 'fastify';
import OpenAI from 'openai';
import { prisma } from '../db/client.js';
import { requireUser } from './_helpers.js';
import { emit } from '../orchestration/EventBus.js';
import { getPlaybook } from '../playbooks/index.js';
import { config } from '../config.js';
import { validateTwilioWebhook } from './twilio-security.js';
import { nextTaskTargetStatus } from '../state/taskTarget.js';
import type { TaskTargetStatus } from '../state/taskTarget.js';
import { appendSmsTurn } from '../conversations/repo.js';

const openai = new OpenAI({ apiKey: config.OPENAI_API_KEY });

export const twilioSmsRoutes: FastifyPluginAsync = async (app) => {
  app.addHook('preValidation', validateTwilioWebhook);
  /** Inbound SMS from a contact replying to our outreach. */
  app.post('/twilio/sms/inbound', async (req, reply) => {
    const body = req.body as { From?: string; Body?: string; MessageSid?: string };
    const fromE164 = body.From ?? '';
    const messageBody = body.Body ?? '';
    const sid = body.MessageSid;
    const user = await requireUser();

    if (sid) {
      const existing = await prisma.message.findUnique({ where: { twilioMsgSid: sid } });
      if (existing) return reply.type('text/xml').send(`<Response/>`);
    }

    const target = await prisma.target.findFirst({
      where: { userId: user.id, phoneE164: fromE164 },
    });
    if (!target) return reply.type('text/xml').send(`<Response/>`);

    const tt = await prisma.taskTarget.findFirst({
      where: {
        target: { id: target.id },
        task: { status: { in: ['RUNNING', 'AWAITING_RESPONSES'] } },
      },
      orderBy: { lastActionAt: 'desc' },
      include: { task: true },
    });
    if (!tt) return reply.type('text/xml').send(`<Response/>`);

    const created = await prisma.message.create({
      data: {
        taskTargetId: tt.id,
        direction: 'inbound',
        body: messageBody,
        twilioMsgSid: sid ?? null,
        status: 'received',
      },
    });
    try {
      await appendSmsTurn(tt.task.userId, tt.id, 'user', messageBody);
    } catch (error) {
      console.error(`[SMS] failed to mirror inbound message ${created.id} into conversation:`, error);
    }
    emit({ type: 'message.received', messageId: created.id });

    if (isOptOut(messageBody)) {
      if (tt.status !== 'CONTACTING') {
        return reply.type('text/xml').send(`<Response/>`);
      }
      const status = nextTaskTargetStatus(tt.status as TaskTargetStatus, { type: 'opted_out' });
      await prisma.taskTarget.update({
        where: { id: tt.id },
        data: { status, lastActionAt: new Date() },
      });
      emit({ type: 'taskTarget.optedOut', taskTargetId: tt.id });
      return reply.type('text/xml').send(`<Response/>`);
    }
    if (tt.status === 'OPTED_OUT' || tt.status === 'UNREACHABLE') {
      return reply.type('text/xml').send(`<Response/>`);
    }

    try {
      const payload = await parseSmsResponse(tt.task.kind, tt.task.context, messageBody);
      await prisma.response.create({
        data: {
          taskTargetId: tt.id,
          payload: JSON.stringify(payload),
          source: 'sms',
        },
      });
      const currentStatus = tt.status as TaskTargetStatus;
      const status = currentStatus === 'RESPONDED'
        ? currentStatus
        : nextTaskTargetStatus(currentStatus, { type: 'sms_reply_parsed' });
      await prisma.taskTarget.update({
        where: { id: tt.id },
        data: { status, lastActionAt: new Date() },
      });
      emit({ type: 'taskTarget.responded', taskTargetId: tt.id });
    } catch (err) {
      console.error(`[SMS] failed to parse inbound reply ${created.id}:`, err);
    }

    return reply.type('text/xml').send(`<Response/>`);
  });

  /** Twilio status callbacks for outbound SMS. */
  app.post('/twilio/sms/status', async (req, reply) => {
    const body = req.body as { MessageSid?: string; MessageStatus?: string };
    if (body.MessageSid && body.MessageStatus) {
      const message = await prisma.message.findUnique({
        where: { twilioMsgSid: body.MessageSid },
        select: { id: true },
      });
      await prisma.message.updateMany({
        where: { twilioMsgSid: body.MessageSid },
        data: { status: body.MessageStatus },
      });
      if (message) emit({ type: 'message.updated', messageId: message.id });
    }
    return reply.status(200).send();
  });
};

async function parseSmsResponse(
  taskKind: string,
  taskContext: string,
  messageBody: string,
): Promise<Record<string, unknown>> {
  const playbook = getPlaybook(taskKind);
  const completion = await openai.chat.completions.create({
    model: config.OPENAI_TEXT_MODEL,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content:
          'Extract a structured JSON response for a personal assistant task. Return only a JSON object that matches the task type. Do not include markdown.',
      },
      {
        role: 'user',
        content: [
          `Task kind: ${taskKind}`,
          `Task context: ${taskContext}`,
          `Inbound SMS reply: ${messageBody}`,
          expectedSmsShape(taskKind),
        ].join('\n'),
      },
    ],
  });
  const content = completion.choices[0]?.message?.content ?? '{}';
  const parsed = JSON.parse(content) as unknown;
  const payload = playbook.responseSchema.parse(parsed) as Record<string, unknown>;
  return payload;
}

function expectedSmsShape(taskKind: string): string {
  if (taskKind === 'group_coordination') {
    return 'Expected JSON shape: {"availableDates": string[], "blocked": string[], "notes": string, "confidence": "high"|"medium"|"low"}';
  }
  if (taskKind === 'automotive_service') {
    return 'Expected JSON shape: {"outcome":"quote_provided"|"appointment_booked"|"needs_approval"|"unavailable"|"could_not_quote", "estimate"?: {"type":"firm"|"range"|"preliminary"|"inspection_required", "lowUsd"?:number, "highUsd"?:number, "diagnosticFeeUsd"?:number, "partsUsd"?:number, "laborUsd"?:number, "taxesAndFeesUsd"?:number, "taxesIncluded"?:boolean, "warranty"?:string, "validUntil"?:string}, "appointment"?: {"scheduledAt":string, "confirmationNumber"?:string, "dropOffInstructions"?:string, "transportation"?:string}, "earliestAvailability"?:string, "approvalRequired":boolean, "approvalReason"?:string, "notes"?:string}';
  }
  return 'Expected JSON shape: {"booked": boolean, "slot"?: string, "providerName"?: string, "confirmationNumber"?: string, "failureReason"?: string, "recommendedFollowUp"?: string, "notes"?: string}';
}

function isOptOut(body: string): boolean {
  return /^(stop|unsubscribe|no thanks|wrong number|do not text|don't text)\b/i.test(body.trim());
}
