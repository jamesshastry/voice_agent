import type { z, ZodTypeAny } from 'zod';

/**
 * A Tool is a self-contained capability an agent can invoke.
 * Tools are registered in src/tools/index.ts.
 *
 * Agents declare which tool names they're allowed to call (capability ACL).
 * The runtime looks up the tool by name and executes it.
 */

export interface ToolContext {
  userId: string;
  taskId?: string;
  taskTargetId?: string;
  conversationId?: string;
  /** Active media-stream transport, when a call can send in-band DTMF without disconnecting. */
  sendDtmf?: (digits: string) => Promise<boolean>;
}

export interface ToolDef<S extends ZodTypeAny = ZodTypeAny, R = unknown> {
  name: string;
  description: string;
  /** JSON Schema exposed to Realtime models for reliable tool arguments. */
  parameters?: Record<string, unknown>;
  schema: S;
  execute(args: z.infer<S>, ctx: ToolContext): Promise<R>;
}

export type AnyToolDef = ToolDef<ZodTypeAny, unknown>;
