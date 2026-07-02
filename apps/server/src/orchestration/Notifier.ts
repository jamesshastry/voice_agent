import { prisma } from '../db/client.js';
import { placeNotificationCall, sendSms } from '../integrations/twilio.js';
import { subscribe } from './EventBus.js';

/**
 * When a task reaches a terminal state, deliver the summary to the user.
 *
 * v1: call the user with a short readout and also send an SMS copy.
 * v2: track notification call status and retry/fallback based on answer state.
 */

export function startNotifier(): void {
  subscribe('task.completed', async ({ taskId }) => {
    await notifyUser(taskId);
  });
  subscribe('task.failed', async ({ taskId, error }) => {
    await notifyUser(taskId, `Task failed: ${error}`);
  });
}

async function notifyUser(taskId: string, fallbackMessage?: string): Promise<void> {
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    include: { user: true },
  });
  if (!task) return;
  const body = task.resultSummary ?? fallbackMessage ?? `Your task "${task.title}" is done.`;
  try {
    await placeNotificationCall({ to: task.user.phoneE164, taskId });
  } catch (err) {
    console.error(`[Notifier] failed to call user for task ${taskId}:`, err);
  }

  const message = `${task.title}\n\n${body}`;
  try {
    await sendSms({ to: task.user.phoneE164, body: message });
  } catch (err) {
    console.error(`[Notifier] failed to SMS user for task ${taskId}:`, err);
  }
}
