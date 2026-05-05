import { z } from 'zod';
import type { ToolDef } from './types.js';

const schema = z.object({
  digits: z
    .string()
    .regex(/^[0-9*#]+$/)
    .describe('DTMF digits to press, e.g. "2" or "1234"'),
});

export const sendDtmf: ToolDef<typeof schema, { acknowledged: true }> = {
  name: 'send_dtmf',
  description:
    'Press keypad digits during a phone call (for IVR navigation). Use when the IVR says "press N for X".',
  schema,
  async execute() {
    // The MediaBridge listens for this tool call, synthesizes the DTMF tones
    // (or uses Twilio call update API), and injects them into the audio stream.
    // v1 stub: implementation deferred to MediaBridge integration step.
    return { acknowledged: true };
  },
};
