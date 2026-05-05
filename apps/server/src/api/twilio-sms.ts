import type { FastifyPluginAsync } from 'fastify';
import { prisma } from '../db/client.js';
import { requireUser } from './_helpers.js';
import { emit } from '../orchestration/EventBus.js';

export const twilioSmsRoutes: FastifyPluginAsync = async (app) => {
  /** Inbound SMS from a contact replying to our outreach. */
  app.post('/twilio/sms/inbound', async (req, reply) => {
    const body = req.body as { From?: string; Body?: string; MessageSid?: string };
    const fromE164 = body.From ?? '';
    const messageBody = body.Body ?? '';
    const sid = body.MessageSid;
    const user = await requireUser();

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
    emit({ type: 'message.received', messageId: created.id });

    // TODO v1.5: parse the message body via GPT-4 into a Response payload using
    // the playbook's responseSchema. For now we just persist the raw message.
    return reply.type('text/xml').send(`<Response/>`);
  });

  /** Twilio status callbacks for outbound SMS. */
  app.post('/twilio/sms/status', async (req, reply) => {
    const body = req.body as { MessageSid?: string; MessageStatus?: string };
    if (body.MessageSid && body.MessageStatus) {
      await prisma.message.updateMany({
        where: { twilioMsgSid: body.MessageSid },
        data: { status: body.MessageStatus },
      });
    }
    return reply.status(200).send();
  });
};
