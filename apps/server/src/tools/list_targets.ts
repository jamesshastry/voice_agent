import { z } from 'zod';
import type { ToolDef } from './types.js';
import { prisma } from '../db/client.js';

const schema = z.object({
  kind: z.enum(['person', 'business']).optional(),
  query: z.string().optional().describe('Filter by name (case-insensitive contains)'),
});

type Result = Array<{
  id: string;
  name: string;
  kind: string;
  phoneE164: string;
  email: string | null;
}>;

export const listTargets: ToolDef<typeof schema, Result> = {
  name: 'list_targets',
  description: 'List the user’s targets (people / businesses) from the address book / directory.',
  parameters: {
    type: 'object',
    additionalProperties: false,
    properties: {
      kind: { type: 'string', enum: ['person', 'business'] },
      query: { type: 'string' },
    },
  },
  schema,
  async execute({ kind, query }, ctx) {
    const targets = await prisma.target.findMany({
      where: {
        userId: ctx.userId,
        ...(kind ? { kind } : {}),
        ...(query ? { name: { contains: query } } : {}),
      },
      orderBy: { name: 'asc' },
    });
    return targets.map((t) => ({
      id: t.id,
      name: t.name,
      kind: t.kind,
      phoneE164: t.phoneE164,
      email: t.email,
    }));
  },
};
