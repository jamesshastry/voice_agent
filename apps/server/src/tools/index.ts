import type { AnyToolDef } from './types.js';
import { recordResponse } from './record_response.js';
import { markUnavailable } from './mark_unavailable.js';
import { endCall } from './end_call.js';
import { sendDtmf } from './send_dtmf.js';
import { proposeTask } from './propose_task.js';
import { listTargets } from './list_targets.js';
import { getTaskStatus } from './get_task_status.js';
import { cancelTask } from './cancel_task.js';
import { createTask } from './create_task.js';

const REGISTRY = new Map<string, AnyToolDef>();

function register(tool: AnyToolDef): void {
  if (REGISTRY.has(tool.name)) throw new Error(`Tool already registered: ${tool.name}`);
  REGISTRY.set(tool.name, tool);
}

register(recordResponse);
register(markUnavailable);
register(endCall);
register(sendDtmf);
register(proposeTask);
register(listTargets);
register(getTaskStatus);
register(cancelTask);
register(createTask);

export function getTool(name: string): AnyToolDef {
  const tool = REGISTRY.get(name);
  if (!tool) throw new Error(`Unknown tool: ${name}`);
  return tool;
}

export function listTools(): readonly string[] {
  return Array.from(REGISTRY.keys());
}

export function getToolsByName(names: readonly string[]): readonly AnyToolDef[] {
  return names.map((n) => getTool(n));
}
