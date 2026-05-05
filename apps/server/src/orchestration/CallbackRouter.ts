import { prisma } from '../db/client.js';

/**
 * When an inbound call arrives at the Twilio number, decide which task
 * (if any) it relates to and inject the right context into the new
 * outreach session.
 */

export interface CallbackRouteResult {
  /** TwiML body to return to Twilio */
  twiml: string;
  /** New CallAttempt id (if a session was created) */
  attemptId?: string;
}

export async function routeInboundCall(
  fromE164: string,
  userId: string,
): Promise<CallbackRouteResult> {
  // 1. Find the matching target by phone
  const target = await prisma.target.findFirst({
    where: { userId, phoneE164: fromE164 },
  });
  if (!target) {
    return { twiml: rejectTwiml("Hi! This number doesn't accept inbound calls. Goodbye.") };
  }

  // 2. Find an open task involving this target
  const taskTarget = await prisma.taskTarget.findFirst({
    where: {
      target: { id: target.id },
      task: { status: { in: ['RUNNING', 'AWAITING_RESPONSES'] } },
      status: { in: ['CONTACTING', 'PENDING'] },
    },
    orderBy: { lastActionAt: 'desc' },
    include: { task: true },
  });

  if (!taskTarget) {
    return {
      twiml: rejectTwiml(
        `Hi ${target.name}, ${target.kind === 'person' ? 'thanks for calling back' : 'thanks for calling'}. We don't have an active conversation with you right now. Goodbye.`,
      ),
    };
  }

  // 3. Create an inbound CallAttempt and bridge to MediaStream
  const attempt = await prisma.callAttempt.create({
    data: {
      taskTargetId: taskTarget.id,
      direction: 'inbound',
      outcome: 'IN_PROGRESS',
    },
  });

  // Reuse the bridge TwiML from twilio integration
  const { bridgeToMediaStream } = await import('../integrations/twilio.js');
  return { twiml: bridgeToMediaStream(attempt.id), attemptId: attempt.id };
}

function rejectTwiml(message: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>${escapeXml(message)}</Say>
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
