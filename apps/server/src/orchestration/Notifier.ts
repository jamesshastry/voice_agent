import { prisma } from '../db/client.js';
import { sendSms } from '../integrations/twilio.js';
import { subscribe } from './EventBus.js';

/**
 * When a task reaches a terminal state, deliver the summary to the user.
 *
 * v1: SMS-only delivery (simplest reliable path).
 * v2: try voice call back to user via outbound call to user.phoneE164,
 *     fall back to SMS if no answer.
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
  const message = `🤖 ${task.title}\n\n${body}`;
  try {
    await sendSms({ to: task.user.phoneE164, body: message });
  } catch (err) {
    console.error(`[Notifier] failed to SMS user for task ${taskId}:`, err);
  }
}
