import type { z, ZodTypeAny } from 'zod';
import type { User, Target, Task, TaskTarget, Response as ResponseRow } from '@prisma/client';
import type { Credentials } from '../credentials/repo.js';

/**
 * A Playbook is a domain handler keyed off task.kind.
 * It owns: parameter schemas, the outreach prompt, tool ACL,
 * response schema, summarization.
 *
 * Adding a new task kind = one new Playbook file + register in index.ts.
 * No edits to TaskWorker / Dispatcher / Notifier.
 */

export interface PlaybookContext {
  user: User;
  target: Target;
  task: Task;
  taskTarget: TaskTarget;
  /** Raw JSON-parsed task params */
  taskParams: Record<string, unknown>;
  /** Raw JSON-parsed per-target playbook params */
  targetPlaybookParams: Record<string, unknown>;
  /** Sensitive credentials (only injected when the playbook needs them) */
  credentials: Credentials | null;
}

export interface PlaybookSummary {
  /** Human-readable prose, suitable for reading aloud or display */
  summary: string;
  /** Structured outcome, schema per kind (matches Task.resultStructured) */
  structured: Record<string, unknown>;
}

export interface Playbook<
  TaskParams extends ZodTypeAny = ZodTypeAny,
  TargetParams extends ZodTypeAny = ZodTypeAny,
  ResponsePayload extends ZodTypeAny = ZodTypeAny,
> {
  kind: string;
  /** Target kind accepted by this playbook. Enforced when the task is created. */
  targetKind: 'person' | 'business';
  taskParamsSchema: TaskParams;
  targetParamsSchema: TargetParams;
  responseSchema: ResponsePayload;
  /** Default timeout in ms, used to compute Task.timeoutAt at creation */
  defaultTimeoutMs: number;
  /** Tool names from the tools registry that the outreach agent may call */
  outreachTools: readonly string[];
  /** Whether this playbook needs the credentials vault (Playbook may pass them into the prompt) */
  needsCredentials: boolean;
  /** Optional cross-target validation after task parameters have been parsed. */
  validateTargetCount?(taskParams: z.infer<TaskParams>, count: number): void;
  /** Optional contextual validation after a response payload has been parsed. */
  validateResponse?(
    response: z.infer<ResponsePayload>,
    taskParams: z.infer<TaskParams>,
  ): void;
  /** Build the system prompt for the Outreach agent */
  buildOutreachPrompt(ctx: PlaybookContext): string;
  /** Optional: build the voicemail script (defaults to a generic one) */
  buildVoicemailScript?(ctx: Pick<PlaybookContext, 'user' | 'task'>): string | null;
  /** Summarize when all responses are in (or timeout hit) */
  summarize(input: {
    user: User;
    task: Task;
    taskParams: Record<string, unknown>;
    targets: Array<{ taskTarget: TaskTarget; target: Target; responses: ResponseRow[] }>;
  }): Promise<PlaybookSummary>;
}

export type AnyPlaybook = Playbook<ZodTypeAny, ZodTypeAny, ZodTypeAny>;
