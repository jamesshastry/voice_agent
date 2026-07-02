import { prisma } from '../db/client.js';
import { getPlaybook } from '../playbooks/index.js';
import { nextTaskStatus } from '../state/task.js';
import type { TaskStatus } from '../state/task.js';
import { emit, subscribe } from './EventBus.js';
import { dispatcher } from './OutreachDispatcher.js';

/**
 * Long-running loop that walks tasks through the state machine.
 * Reactive — driven by EventBus events. Also runs a periodic sweep for
 * timeouts and missed pickups.
 */

const SWEEP_INTERVAL_MS = 30_000;

let sweepHandle: NodeJS.Timeout | null = null;

export function startTaskWorker(): void {
  if (sweepHandle) return;

  // Reactive: when a task is created, kick off processing.
  subscribe('task.created', async ({ taskId }) => {
    await processNewTask(taskId);
  });

  // Reactive: when a target settles, re-check whether the task is done.
  subscribe('taskTarget.responded', async ({ taskTargetId }) => {
    const tt = await prisma.taskTarget.findUnique({ where: { id: taskTargetId } });
    if (tt) await reevaluateTask(tt.taskId);
  });
  subscribe('taskTarget.unreachable', async ({ taskTargetId }) => {
    const tt = await prisma.taskTarget.findUnique({ where: { id: taskTargetId } });
    if (tt) await reevaluateTask(tt.taskId);
  });
  subscribe('taskTarget.optedOut', async ({ taskTargetId }) => {
    const tt = await prisma.taskTarget.findUnique({ where: { id: taskTargetId } });
    if (tt) await reevaluateTask(tt.taskId);
  });

  // Sweep: catch any tasks that need attention but haven't gotten an event recently.
  sweepHandle = setInterval(() => {
    void sweep().catch((err) => console.error('[TaskWorker] sweep failed:', err));
  }, SWEEP_INTERVAL_MS);
  // Don't keep the process alive just for the sweep
  sweepHandle.unref();
}

export function stopTaskWorker(): void {
  if (sweepHandle) {
    clearInterval(sweepHandle);
    sweepHandle = null;
  }
}

async function processNewTask(taskId: string): Promise<void> {
  const task = await prisma.task.findUnique({ where: { id: taskId } });
  if (!task || task.status !== 'PENDING') return;

  const next = nextTaskStatus(task.status as TaskStatus, { type: 'worker_picked_up' });
  await prisma.task.update({
    where: { id: taskId },
    data: { status: next, startedAt: new Date() },
  });

  // Dispatch each target
  const targets = await prisma.taskTarget.findMany({ where: { taskId } });
  for (const tt of targets) {
    await dispatcher.dispatch(tt.id);
  }

  // Move to AWAITING_RESPONSES
  await prisma.task.update({
    where: { id: taskId },
    data: { status: nextTaskStatus(next, { type: 'targets_dispatched' }) },
  });
}

async function reevaluateTask(taskId: string): Promise<void> {
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    include: { targets: true },
  });
  if (!task) return;
  if (task.status !== 'AWAITING_RESPONSES') return;

  const allSettled = task.targets.every(
    (t) => t.status === 'RESPONDED' || t.status === 'UNREACHABLE' || t.status === 'OPTED_OUT',
  );
  if (!allSettled) return;

  await summarize(taskId);
}

async function summarize(taskId: string): Promise<void> {
  const task = await prisma.task.findUnique({
    where: { id: taskId },
    include: {
      user: true,
      targets: { include: { target: true, responses: true } },
    },
  });
  if (!task) return;

  const playbook = getPlaybook(task.kind);

  await prisma.task.update({
    where: { id: taskId },
    data: {
      status: nextTaskStatus(task.status as TaskStatus, { type: 'all_targets_settled' }),
    },
  });

  try {
    const result = await playbook.summarize({
      user: task.user,
      task,
      taskParams: task.params ? JSON.parse(task.params) : {},
      targets: task.targets.map((tt) => ({
        taskTarget: tt,
        target: tt.target,
        responses: tt.responses,
      })),
    });

    await prisma.task.update({
      where: { id: taskId },
      data: {
        status: 'COMPLETED',
        resultSummary: result.summary,
        resultStructured: JSON.stringify(result.structured),
        completedAt: new Date(),
      },
    });
    emit({ type: 'task.completed', taskId });
  } catch (err) {
    await prisma.task.update({
      where: { id: taskId },
      data: { status: 'FAILED', completedAt: new Date() },
    });
    emit({ type: 'task.failed', taskId, error: String(err) });
  }
}

async function sweep(): Promise<void> {
  // Pick up any PENDING tasks (in case the bus event was missed)
  const pending = await prisma.task.findMany({ where: { status: 'PENDING' }, take: 5 });
  for (const t of pending) await processNewTask(t.id);

  // Time out tasks past their timeoutAt
  const expired = await prisma.task.findMany({
    where: { status: 'AWAITING_RESPONSES', timeoutAt: { lte: new Date() } },
    take: 5,
  });
  for (const t of expired) await summarize(t.id);
}
