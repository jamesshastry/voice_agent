/**
 * An Agent is a persona — name, voice, system prompt, and the tools it's allowed to call.
 *
 * Some agents are static (Orchestrator). Others are constructed per-call from
 * a Playbook (Outreach). Both implement this interface.
 */

export interface AgentDef {
  name: string;
  /** OpenAI Realtime voice e.g. "marin" */
  voice: string;
  /** Tool names from src/tools/ that this agent may call */
  tools: readonly string[];
  /** Built fresh per session; receives any contextual data the caller has */
  buildSystemPrompt(ctx?: unknown): string;
}
