import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '../db/client.js';
import { buildOrchestrator } from '../agents/orchestrator.js';
import { listPlaybookKinds } from '../playbooks/index.js';
import { MetricsCollector, deriveTurnMetrics, type MetricEvent } from './metrics.js';
import { CascadedVoiceBrain } from './CascadedVoiceBrain.js';
import { RealtimeVoiceBrain } from './RealtimeVoiceBrain.js';
import { getLlmProvider, getSttProvider, getTtsProvider } from './providers/registry.js';
import { fixturePath, loadScenario } from './scenarios.js';
import type { ArmConfig, ExperimentManifest, RunPaths, VoiceBrain } from './types.js';

export interface ReplayOptions {
  fixturesRoot: string;
  runsRoot: string;
  manifest: ExperimentManifest;
  runId?: string;
}

export async function createRunPaths(runsRoot: string, runId: string): Promise<RunPaths> {
  const rootDir = path.join(runsRoot, runId);
  await mkdir(rootDir, { recursive: true });
  return {
    rootDir,
    jsonlPath: path.join(rootDir, 'turns.jsonl'),
    reportMarkdownPath: path.join(rootDir, 'report.md'),
    dashboardHtmlPath: path.join(rootDir, 'dashboard.html'),
  };
}

export async function runReplay(options: ReplayOptions): Promise<{ runId: string; paths: RunPaths }> {
  const run = options.runId
    ? await prisma.experimentRun.update({
        where: { id: options.runId },
        data: {
          name: options.manifest.name,
          mode: options.manifest.mode,
          manifest: JSON.stringify(options.manifest, null, 2),
          completedAt: null,
        },
      })
    : await prisma.experimentRun.create({
        data: {
          name: options.manifest.name,
          mode: options.manifest.mode,
          manifest: JSON.stringify(options.manifest, null, 2),
        },
      });
  const paths = await createRunPaths(options.runsRoot, run.id);

  for (const cell of options.manifest.matrix) {
    const arm = options.manifest.arms.find((candidate) => candidate.id === cell.arm);
    if (!arm) continue;
    if (arm.architecture === 'browser-webrtc' || arm.architecture === 'vendor-e2e') continue;

    const scenario = await loadScenario(options.fixturesRoot, cell.scenario);
    const turns = scenario.turns ?? [];
    for (let turnIndex = 0; turnIndex < turns.length; turnIndex += 1) {
      const turn = turns[turnIndex];
      if (!turn) continue;
      const audioPath = fixturePath(options.fixturesRoot, scenario.name, turn.file);
      if (!(await exists(audioPath))) continue;
      const audio = await readFile(audioPath);

      for (let sampleIndex = 0; sampleIndex < options.manifest.sampleSize + 1; sampleIndex += 1) {
        const collected: MetricEvent[] = [];
        const outChunks: Buffer[] = [];
        const collector = new MetricsCollector();
        const brain = buildBrain(arm, {
          onMetric: (ev) => collected.push(ev),
          onAudioOut: (chunk) => outChunks.push(chunk),
          onTranscriptDelta: () => {},
        });
        await brain.connect();
        brain.pushAudio(audio);
        brain.commitAudio?.();
        await waitForAudio(outChunks);
        brain.close();

        if (sampleIndex === 0) continue;

        const events = collected.length > 0 ? collected : collector.all();
        const metrics = deriveTurnMetrics(events);
        const agentAudioPath = path.join(
          paths.rootDir,
          `${scenario.name}_${arm.id}_turn_${turnIndex}_sample_${sampleIndex}.pcm`,
        );
        if (outChunks.length > 0) await writeFile(agentAudioPath, Buffer.concat(outChunks));

        const row = {
          runId: run.id,
          scenario: scenario.name,
          arm: arm.id,
          turnIndex,
          sampleIndex,
          path: arm.path,
          events,
          metrics,
          audioPath: outChunks.length > 0 ? agentAudioPath : null,
        };
        await prisma.experimentTurnMetric.create({
          data: {
            runId: run.id,
            scenario: scenario.name,
            arm: arm.id,
            turnIndex,
            sampleIndex,
            path: arm.path,
            events: JSON.stringify(events),
            metrics: JSON.stringify(metrics),
            audioPath: row.audioPath,
          },
        });
        await writeFile(paths.jsonlPath, `${JSON.stringify(row)}\n`, { flag: 'a' });
      }
    }
  }

  await prisma.experimentRun.update({
    where: { id: run.id },
    data: { completedAt: new Date() },
  });
  return { runId: run.id, paths };
}

function buildBrain(
  arm: ArmConfig,
  callbacks: {
    onMetric(ev: MetricEvent): void;
    onAudioOut(chunk: Buffer): void;
    onTranscriptDelta(role: 'user' | 'agent', text: string): void;
  },
): VoiceBrain {
  const agent = buildOrchestrator({ userName: 'Experiment User', availableTaskKinds: listPlaybookKinds() });
  if (arm.architecture === 'cascaded') {
    if (!arm.stt || !arm.llm || !arm.tts) throw new Error(`Cascaded arm missing providers: ${arm.id}`);
    return new CascadedVoiceBrain({
      agent,
      stt: getSttProvider(arm.stt),
      llm: getLlmProvider(arm.llm),
      tts: getTtsProvider(arm.tts),
      callbacks,
    });
  }
  return new RealtimeVoiceBrain({
    agent,
    toolContext: { userId: 'experiment' },
    callbacks,
  });
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function waitForAudio(chunks: readonly Buffer[], timeoutMs = 20_000): Promise<void> {
  const started = Date.now();
  while (chunks.length === 0 && Date.now() - started < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}
