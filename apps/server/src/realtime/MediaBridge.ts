import type WebSocket from 'ws';
import { RealtimeSession } from './RealtimeSession.js';
import { prisma } from '../db/client.js';
import { getPlaybook } from '../playbooks/index.js';
import { buildOutreach } from '../agents/outreach.js';
import { getCredentials } from '../credentials/repo.js';
import type { PlaybookContext } from '../playbooks/types.js';
import { emit } from '../orchestration/EventBus.js';

/**
 * Bridges a Twilio Media Stream WebSocket to an OpenAI Realtime session.
 *
 * Twilio sends audio at g711_ulaw 8kHz; OpenAI Realtime expects pcm16 24kHz.
 * v1 stub does NOT yet do audio resampling/transcoding — this lands as the
 * bridge matures. The structure here is correct; the audio plumbing is the
 * remaining work.
 *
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

  const session = new RealtimeSession({
    agent,
    toolContext: {
      userId: taskTarget.task.userId,
      taskId: taskTarget.taskId,
      taskTargetId: taskTarget.id,
      conversationId: conversation.id,
    },
    onAudioOut: (audio) => {
      // TODO: convert pcm16 24kHz → g711_ulaw 8kHz, send to twilio media stream
      sendMediaToTwilio(twilioWs, audio);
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
    let event: { event: string; media?: { payload: string }; [k: string]: unknown };
    try {
      event = JSON.parse(raw.toString());
    } catch {
      return;
    }
    if (event.event === 'media' && event.media) {
      // TODO: convert g711_ulaw 8kHz → pcm16 24kHz before pushing
      const audio = Buffer.from(event.media.payload, 'base64');
      session.pushAudio(audio);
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

function sendMediaToTwilio(ws: WebSocket, audioPayload: Buffer): void {
  ws.send(
    JSON.stringify({
      event: 'media',
      media: { payload: audioPayload.toString('base64') },
    }),
  );
}
