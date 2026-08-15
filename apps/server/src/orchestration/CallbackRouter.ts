import { prisma } from '../db/client.js';
import { emit } from './EventBus.js';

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
  callSid?: string,
): Promise<CallbackRouteResult> {
  // 1. Find the matching target by phone
  const target = await prisma.target.findFirst({
    where: { userId, phoneE164: fromE164 },
  });
  if (!target) {
    return { twiml: identifyTwiml() };
  }

  return routeKnownTarget(target.id, target.name, target.kind, userId, callSid);
}

export async function routeInboundIdentification(
  userId: string,
  spokenName: string,
  callSid?: string,
): Promise<CallbackRouteResult> {
  const normalized = spokenName.trim().toLowerCase();
  if (!normalized) return { twiml: rejectTwiml("Sorry, I didn't hear a name. Goodbye.") };
  const targets = await prisma.target.findMany({ where: { userId } });
  const matches = targets.filter((target) => {
    const name = target.name.toLowerCase();
    return normalized.includes(name) || name.includes(normalized);
  });
  if (matches.length !== 1) {
    return {
      twiml: rejectTwiml(
        "Sorry, I couldn't match that name to one active contact. Please ask the person who contacted you to call again from the number they used before.",
      ),
    };
  }
  const target = matches[0];
  if (!target) return { twiml: rejectTwiml("Sorry, I couldn't find that contact. Goodbye.") };
  return routeKnownTarget(target.id, target.name, target.kind, userId, callSid);
}

async function routeKnownTarget(
  targetId: string,
  targetName: string,
  targetKind: string,
  userId: string,
  callSid?: string,
): Promise<CallbackRouteResult> {

  // 2. Find an open task involving this target
  const taskTargets = await prisma.taskTarget.findMany({
    where: {
      target: { id: targetId, userId },
      task: { status: { in: ['RUNNING', 'AWAITING_RESPONSES'] } },
      status: { in: ['CONTACTING', 'PENDING'] },
    },
    orderBy: { lastActionAt: 'desc' },
    include: { task: true },
    take: 9,
  });

  if (taskTargets.length === 0) {
    return {
      twiml: rejectTwiml(
        `Hi ${targetName}, ${targetKind === 'person' ? 'thanks for calling back' : 'thanks for calling'}. We don't have an active conversation with you right now. Goodbye.`,
      ),
    };
  }

  if (taskTargets.length > 1) {
    return { twiml: disambiguateTwiml(targetId, taskTargets.map((tt) => tt.task.title)) };
  }

  const onlyMatch = taskTargets[0];
  if (!onlyMatch) {
    return { twiml: rejectTwiml("Sorry, I couldn't find an active conversation. Goodbye.") };
  }
  return createInboundAttempt(onlyMatch.id, callSid);
}

export async function routeInboundSelection(
  targetId: string,
  userId: string,
  selection: string,
  callSid?: string,
): Promise<CallbackRouteResult> {
  const taskTargets = await prisma.taskTarget.findMany({
    where: {
      target: { id: targetId, userId },
      task: { status: { in: ['RUNNING', 'AWAITING_RESPONSES'] } },
      status: { in: ['CONTACTING', 'PENDING'] },
    },
    orderBy: { lastActionAt: 'desc' },
    include: { task: true },
    take: 9,
  });
  if (taskTargets.length === 0) {
    return { twiml: rejectTwiml("Sorry, I couldn't find an active conversation. Goodbye.") };
  }

  const digit = Number.parseInt(selection.trim(), 10);
  if (Number.isInteger(digit) && digit >= 1 && digit <= taskTargets.length) {
    const selected = taskTargets[digit - 1];
    if (selected) return createInboundAttempt(selected.id, callSid);
  }

  const normalized = selection.toLowerCase();
  const byTitle = taskTargets.find((tt) => normalized.includes(tt.task.title.toLowerCase()));
  if (byTitle) return createInboundAttempt(byTitle.id, callSid);

  return {
    twiml: disambiguateTwiml(
      targetId,
      taskTargets.map((tt) => tt.task.title),
      "Sorry, I couldn't tell which task you meant.",
    ),
  };
}

async function createInboundAttempt(
  taskTargetId: string,
  callSid?: string,
): Promise<CallbackRouteResult> {
  if (callSid) {
    const existing = await prisma.callAttempt.findUnique({ where: { twilioCallSid: callSid } });
    if (existing) {
      const { bridgeToMediaStream } = await import('../integrations/twilio.js');
      return { twiml: bridgeToMediaStream(existing.id), attemptId: existing.id };
    }
  }
  const attempt = await prisma.callAttempt.create({
    data: {
      taskTargetId,
      direction: 'inbound',
      outcome: 'IN_PROGRESS',
      twilioCallSid: callSid || null,
    },
  });
  await prisma.taskTarget.update({
    where: { id: taskTargetId },
    data: { lastActionAt: new Date() },
  });
  emit({ type: 'callAttempt.started', callAttemptId: attempt.id, taskTargetId });

  // Reuse the bridge TwiML from twilio integration
  const { bridgeToMediaStream } = await import('../integrations/twilio.js');
  return { twiml: bridgeToMediaStream(attempt.id), attemptId: attempt.id };
}

function disambiguateTwiml(targetId: string, titles: string[], prefix?: string): string {
  const prompt = [
    prefix,
    'I found more than one active task.',
    ...titles.map((title, index) => `Press ${index + 1}, or say ${title}, for ${title}.`),
  ]
    .filter(Boolean)
    .join(' ');
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech dtmf" numDigits="1" method="POST" action="/twilio/voice/inbound/resolve?targetId=${encodeURIComponent(targetId)}">
    <Say>${escapeXml(prompt)}</Say>
  </Gather>
  <Say>Sorry, I didn't hear a selection. Goodbye.</Say>
  <Hangup/>
</Response>`;
}

function identifyTwiml(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather input="speech" method="POST" action="/twilio/voice/inbound/identify" speechTimeout="auto">
    <Say>Hi. I don't recognize this phone number. Please say your full name so I can look for an active conversation.</Say>
  </Gather>
  <Say>Sorry, I didn't hear a name. Goodbye.</Say>
  <Hangup/>
</Response>`;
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
