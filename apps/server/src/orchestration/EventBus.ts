import { EventEmitter } from 'node:events';

/**
 * In-process event bus for decoupling orchestration modules.
 * v2: replace with Redis pub/sub when backend scales horizontally.
 */

export type AppEvent =
  | { type: 'task.created'; taskId: string }
  | { type: 'task.completed'; taskId: string }
  | { type: 'task.failed'; taskId: string; error: string }
  | { type: 'task.cancelled'; taskId: string }
  | { type: 'taskTarget.dispatched'; taskTargetId: string }
  | { type: 'taskTarget.responded'; taskTargetId: string }
  | { type: 'taskTarget.unreachable'; taskTargetId: string }
  | { type: 'taskTarget.optedOut'; taskTargetId: string }
  | { type: 'callAttempt.started'; callAttemptId: string; taskTargetId: string }
  | { type: 'callAttempt.ended'; callAttemptId: string; outcome: string }
  | { type: 'message.sent'; messageId: string }
  | { type: 'message.updated'; messageId: string }
  | { type: 'message.received'; messageId: string };

class TypedBus extends EventEmitter {
  override emit<E extends AppEvent>(event: 'app', payload: E): boolean {
    return super.emit(event, payload);
  }
  override on(event: 'app', listener: (payload: AppEvent) => void): this {
    return super.on(event, listener);
  }
}

export const bus = new TypedBus();
bus.setMaxListeners(50);

export function emit(event: AppEvent): void {
  bus.emit('app', event);
}

export function subscribe<T extends AppEvent['type']>(
  type: T,
  handler: (e: Extract<AppEvent, { type: T }>) => void | Promise<void>,
): () => void {
  const listener = (payload: AppEvent): void => {
    if (payload.type === type) {
      void handler(payload as Extract<AppEvent, { type: T }>);
    }
  };
  bus.on('app', listener);
  return () => bus.off('app', listener);
}
