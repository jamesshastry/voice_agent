import WebSocket from 'ws';
import { RealtimeSession } from './RealtimeSession.js';
import { prisma } from '../db/client.js';
import { getPlaybook } from '../playbooks/index.js';
import { buildOutreach } from '../agents/outreach.js';
import { buildOrchestrator } from '../agents/orchestrator.js';
import type { AgentDef } from '../agents/types.js';
import { getCredentials } from '../credentials/repo.js';
import { listPlaybookKinds } from '../playbooks/index.js';
import type { PlaybookContext } from '../playbooks/types.js';
import { emit } from '../orchestration/EventBus.js';
import { dispatcher } from '../orchestration/OutreachDispatcher.js';
import type { ToolContext } from '../tools/types.js';
import { nextAttemptOutcome } from '../state/attempt.js';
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
      userId: taskTarget.task.userId,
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
  await runMediaBridge({
    twilioWs,
    conversationId: conversation.id,
    agent,
    toolContext: {
      userId: taskTarget.task.userId,
      taskId: taskTarget.taskId,
      taskTargetId: taskTarget.id,
      conversationId: conversation.id,
    },
    initialInstructions:
      attempt.direction === 'outbound'
        ? 'Begin the call now. Greet the person and follow your call playbook.'
        : 'Greet the caller, thank them for calling back, and continue the active task.',
    async onClosed() {
      const ended = await prisma.callAttempt.updateMany({
        where: { id: attemptId, outcome: 'IN_PROGRESS' },
        data: {
          outcome: nextAttemptOutcome('IN_PROGRESS', {
            type: 'twilio_status',
            status: 'completed',
          }),
          endedAt: new Date(),
        },
      });
      if (ended.count > 0) {
        await dispatcher.handleAttemptEnded(taskTarget.id, 'COMPLETED');
      }
      const finalAttempt = await prisma.callAttempt.findUnique({ where: { id: attemptId } });
      emit({
        type: 'callAttempt.ended',
        callAttemptId: attemptId,
        outcome: finalAttempt?.outcome ?? attempt.outcome,
      });
    },
  });
}

export async function bridgeOrchestratorMediaStream(
  twilioWs: WebSocket,
  conversationId: string,
): Promise<void> {
  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, taskTargetId: null, channel: 'voice_inbound' },
    include: { user: true },
  });
  if (!conversation?.user) {
    twilioWs.close();
    return;
  }

  const agent = buildOrchestrator({
    userName: conversation.user.name,
    availableTaskKinds: listPlaybookKinds(),
    mode: 'phone',
  });
  await runMediaBridge({
    twilioWs,
    conversationId,
    agent,
    toolContext: { userId: conversation.user.id, conversationId },
    initialInstructions: `Greet ${conversation.user.name} and ask what they would like you to handle.`,
  });
}

interface MediaBridgeOptions {
  twilioWs: WebSocket;
  conversationId: string;
  agent: AgentDef;
  toolContext: ToolContext;
  initialInstructions: string;
  onClosed?: () => Promise<void>;
}

async function runMediaBridge(options: MediaBridgeOptions): Promise<void> {
  const { twilioWs, conversationId, agent, initialInstructions } = options;
  const transcript = createTranscriptRecorder(conversationId);
  let streamSid: string | null = null;
  let isSendingDtmf = false;
  let openAiConnected = false;
  let closed = false;
  const bufferedAudio: Buffer[] = [];
  let resolveStreamReady: (() => void) | undefined;
  const streamReady = new Promise<void>((resolve) => {
    resolveStreamReady = resolve;
  });

  const session = new RealtimeSession({
    agent,
    toolContext: {
      ...options.toolContext,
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
      sendMediaToTwilio(twilioWs, streamSid, encodePcm16ToMulaw(pcm8));
    },
    onTranscriptDelta: (role, text) => transcript.record(role, text),
    onToolCalled: (name, args) => transcript.recordTool(name, args),
    onEnded: () => twilioWs.close(),
  });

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
      resolveStreamReady?.();
      resolveStreamReady = undefined;
    } else if (event.event === 'media' && event.media) {
      const mulaw = Buffer.from(event.media.payload, 'base64');
      const pcm8 = decodeMulawToPcm16(mulaw);
      const pcm24 = resamplePcm16Mono(pcm8, 8_000, 24_000);
      if (openAiConnected) {
        session.pushAudio(pcm24);
      } else if (bufferedAudio.length < 100) {
        bufferedAudio.push(pcm24);
      }
    } else if (event.event === 'stop') {
      session.close();
    }
  });

  twilioWs.on('close', () => {
    if (closed) return;
    closed = true;
    session.close();
    void (async () => {
      await transcript.close();
      await prisma.conversation.updateMany({
        where: { id: conversationId, endedAt: null },
        data: { endedAt: new Date() },
      });
      await options.onClosed?.();
    })();
  });

  try {
    await session.connect();
    openAiConnected = true;
    for (const audio of bufferedAudio.splice(0)) session.pushAudio(audio);
    await waitForStream(streamReady, 3_000);
    if (twilioWs.readyState === WebSocket.OPEN) session.startResponse(initialInstructions);
  } catch (error) {
    console.error('[MediaBridge] failed to start Realtime session:', error);
    twilioWs.close();
  }
}

function createTranscriptRecorder(conversationId: string) {
  let pendingAgentText = '';
  let flushTimer: NodeJS.Timeout | null = null;
  let writes = Promise.resolve();

  const enqueue = (data: { role: string; text?: string; toolCall?: string }): void => {
    writes = writes
      .then(() => prisma.turn.create({ data: { conversationId, ...data } }))
      .then(() => undefined)
      .catch((error) => console.error('[MediaBridge] failed to save transcript turn:', error));
  };
  const flushAgent = (): void => {
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = null;
    const text = pendingAgentText.trim();
    pendingAgentText = '';
    if (text) enqueue({ role: 'agent', text });
  };

  return {
    record(role: 'user' | 'agent', text: string): void {
      if (!text) return;
      if (role === 'agent') {
        pendingAgentText += text;
        if (flushTimer) clearTimeout(flushTimer);
        flushTimer = setTimeout(flushAgent, 300);
        return;
      }
      flushAgent();
      enqueue({ role, text: text.trim() });
    },
    recordTool(name: string, args: unknown): void {
      flushAgent();
      enqueue({ role: 'system', toolCall: JSON.stringify({ name, args }) });
    },
    async close(): Promise<void> {
      flushAgent();
      await writes;
    },
  };
}

async function waitForStream(streamReady: Promise<void>, timeoutMs: number): Promise<void> {
  let timeout: NodeJS.Timeout | undefined;
  await Promise.race([
    streamReady,
    new Promise<void>((resolve) => {
      timeout = setTimeout(resolve, timeoutMs);
    }),
  ]);
  if (timeout) clearTimeout(timeout);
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
