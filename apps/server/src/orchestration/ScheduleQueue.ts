/**
 * In-process scheduler for retries and timeouts.
 * v2: swap with BullMQ + Redis. Interface stays the same.
 *
 * Loses scheduled work on restart — acceptable for v1 localhost.
 * For restart-safety in v1.5, add a periodic DB sweep that re-schedules
 * pending retries from CallAttempt rows.
 */

type Job = { id: string; runAt: Date; fn: () => Promise<void> | void };

class ScheduleQueue {
  private jobs = new Map<string, NodeJS.Timeout>();

  schedule(id: string, runAt: Date, fn: Job['fn']): void {
    this.cancel(id); // replace if exists
    const ms = Math.max(0, runAt.getTime() - Date.now());
    const handle = setTimeout(() => {
      this.jobs.delete(id);
      void Promise.resolve(fn()).catch((err) => {
        console.error(`[ScheduleQueue] Job ${id} failed:`, err);
      });
    }, ms);
    this.jobs.set(id, handle);
  }

  cancel(id: string): void {
    const handle = this.jobs.get(id);
    if (handle) {
      clearTimeout(handle);
      this.jobs.delete(id);
    }
  }

  has(id: string): boolean {
    return this.jobs.has(id);
  }

  size(): number {
    return this.jobs.size;
  }

  clear(): void {
    for (const handle of this.jobs.values()) clearTimeout(handle);
    this.jobs.clear();
  }
}

export const scheduleQueue = new ScheduleQueue();
