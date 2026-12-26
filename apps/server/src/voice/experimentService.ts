import path from 'node:path';
import { prisma } from '../db/client.js';
import { config } from '../config.js';
import { DEFAULT_ANCHOR_SCENARIOS, DEFAULT_ARMS } from './arms.js';
import { getDecisionTemplate } from './decisionCatalog.js';
import { runReplay } from './replay.js';
import { generateReports } from './report.js';
import type { ExperimentManifest } from './types.js';

export interface StartReplayExperimentInput {
  name?: string;
  sampleSize?: number;
  scenarios?: string[];
  arms?: string[];
  decisionTemplateId?: string;
}

export interface StartedExperiment {
  runId: string;
  manifest: ExperimentManifest;
}

export function buildReplayManifest(input: StartReplayExperimentInput = {}): ExperimentManifest {
  const decision = input.decisionTemplateId ? getDecisionTemplate(input.decisionTemplateId) : null;
  if (decision && decision.status !== 'executable') {
    throw new Error(`Decision template is not executable yet: ${decision.title}`);
  }

  const requestedArms = input.arms ?? decision?.defaultArms;
  const requestedScenarios = input.scenarios ?? decision?.defaultScenarios;
  const selectedArms = DEFAULT_ARMS.filter((arm) => !requestedArms || requestedArms.includes(arm.id))
    .filter(isArmConfigured);
  const selectedScenarios = requestedScenarios ?? [...DEFAULT_ANCHOR_SCENARIOS];
  if (selectedArms.length === 0) {
    throw new Error('No configured replay arms are available for the selected experiment.');
  }
  if (selectedScenarios.length === 0) {
    throw new Error('At least one replay scenario is required.');
  }

  return {
    name: input.name?.trim() || `voice-experiment-${new Date().toISOString()}`,
    mode: 'replay',
    sampleSize: input.sampleSize ?? decision?.recommendedSampleSize ?? 20,
    statsSeed: Date.now(),
    decision: decision
      ? {
          templateId: decision.id,
          level: decision.level,
          question: decision.question,
          trustedMetrics: decision.trustedMetrics,
          ignoredMetrics: decision.ignoredMetrics,
          reportGuidance: decision.reportGuidance,
        }
      : undefined,
    arms: selectedArms,
    scenarios: selectedScenarios,
    matrix: selectedArms.flatMap((arm) =>
      selectedScenarios.map((scenario) => ({ arm: arm.id, scenario })),
    ),
  };
}

export async function createReplayExperiment(
  input: StartReplayExperimentInput = {},
): Promise<StartedExperiment> {
  const manifest = buildReplayManifest(input);
  const run = await prisma.experimentRun.create({
    data: {
      name: manifest.name,
      mode: manifest.mode,
      status: 'PENDING',
      manifest: JSON.stringify(manifest, null, 2),
    },
  });
  return { runId: run.id, manifest };
}

export async function executeReplayExperiment(
  runId: string,
  manifest: ExperimentManifest,
): Promise<{ runId: string; rootDir: string; reportMarkdownPath: string; dashboardHtmlPath: string }> {
  const projectRoot = getProjectRoot();
  try {
    const result = await runReplay({
      runId,
      fixturesRoot: path.join(projectRoot, 'fixtures'),
      runsRoot: process.env.VERCEL ? '/tmp/voice-agent-runs' : path.join(projectRoot, 'runs'),
      manifest,
    });
    await generateReports(result.runId, {
      markdownPath: result.paths.reportMarkdownPath,
      htmlPath: result.paths.dashboardHtmlPath,
    });
    return {
      runId: result.runId,
      rootDir: result.paths.rootDir,
      reportMarkdownPath: result.paths.reportMarkdownPath,
      dashboardHtmlPath: result.paths.dashboardHtmlPath,
    };
  } catch (err) {
    await prisma.experimentRun.update({
      where: { id: runId },
      data: {
        status: 'FAILED',
        error: err instanceof Error ? err.message : String(err),
        completedAt: new Date(),
      },
    });
    throw err;
  }
}

export async function runReplayExperiment(
  input: StartReplayExperimentInput = {},
): Promise<{ runId: string; rootDir: string; reportMarkdownPath: string; dashboardHtmlPath: string }> {
  const started = await createReplayExperiment(input);
  return executeReplayExperiment(started.runId, started.manifest);
}

function isArmConfigured(arm: { architecture?: string; stt?: string; llm?: string; tts?: string }): boolean {
  if (arm.architecture === 'browser-webrtc' || arm.architecture === 'vendor-e2e') return false;
  if (arm.stt?.startsWith('deepgram') && !config.DEEPGRAM_API_KEY) return false;
  if (arm.tts?.startsWith('elevenlabs') && (!(config.ELEVENLABS_API_KEY || config.ELEVEN_API_KEY) || !config.ELEVENLABS_VOICE_ID)) {
    return false;
  }
  if (arm.llm?.startsWith('anthropic') && !config.ANTHROPIC_API_KEY) return false;
  return true;
}

function getProjectRoot(): string {
  return process.cwd().endsWith('/apps/server')
    ? path.resolve(process.cwd(), '../..')
    : process.cwd();
}
