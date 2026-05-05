import { prisma } from '../db/client.js';
import { placeCall } from '../integrations/twilio.js';
import { nextTaskTargetStatus } from '../state/taskTarget.js';
import type { TaskTargetStatus } from '../state/taskTarget.js';
import { PERSON_RETRY_POLICY } from '../targets/person.js';
import { BUSINESS_RETRY_POLICY } from '../targets/business.js';
import { emit } from './EventBus.js';
import { scheduleQueue } from './ScheduleQueue.js';

/**
 * Decides next action for a TaskTarget: place call, leave voicemail, send SMS,
 * schedule retry, or give up. Routes by Target.kind.
 *
 * v1 implementation: outbound voice call only. Voicemail/SMS/retry hooks
 * are stubbed and will land as the integration matures.
 */

class OutreachDispatcher {
  async dispatch(taskTargetId: string): Promise<void> {
    const tt = await prisma.taskTarget.findUnique({
      where: { id: taskTargetId },
      include: { target: true },
    });
    if (!tt) throw new Error(`TaskTarget not found: ${taskTargetId}`);
    if (tt.status !== 'PENDING' && tt.status !== 'CONTACTING') return;

    if (tt.status === 'PENDING') {
      const next = nextTaskTargetStatus(tt.status as TaskTargetStatus, {
        type: 'dispatcher_picked_up',
      });
      await prisma.taskTarget.update({ where: { id: taskTargetId }, data: { status: next } });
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

    try {
      const { sid } = await placeCall({ to: tt.target.phoneE164, attemptId: attempt.id });
      await prisma.callAttempt.update({
        where: { id: attempt.id },
        data: { twilioCallSid: sid },
      });
      await prisma.taskTarget.update({
        where: { id: taskTargetId },
        data: { attemptCount: { increment: 1 }, lastActionAt: new Date() },
      });
      emit({ type: 'callAttempt.started', callAttemptId: attempt.id, taskTargetId });
    } catch (err) {
      await prisma.callAttempt.update({
        where: { id: attempt.id },
        data: { outcome: 'FAILED', endedAt: new Date() },
      });
      console.error(`[Dispatcher] placeCall failed for ${taskTargetId}:`, err);
      // Schedule retry on transient failure
      await this.scheduleRetry(taskTargetId);
    }
  }

  /** Called by Twilio status webhook handlers when an attempt ends without a response. */
  async handleAttemptEnded(taskTargetId: string, outcome: string): Promise<void> {
    const tt = await prisma.taskTarget.findUnique({
      where: { id: taskTargetId },
      include: { target: true },
    });
    if (!tt) return;

    if (outcome === 'COMPLETED') return; // success path handled elsewhere

    const policy = tt.target.kind === 'business' ? BUSINESS_RETRY_POLICY : PERSON_RETRY_POLICY;

    if (tt.attemptCount >= policy.maxAttempts) {
      await prisma.taskTarget.update({
        where: { id: taskTargetId },
        data: { status: 'UNREACHABLE' },
      });
      emit({ type: 'taskTarget.unreachable', taskTargetId });
      return;
    }

    await this.scheduleRetry(taskTargetId);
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
}

export const dispatcher = new OutreachDispatcher();
