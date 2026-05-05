import { z } from 'zod';
import type { ToolDef } from './types.js';

const schema = z.object({
  reason: z.string().describe('Why the target is opting out / unavailable'),
});

export const markUnavailable: ToolDef<typeof schema, { acknowledged: true }> = {
  name: 'mark_unavailable',
  description:
    'Mark this target as unavailable / opted-out. Use when they explicitly decline or say wrong number.',
  schema,
  async execute() {
    // Side effects (status update, event emit) are handled by the dispatcher
    // observing this tool call, not by the tool itself. This keeps tools pure
    // and lets state transitions live in one place.
    return { acknowledged: true };
  },
};
