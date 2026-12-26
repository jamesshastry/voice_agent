import type { FastifyPluginAsync } from 'fastify';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { prisma } from '../db/client.js';
import { createReplayExperiment, executeReplayExperiment } from '../voice/experimentService.js';
import { listDecisionTemplates } from '../voice/decisionCatalog.js';

const voteSchema = z.object({
  scenario: z.string(),
  turnIndex: z.number().int().nonnegative(),
  armA: z.string(),
  armB: z.string(),
  winner: z.enum(['A', 'B', 'tie']),
});

const startRunSchema = z.object({
  name: z.string().min(1).optional(),
  sampleSize: z.number().int().min(1).max(50).optional(),
  scenarios: z.array(z.string()).min(1).optional(),
  arms: z.array(z.string()).min(1).optional(),
  decisionTemplateId: z.string().min(1).optional(),
});

export const experimentRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/experiments/decisions', async () => listDecisionTemplates());

  app.post('/api/experiments/runs', async (req, reply) => {
    const body = startRunSchema.parse(req.body ?? {});
    const started = await createReplayExperiment(body);

    // A serverless host can freeze after the response, so replay finishes
    // inside the request there. Locally it keeps running in the background.
    if (process.env.VERCEL) {
      await executeReplayExperiment(started.runId, started.manifest).catch((err) => {
        req.log.error({ err, runId: started.runId }, 'experiment replay failed');
      });
    } else {
      void executeReplayExperiment(started.runId, started.manifest).catch((err) => {
        req.log.error({ err, runId: started.runId }, 'experiment replay failed');
      });
    }

    const run = await prisma.experimentRun.findUniqueOrThrow({ where: { id: started.runId } });
    return reply.status(202).send(run);
  });

  app.get('/api/experiments/runs', async () =>
    prisma.experimentRun.findMany({
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { turns: true, votes: true } } },
      take: 50,
    }),
  );

  app.get('/api/experiments/runs/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const run = await prisma.experimentRun.findUnique({
      where: { id },
      include: { turns: true, votes: true },
    });
    if (!run) return reply.status(404).send({ error: 'not_found' });
    return run;
  });

  app.get('/api/experiments/runs/:id/turns/:turnId/audio', async (req, reply) => {
    const { id, turnId } = req.params as { id: string; turnId: string };
    const turn = await prisma.experimentTurnMetric.findFirst({
      where: { id: turnId, runId: id },
    });
    if (!turn?.audioPath) return reply.status(404).send({ error: 'audio_not_found' });
    try {
      const audio = await readFile(turn.audioPath);
      return reply.type('audio/wav').send(audio);
    } catch {
      return reply.status(404).send({ error: 'audio_not_found' });
    }
  });

  app.get('/api/experiments/runs/:id/export', async (req, reply) => {
    const { id } = req.params as { id: string };
    const run = await prisma.experimentRun.findUnique({ where: { id }, include: { turns: true, votes: true } });
    if (!run) return reply.status(404).send({ error: 'not_found' });
    const { markdownReport } = await import('../voice/report.js');
    let manifest = {};
    try { manifest = JSON.parse(run.manifest); } catch { manifest = {}; }
    const report = markdownReport(run.name, run.turns.map((t) => ({ scenario: t.scenario, arm: t.arm, path: t.path, metrics: JSON.parse(t.metrics), audioPath: null })), manifest as any, (manifest as any).statsSeed ?? 1);
    const body = `${report}\n## Votes\n\n${run.votes.length} blind votes.\n\n## Manifest\n\n\`\`\`json\n${JSON.stringify(manifest, null, 2)}\n\`\`\`\n`;
    return reply.type('text/markdown').header('content-disposition', `attachment; filename="experiment-${id}.md"`).send(body);
  });

  app.post('/api/experiments/runs/:id/votes', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = voteSchema.parse(req.body);
    const run = await prisma.experimentRun.findUnique({ where: { id } });
    if (!run) return reply.status(404).send({ error: 'not_found' });
    const vote = await prisma.listeningVote.create({
      data: {
        runId: id,
        scenario: body.scenario,
        turnIndex: body.turnIndex,
        armA: body.armA,
        armB: body.armB,
        winner: body.winner,
      },
    });
    return reply.status(201).send(vote);
  });
};
