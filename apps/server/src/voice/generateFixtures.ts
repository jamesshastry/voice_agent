import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fixturePath, loadScenario } from './scenarios.js';

const projectRoot = process.cwd().endsWith('/apps/server')
  ? path.resolve(process.cwd(), '../..')
  : process.cwd();
const fixturesRoot = path.join(projectRoot, 'fixtures');
const scenarios = process.argv.slice(2);
const selected = scenarios.length > 0 ? scenarios : await listScenarioNames();

for (const scenarioName of selected) {
  const scenario = await loadScenario(fixturesRoot, scenarioName);
  for (const turn of scenario.turns ?? []) {
    if (!turn.transcript?.trim()) {
      console.warn(`[fixtures] ${scenario.name}/${turn.file} has no transcript; skipping`);
      continue;
    }
    const outPath = fixturePath(fixturesRoot, scenario.name, turn.file);
    await synthesizeWithMacSay(turn.transcript, outPath);
    console.log(`[fixtures] wrote ${outPath}`);
  }
}

async function synthesizeWithMacSay(text: string, outPath: string): Promise<void> {
  const dir = await mkdtemp(path.join(tmpdir(), 'voice-agent-fixture-'));
  const aiffPath = path.join(dir, 'speech.aiff');
  try {
    await run('say', ['-o', aiffPath, text]);
    await run('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-i',
      aiffPath,
      '-ac',
      '1',
      '-ar',
      '24000',
      '-acodec',
      'pcm_s16le',
      outPath,
    ]);
    await readFile(outPath);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function run(command: string, args: readonly string[]): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(command, [...args], { stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} exited with code ${code ?? 'unknown'}`));
    });
  });
}

async function listScenarioNames(): Promise<string[]> {
  const entries = await readdir(path.join(fixturesRoot, 'scenarios'), { withFileTypes: true });
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
}
