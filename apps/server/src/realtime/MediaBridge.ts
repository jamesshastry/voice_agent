import WebSocket from 'ws';
import { RealtimeSession } from './RealtimeSession.js';
import { prisma } from '../db/client.js';
import { getPlaybook } from '../playbooks/index.js';
import { buildOutreach } from '../agents/outreach.js';
import { getCredentials } from '../credentials/repo.js';
import type { PlaybookContext } from '../playbooks/types.js';
import { emit } from '../orchestration/EventBus.js';
import {
  decodeMulawToPcm16,
  encodePcm16ToMulaw,
  resamplePcm16Mono,
  synthesizeDtmfPcm16,
} from './audio.js';

/**
 * Bridges a Twilio Media Stream WebSocket to an OpenAI Realtime session.
 *
 * Twilio sends audio at g711_ulaw 8kHz; OpenAI Realtime expects pcm16 24kHz.
 * Lifecycle:
 *   1. Twilio opens the WebSocket on `/twilio/media-stream/:attemptId`
 *   2. Look up the CallAttempt → TaskTarget → Task → Playbook
 *   3. Build PlaybookContext, instantiate Outreach agent
 *   4. Open RealtimeSession with that agent
 *   5. Pump audio bidirectionally until either side closes
 */

export async function bridgeMediaStream(
  twilioWs: WebSocket,
  attemptId: string,
): Promise<void> {
  const attempt = await prisma.callAttempt.findUnique({
    where: { id: attemptId },
    include: {
      taskTarget: {
        include: { task: { include: { user: true } }, target: true },
      },
    },
  });
  if (!attempt) {
    twilioWs.close();
    return;
  }
  const { taskTarget } = attempt;

  // Conversation row for this call
  const conversation = await prisma.conversation.create({
    data: {
      taskTargetId: taskTarget.id,
      channel: attempt.direction === 'outbound' ? 'voice_outbound' : 'voice_inbound',
    },
  });
  await prisma.callAttempt.update({
    where: { id: attemptId },
    data: { conversationId: conversation.id },
  });

  const playbook = getPlaybook(taskTarget.task.kind);
  const credentials = playbook.needsCredentials
    ? await getCredentials(taskTarget.task.userId)
    : null;

  const ctx: PlaybookContext = {
    user: taskTarget.task.user,
    target: taskTarget.target,
    task: taskTarget.task,
    taskTarget,
    taskParams: taskTarget.task.params ? JSON.parse(taskTarget.task.params) : {},
    targetPlaybookParams: taskTarget.playbookParams ? JSON.parse(taskTarget.playbookParams) : {},
    credentials,
  };

  const agent = buildOutreach(playbook, ctx);
  let streamSid: string | null = null;
  let isSendingDtmf = false;

  const session = new RealtimeSession({
    agent,
    toolContext: {
      userId: taskTarget.task.userId,
      taskId: taskTarget.taskId,
      taskTargetId: taskTarget.id,
      conversationId: conversation.id,
      sendDtmf: async (digits) => {
        isSendingDtmf = true;
        try {
          return await sendDtmfToTwilio(twilioWs, streamSid, digits);
        } finally {
          isSendingDtmf = false;
        }
      },
    },
    onAudioOut: (audio) => {
      if (isSendingDtmf) return;
      const pcm8 = resamplePcm16Mono(audio, 24_000, 8_000);
      const mulaw = encodePcm16ToMulaw(pcm8);
      sendMediaToTwilio(twilioWs, streamSid, mulaw);
    },
    onTranscriptDelta: (role, text) => {
      void prisma.turn.create({
        data: { conversationId: conversation.id, role, text },
      });
    },
    onToolCalled: (name, args) => {
      void prisma.turn.create({
        data: {
          conversationId: conversation.id,
          role: 'system',
          toolCall: JSON.stringify({ name, args }),
        },
      });
    },
    onEnded: () => {
      twilioWs.close();
    },
  });

  await session.connect();

  twilioWs.on('message', (raw) => {
    let event: {
      event: string;
      start?: { streamSid?: string };
      media?: { payload: string };
      [k: string]: unknown;
    };
    try {
      event = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (event.event === 'start') {
      streamSid = event.start?.streamSid ?? null;
    } else if (event.event === 'media' && event.media) {
      const mulaw = Buffer.from(event.media.payload, 'base64');
      const pcm8 = decodeMulawToPcm16(mulaw);
      const pcm24 = resamplePcm16Mono(pcm8, 8_000, 24_000);
      session.pushAudio(pcm24);
    } else if (event.event === 'stop') {
      session.close();
    }
  });

  twilioWs.on('close', () => {
    session.close();
    void prisma.conversation.update({
      where: { id: conversation.id },
      data: { endedAt: new Date() },
    });
    void prisma.callAttempt.update({
      where: { id: attemptId },
      data: { endedAt: new Date() },
    });
    emit({
      type: 'callAttempt.ended',
      callAttemptId: attemptId,
      outcome: attempt.outcome,
    });
  });
}

async function sendDtmfToTwilio(
  ws: WebSocket,
  streamSid: string | null,
  digits: string,
): Promise<boolean> {
  if (!streamSid || ws.readyState !== WebSocket.OPEN) return false;

  // Clear any buffered speech so the IVR receives clean, uninterrupted tones.
  ws.send(JSON.stringify({ event: 'clear', streamSid }));
  const mulaw = encodePcm16ToMulaw(synthesizeDtmfPcm16(digits));
  const frameBytes = 160; // 20 ms at Twilio's 8 kHz mu-law rate
  for (let offset = 0; offset < mulaw.length; offset += frameBytes) {
    sendMediaToTwilio(ws, streamSid, mulaw.subarray(offset, offset + frameBytes));
    await delay(20);
  }
  return true;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sendMediaToTwilio(ws: WebSocket, streamSid: string | null, mulawPayload: Buffer): void {
  if (!streamSid) return;
  ws.send(
    JSON.stringify({
      event: 'media',
      streamSid,
      media: { payload: mulawPayload.toString('base64') },
    }),
  );
}
