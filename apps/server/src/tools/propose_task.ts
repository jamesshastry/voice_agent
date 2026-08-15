import { z } from 'zod';
import type { ToolDef } from './types.js';

const schema = z.object({
  kind: z.enum(['group_coordination', 'doctor_appointment', 'automotive_service']),
  title: z.string(),
  context: z.string().describe('Free-text description of the event/situation'),
  params: z.record(z.unknown()).describe('Per-kind parameter object'),
  targets: z
    .array(
      z.object({
        targetId: z.string().optional(),
        name: z.string(),
        phoneE164: z.string().optional(),
        targetKind: z.enum(['person', 'business']),
        playbookParams: z.record(z.unknown()),
      }),
    )
    .min(1),
});

export const proposeTask: ToolDef<typeof schema, { acknowledged: true }> = {
  name: 'propose_task',
  description:
    'Propose a task draft for the user to review in the form. Does NOT create the task — only pre-fills the UI.',
  parameters: {
    type: 'object',
    additionalProperties: false,
    required: ['kind', 'title', 'context', 'params', 'targets'],
    properties: {
      kind: {
        type: 'string',
        enum: ['group_coordination', 'doctor_appointment', 'automotive_service'],
      },
      title: { type: 'string' },
      context: { type: 'string' },
      params: { type: 'object', additionalProperties: true },
      targets: {
        type: 'array',
        minItems: 1,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'targetKind', 'playbookParams'],
          properties: {
            targetId: { type: 'string' },
            name: { type: 'string' },
            phoneE164: { type: 'string' },
            targetKind: { type: 'string', enum: ['person', 'business'] },
            playbookParams: { type: 'object', additionalProperties: true },
          },
        },
      },
    },
  },
  schema,
  async execute() {
    // The browser-side runtime intercepts this tool call and populates the
    // form. The server simply acknowledges so the agent flow continues.
    return { acknowledged: true };
  },
};
