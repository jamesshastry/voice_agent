import { prisma } from '../db/client.js';
import { cancelCall, placeCall, sendSms } from '../integrations/twilio.js';
import { nextTaskTargetStatus } from '../state/taskTarget.js';
import type { TaskTargetStatus } from '../state/taskTarget.js';
import { PERSON_RETRY_POLICY } from '../targets/person.js';
import { BUSINESS_RETRY_POLICY } from '../targets/business.js';
import { emit } from './EventBus.js';
import { scheduleQueue } from './ScheduleQueue.js';
import { decideAttemptEnd } from './outreachDecision.js';
import { nextAttemptOutcome } from '../state/attempt.js';
import { appendSmsTurn } from '../conversations/repo.js';

/**
 * Decides next action for a TaskTarget: place call, leave voicemail, send SMS,
 * schedule retry, or give up. Routes by Target.kind.
 *
 * Calls are retried by target policy. People also receive one SMS fallback.
 */

class OutreachDispatcher {
  async dispatch(taskTargetId: string): Promise<void> {
    const tt = await prisma.taskTarget.findUnique({
      where: { id: taskTargetId },
      include: { target: true, task: { include: { user: true } } },
    });
    if (!tt) throw new Error(`TaskTarget not found: ${taskTargetId}`);
    if (tt.status !== 'PENDING' && tt.status !== 'CONTACTING') return;
    if (!['RUNNING', 'AWAITING_RESPONSES'].includes(tt.task.status)) return;

    const activeAttempt = await prisma.callAttempt.findFirst({
      where: { taskTargetId, outcome: 'IN_PROGRESS' },
      select: { id: true },
    });
    if (activeAttempt) return;

    if (tt.status === 'PENDING') {
      const next = nextTaskTargetStatus(tt.status as TaskTargetStatus, {
        type: 'dispatcher_picked_up',
      });
      await prisma.taskTarget.update({ where: { id: taskTargetId }, data: { status: next } });
      emit({ type: 'taskTarget.dispatched', taskTargetId });
    }

    await this.placeOutboundCall(taskTargetId);
  }

  private async placeOutboundCall(taskTargetId: string): Promise<void> {
    const tt = await prisma.taskTarget.findUnique({
      where: { id: taskTargetId },
      include: { target: true },
    });
    if (!tt) return;

    const attempt = await prisma.callAttempt.create({
      data: { taskTargetId, direction: 'outbound', outcome: 'IN_PROGRESS' },
    });
    await prisma.taskTarget.update({
      where: { id: taskTargetId },
      data: { attemptCount: { increment: 1 }, lastActionAt: new Date() },
    });

    try {
      const { sid } = await placeCall({ to: tt.target.phoneE164, attemptId: attempt.id });
      await prisma.callAttempt.update({
        where: { id: attempt.id },
        data: { twilioCallSid: sid },
      });
      emit({ type: 'callAttempt.started', callAttemptId: attempt.id, taskTargetId });
    } catch (err) {
      await prisma.callAttempt.update({
        where: { id: attempt.id },
        data: {
          outcome: nextAttemptOutcome('IN_PROGRESS', { type: 'twilio_status', status: 'failed' }),
          endedAt: new Date(),
        },
      });
      emit({ type: 'callAttempt.ended', callAttemptId: attempt.id, outcome: 'FAILED' });
      console.error(`[Dispatcher] placeCall failed for ${taskTargetId}:`, err);
      await this.handleAttemptEnded(taskTargetId, 'FAILED');
    }
  }

  /** Called by Twilio status webhook handlers when an attempt ends without a response. */
  async handleAttemptEnded(taskTargetId: string, _outcome: string): Promise<void> {
    const tt = await prisma.taskTarget.findUnique({
      where: { id: taskTargetId },
      include: { target: true },
    });
    if (!tt) return;

    // A completed Twilio call only means the transport ended. The task is
    // successful only after record_response has moved the target to RESPONDED.
    const policy = tt.target.kind === 'business' ? BUSINESS_RETRY_POLICY : PERSON_RETRY_POLICY;
    const action = decideAttemptEnd(
      tt.status as TaskTargetStatus,
      tt.attemptCount,
      policy.maxAttempts,
    );
    if (action === 'ignore') return;
    if (tt.target.kind === 'person') {
      await this.sendSmsFallbackOnce(tt.id);
    }

    if (action === 'exhausted') {
      const status = nextTaskTargetStatus(tt.status as TaskTargetStatus, {
        type: 'attempts_exhausted',
      });
      await prisma.taskTarget.update({
        where: { id: taskTargetId },
        data: { status },
      });
      emit({ type: 'taskTarget.unreachable', taskTargetId });
      return;
    }

    await this.scheduleRetry(taskTargetId);
  }

  async retryNow(taskTargetId: string): Promise<boolean> {
    const activeAttempt = await prisma.callAttempt.findFirst({
      where: { taskTargetId, outcome: 'IN_PROGRESS' },
      select: { id: true },
    });
    if (activeAttempt) return false;
    scheduleQueue.cancel(`retry:${taskTargetId}`);
    await this.dispatch(taskTargetId);
    return true;
  }

  async cancelTaskOutreach(taskTargetIds: string[]): Promise<void> {
    for (const taskTargetId of taskTargetIds) {
      scheduleQueue.cancel(`retry:${taskTargetId}`);
    }
    const attempts = await prisma.callAttempt.findMany({
      where: { taskTargetId: { in: taskTargetIds }, outcome: 'IN_PROGRESS' },
      select: { id: true, twilioCallSid: true },
    });
    await Promise.all(
      attempts.map(async (attempt) => {
        if (attempt.twilioCallSid) {
          try {
            await cancelCall(attempt.twilioCallSid);
          } catch (error) {
            console.error(`[Dispatcher] failed to stop call ${attempt.twilioCallSid}:`, error);
          }
        }
        await prisma.callAttempt.updateMany({
          where: { id: attempt.id, outcome: 'IN_PROGRESS' },
          data: {
            outcome: nextAttemptOutcome('IN_PROGRESS', { type: 'cancelled_by_user' }),
            endedAt: new Date(),
          },
        });
      }),
    );
  }

  private async scheduleRetry(taskTargetId: string): Promise<void> {
    const tt = await prisma.taskTarget.findUnique({
      where: { id: taskTargetId },
      include: { target: true },
    });
    if (!tt) return;
    const policy = tt.target.kind === 'business' ? BUSINESS_RETRY_POLICY : PERSON_RETRY_POLICY;
    const runAt = new Date(Date.now() + policy.backoffMs);
    scheduleQueue.schedule(`retry:${taskTargetId}`, runAt, () => this.dispatch(taskTargetId));
  }

  private async sendSmsFallbackOnce(taskTargetId: string): Promise<void> {
    const tt = await prisma.taskTarget.findUnique({
      where: { id: taskTargetId },
      include: { target: true, task: { include: { user: true } } },
    });
    if (!tt || tt.target.kind !== 'person') return;

    const alreadySent = await prisma.message.findFirst({
      where: { taskTargetId, direction: 'outbound' },
    });
    if (alreadySent) return;

    const ask = parseJsonObject(tt.playbookParams).ask;
    const askText = typeof ask === 'string' && ask.trim() ? ` ${ask.trim()}` : '';
    const body = `Hi ${tt.target.name}, this is ${tt.task.user.name}'s assistant about "${tt.task.title}".${askText} You can reply here by text.`;

    try {
      const { sid } = await sendSms({ to: tt.target.phoneE164, body });
      const message = await prisma.message.create({
        data: {
          taskTargetId,
          direction: 'outbound',
          body,
          twilioMsgSid: sid,
          status: 'queued',
        },
      });
      try {
        await appendSmsTurn(tt.task.userId, taskTargetId, 'agent', body);
      } catch (error) {
        console.error(`[Dispatcher] failed to mirror SMS ${message.id} into conversation:`, error);
      }
      emit({ type: 'message.sent', messageId: message.id });
    } catch (err) {
      console.error(`[Dispatcher] SMS fallback failed for ${taskTargetId}:`, err);
    }
  }
}

export const dispatcher = new OutreachDispatcher();

function parseJsonObject(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}
