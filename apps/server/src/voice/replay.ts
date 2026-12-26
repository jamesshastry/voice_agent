import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { prisma } from '../db/client.js';
import { buildOrchestrator } from '../agents/orchestrator.js';
import { listPlaybookKinds } from '../playbooks/index.js';
import { deriveTurnMetrics, type MetricEvent } from './metrics.js';
import { CascadedVoiceBrain } from './CascadedVoiceBrain.js';
import { RealtimeVoiceBrain } from './RealtimeVoiceBrain.js';
import { getLlmProvider, getSttProvider, getTtsProvider } from './providers/registry.js';
import { fixturePath, loadScenario } from './scenarios.js';
import type { ArmConfig, ExperimentManifest, RunPaths, VoiceBrain } from './types.js';
import { clipWithStalls, evaluateScenario } from './evaluate.js';
import { failureProviders, type FailureProfile } from './failures.js';
import { decodeWavToPcm16Mono24k, encodePcm16MonoWav } from './wav.js';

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
  await validateReplayFixtures(options);
  const run = options.runId
    ? await prisma.experimentRun.update({
        where: { id: options.runId },
        data: {
          name: options.manifest.name,
          mode: options.manifest.mode,
          status: 'RUNNING',
          manifest: JSON.stringify(options.manifest, null, 2),
          error: null,
          startedAt: new Date(),
          completedAt: null,
        },
      })
    : await prisma.experimentRun.create({
        data: {
          name: options.manifest.name,
          mode: options.manifest.mode,
          status: 'RUNNING',
          manifest: JSON.stringify(options.manifest, null, 2),
          startedAt: new Date(),
        },
      });
  const paths = await createRunPaths(options.runsRoot, run.id);
  await prisma.experimentTurnMetric.deleteMany({ where: { runId: run.id } });
  await writeFile(paths.jsonlPath, '');

  for (const cell of options.manifest.matrix) {
    const arm = options.manifest.arms.find((candidate) => candidate.id === cell.arm);
    if (!arm) throw new Error(`Matrix references unknown arm: ${cell.arm}`);
    if (arm.architecture === 'browser-webrtc' || arm.architecture === 'vendor-e2e') {
      console.warn(`[experiment] skipping unsupported replay arm ${arm.id} (${arm.architecture})`);
      continue;
    }

    const scenario = await loadScenario(options.fixturesRoot, cell.scenario);
    const turns = scenario.turns ?? [];
    const brains=new Map<number,any>(); let current:any=null;
    for (let turnIndex = 0; turnIndex < turns.length; turnIndex += 1) {
      const turn = turns[turnIndex];
      if (!turn) throw new Error(`Missing turn ${turnIndex} in scenario ${scenario.name}`);
      const audioPath = fixturePath(options.fixturesRoot, scenario.name, turn.file);
      const audio = decodeWavToPcm16Mono24k(await readFile(audioPath));

      for (let sampleIndex = 0; sampleIndex < options.manifest.sampleSize + 1; sampleIndex += 1) {
        const collected: MetricEvent[] = [];
        const outChunks: Buffer[] = [];
        const timedChunks: Array<{at:number;audio:Buffer}> = [];
        let userTranscript=''; let agentTranscript=''; const tools:Array<{name:string;args:Record<string,unknown>}> = [];
        current={collected,outChunks,timedChunks,tools,get user(){return userTranscript},set user(v){userTranscript=v},get agent(){return agentTranscript},set agent(v){agentTranscript=v}};
        if (!brains.has(sampleIndex)) brains.set(sampleIndex, buildBrain(arm, {
          onMetric: (ev) => current.collected.push(ev),
          onAudioOut: (chunk) => { current.outChunks.push(chunk); current.timedChunks.push({at:Date.now(),audio:chunk}); },
          onTranscriptDelta: (role, text) => { if (role==='user') current.user += text; else current.agent += text; },
          onToolCalled: (name, args) => current.tools.push({name,args:(args??{}) as Record<string,unknown>}),
        }));
        const brain=brains.get(sampleIndex);
        // One clock for every arm: real-time frames, one second of silence,
        // and speech end anchored where the recording's speech ends.
        const startedAt = Date.now();
        const speechEndAt = startedAt + Math.round((audio.length / 2 / 24000) * 1000);
        try {
          if (turnIndex===0) await brain.connect();
          const padded = Buffer.concat([audio, Buffer.alloc(24000 * 2)]);
          for (let offset = 0; offset < padded.length; offset += 960) {
            brain.pushAudio(padded.subarray(offset, offset + 960));
            await new Promise((r) => setTimeout(r, 20));
          }
          if (arm.architecture === 'cascaded') await Promise.resolve(brain.commitAudio?.());
          if (turn.bargeIn) {
            const deadline=Date.now()+10000;
            while (!outChunks.length && Date.now()<deadline) await new Promise(r=>setTimeout(r,50));
            await new Promise(r=>setTimeout(r,turn.bargeIn!.offsetMs));
            collected.push({name:'user_barge_in_start',at:Date.now()});
            brain.pushAudio(audio);
            const before=timedChunks.length;
            await new Promise(r=>setTimeout(r,2000));
            collected.push({name:'agent_audio_stopped',at:timedChunks.at(-1)?.at ?? Date.now(),data:{chunksAfter:timedChunks.length-before}});
          } else await waitForOutputSettle(outChunks);
        } catch (err) {
          collected.push({ name: 'error', at: Date.now(), data: { message: String(err).slice(0, 300) } });
        }

        if (sampleIndex === 0) continue;

        const events = [
          { name: 'user_speech_end' as const, at: speechEndAt, data: { anchor: 'fixture-speech-end' } },
          ...collected.filter((e) => e.name !== 'user_speech_end'),
        ];
        const metrics = { ...deriveTurnMetrics(events), evaluation: evaluateScenario(turn.checks, {userTranscript,agentTranscript,tools,bargeInLatencyMs:deriveTurnMetrics(events).bargeInLatencyMs}), userTranscript, agentTranscript } as any;
        const agentAudioPath = path.join(
          paths.rootDir,
          `${scenario.name}_${arm.id}_turn_${turnIndex}_sample_${sampleIndex}.wav`,
        );
        if (outChunks.length > 0) {
          await writeFile(agentAudioPath, encodePcm16MonoWav(clipWithStalls(timedChunks)));
        }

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
    for (const brain of brains.values()) brain.close();
  }

  await prisma.experimentRun.update({
    where: { id: run.id },
    data: { status: 'COMPLETED', completedAt: new Date() },
  });
  return { runId: run.id, paths };
}

function buildBrain(
  arm: ArmConfig,
  callbacks: {
    onMetric(ev: MetricEvent): void;
    onAudioOut(chunk: Buffer): void;
    onTranscriptDelta(role: 'user' | 'agent', text: string): void;
    onToolCalled?(name:string,args:unknown): void;
  },
): VoiceBrain {
  const baseAgent = buildOrchestrator({ userName: 'Experiment User', availableTaskKinds: listPlaybookKinds() });
  const agent = {
    ...baseAgent,
    voice: arm.voice ?? baseAgent.voice,
  };
  if (arm.architecture === 'cascaded') {
    if (!arm.stt || !arm.llm || !arm.tts) throw new Error(`Cascaded arm missing providers: ${arm.id}`);
    const profile = (process.env.EXPERIMENT_FAILURE || 'none') as FailureProfile;
    const providers = failureProviders(profile, { stt: getSttProvider(arm.stt), llm: getLlmProvider(arm.llm), tts: getTtsProvider(arm.tts) });
    return new CascadedVoiceBrain({ agent, ...providers, callbacks });
  }
  return new RealtimeVoiceBrain({
    agent,
    vadSilenceMs: arm.vadSilenceMs,
    toolContext: { userId: 'experiment' },
    callbacks,
  });
}

async function validateReplayFixtures(options: ReplayOptions): Promise<void> {
  const missing: string[] = [];
  for (const scenarioName of options.manifest.scenarios) {
    const scenario = await loadScenario(options.fixturesRoot, scenarioName);
    const turns = scenario.turns ?? [];
    const brains=new Map<number,any>(); let current:any=null;
    if (turns.length === 0) {
      throw new Error(`Replay scenario ${scenario.name} has no turns.`);
    }
    for (const turn of turns) {
      const audioPath = fixturePath(options.fixturesRoot, scenario.name, turn.file);
      if (!(await exists(audioPath))) missing.push(audioPath);
    }
  }
  if (missing.length > 0) {
    throw new Error(
      [
        'Replay fixture audio is missing.',
        ...missing.map((file) => `- ${file}`),
        'Run npm run fixtures:generate -w apps/server, or add real fixture WAV files.',
      ].join('\n'),
    );
  }
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function waitForOutputSettle(
  chunks: readonly Buffer[],
  timeoutMs = 20_000,
  quietMs = 750,
): Promise<void> {
  const started = Date.now();
  let lastCount = chunks.length;
  let lastChangedAt = Date.now();
  while (Date.now() - started < timeoutMs) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    if (chunks.length !== lastCount) {
      lastCount = chunks.length;
      lastChangedAt = Date.now();
    }
    if (chunks.length > 0 && Date.now() - lastChangedAt >= quietMs) return;
  }
}
