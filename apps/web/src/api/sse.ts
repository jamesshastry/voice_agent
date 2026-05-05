import { useEffect } from 'react';

const BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

export type SseHandler = (event: string, data: unknown) => void;

export function useEventStream(handler: SseHandler): void {
  useEffect(() => {
    const es = new EventSource(`${BASE}/api/events`);
    const eventTypes = [
      'task.created',
      'task.completed',
      'task.failed',
      'task.cancelled',
      'taskTarget.dispatched',
      'taskTarget.responded',
      'taskTarget.unreachable',
      'callAttempt.started',
      'callAttempt.ended',
      'message.sent',
      'message.received',
    ];
    const listeners: Array<[string, (e: MessageEvent) => void]> = [];
    for (const type of eventTypes) {
      const fn = (e: MessageEvent): void => {
        try {
          handler(type, JSON.parse(e.data));
        } catch {
          // ignore
        }
      };
      es.addEventListener(type, fn);
      listeners.push([type, fn]);
    }
    return () => {
      for (const [type, fn] of listeners) es.removeEventListener(type, fn);
      es.close();
    };
  }, [handler]);
}
