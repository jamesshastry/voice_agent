import type { FastifyPluginAsync } from 'fastify';
import { requireUser } from './_helpers.js';
import { buildOrchestrator } from '../agents/orchestrator.js';
import { listPlaybookKinds } from '../playbooks/index.js';
import { createEphemeralRealtimeSession } from '../integrations/openai.js';
import { getToolsByName } from '../tools/index.js';

export const sessionRoutes: FastifyPluginAsync = async (app) => {
  /**
   * Mint an ephemeral OpenAI Realtime session for the browser.
   * The browser uses the returned client_secret to connect via WebRTC
   * directly to OpenAI — server is not in the audio path.
   */
  app.post('/api/sessions/orchestrator', async () => {
    const user = await requireUser();
    const agent = buildOrchestrator({
      userName: user.name,
      availableTaskKinds: listPlaybookKinds(),
    });
    const tools = getToolsByName(agent.tools).map((t) => ({
      name: t.name,
      description: t.description,
      parameters: t.parameters ?? { type: 'object', additionalProperties: true },
    }));
    const session = await createEphemeralRealtimeSession({
      systemPrompt: agent.buildSystemPrompt(),
      voice: agent.voice,
      tools,
    });
    return { session, agent: { name: agent.name, tools: agent.tools } };
  });
};
