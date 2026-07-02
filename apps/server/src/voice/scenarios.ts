import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { ScenarioManifest } from './types.js';

export async function loadScenario(
  fixturesRoot: string,
  name: string,
): Promise<ScenarioManifest> {
  const filePath = path.join(fixturesRoot, 'scenarios', name, 'scenario.json');
  return JSON.parse(await readFile(filePath, 'utf8')) as ScenarioManifest;
}

export function fixturePath(fixturesRoot: string, scenario: string, file: string): string {
  return path.join(fixturesRoot, 'scenarios', scenario, file);
}
