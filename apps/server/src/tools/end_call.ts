import { z } from 'zod';
import type { ToolDef } from './types.js';

const schema = z.object({
  reason: z.string().optional(),
});

export const endCall: ToolDef<typeof schema, { acknowledged: true }> = {
  name: 'end_call',
  description: 'End the current call gracefully. Use after the goal is achieved or all info is captured.',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: { reason: { type: 'string' } },
  },
  schema,
  async execute() {
    // The MediaBridge listens for this tool call and tears down the WebSockets.
    return { acknowledged: true };
  },
};
