import type { AgentDef } from './types.js';
import { config } from '../config.js';
import type { AnyPlaybook } from '../playbooks/types.js';
import type { PlaybookContext } from '../playbooks/types.js';

/**
 * The Outreach agent is constructed per-call from a Playbook.
 * The playbook owns the system prompt (built from task + target + user + credentials).
 * Available tools come from the playbook's outreachTools whitelist.
 */
export function buildOutreach(playbook: AnyPlaybook, ctx: PlaybookContext): AgentDef {
  return {
    name: `outreach:${playbook.kind}`,
    voice: config.OPENAI_REALTIME_VOICE,
    tools: playbook.outreachTools,
    buildSystemPrompt() {
      return playbook.buildOutreachPrompt(ctx);
    },
  };
}
