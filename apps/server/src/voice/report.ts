import { readFile, writeFile } from 'node:fs/promises';
import { prisma } from '../db/client.js';
import { hashSeed, pairwiseMedianDifference, percentile, summarizeDistribution } from './stats.js';
import { voiceUx } from './voiceUx.js';
import type { DerivedTurnMetrics } from './metrics.js';
import type { ExperimentManifest } from './types.js';

interface Row {
  scenario: string;
  arm: string;
  path: string;
  metrics: DerivedTurnMetrics;
  audioPath: string | null;
}

export async function generateReports(runId: string, output: { markdownPath: string; htmlPath: string }): Promise<void> {
  const run = await prisma.experimentRun.findUnique({
    where: { id: runId },
    include: { turns: true },
  });
  if (!run) throw new Error(`Experiment run not found: ${runId}`);

  const rows: Row[] = run.turns.map((turn) => ({
    scenario: turn.scenario,
    arm: turn.arm,
    path: turn.path,
    metrics: JSON.parse(turn.metrics) as DerivedTurnMetrics,
    audioPath: turn.audioPath,
  }));

  const manifest = safeParseManifest(run.manifest);
  await writeFile(output.markdownPath, markdownReport(run.name, rows, manifest, manifest.statsSeed ?? 1));
  await writeFile(output.htmlPath, htmlDashboard(run.name, rows, manifest.statsSeed ?? 1));
}

export function recommendationLines(rows: readonly Row[]): string[] {
  if (!rows.length) return ['', '## Recommendation', '', 'No finished turns yet, so there is nothing to recommend.'];
  const arms = [...new Set(rows.map((r) => r.arm))];
  const summary = arms.map((arm) => {
    const group = rows.filter((r) => r.arm === arm);
    const delays = group.map((r) => r.metrics.e2eLatencyMs).filter(isNumber).sort((a,b)=>a-b);
    return { arm, n: group.length, valid: delays.length, missing: group.length-delays.length, median: percentile(delays,0.5),
      errors: group.reduce((n,r)=>n+(r.metrics.errorCount??0),0),
      wins: [...new Set(group.map(r=>r.scenario))].filter((scenario) => {
        const rivals = rows.filter(r=>r.scenario===scenario);
        const best = Math.min(...rivals.map(r=>r.metrics.e2eLatencyMs ?? Infinity));
        return group.some(r=>r.scenario===scenario && r.metrics.e2eLatencyMs===best);
      }).length };
  }).sort((a,b)=>(a.median??Infinity)-(b.median??Infinity));
  const best = summary.find((a)=>a.median!==null);
  if (!best) return ['', '## Recommendation', '', 'No arm produced first audio, so there is nothing to recommend.'];
  const small = summary.some((a)=>a.valid < 5 || a.missing / Math.max(1,a.n) > 0.1 || a.errors > 0);
  return ['', '## Recommendation', '',
    small ? `Too early to choose. ${best.arm} was fastest among turns that produced audio, but an arm has too few valid turns, missing audio, or errors.` : `Use ${best.arm} for the next test. It had the fastest typical delay.`,
    '', ...summary.map((a)=>`- ${a.arm}: ${a.valid} of ${a.n} turns produced audio (${a.missing} missing), typical delay ${format(a.median)} ms, won ${a.wins} scene${a.wins===1?'':'s'}, ${a.errors} errors.`),
    '', ...summary.map((a)=>{ const u=voiceUx(rows.filter(r=>r.arm===a.arm).map(r=>r.metrics)); return `- ${a.arm} feel: score ${u.score ?? 'n/a'} (${u.weights}), dead air ${u.deadAirRate===null?'n/a':Math.round(u.deadAirRate*100)+'%'}, missed ${Math.round(u.missedResponseRate*100)}%, barge-in ${u.bargeIn}.`; }),
    '', 'Delay is not the whole decision. Check the listening votes before you buy anything, because a fast voice can still sound wrong.',
    '', 'Caveat: replay uses recorded turns on this machine and network. A live browser or phone path can rank differently.',
    '', 'Next experiment: repeat the same scenes on another day, then take the two best arms into live calls.'];
}

export function markdownReport(name: string, rows: readonly Row[], manifest: Partial<ExperimentManifest>, seed: number): string {
  const groups = groupRows(rows);
  const lines = [`# ${name}`];
  if (manifest.decision) {
    lines.push(
      '',
      '## Decision',
      '',
      `Question: ${manifest.decision.question}`,
      '',
      `Guidance: ${manifest.decision.reportGuidance}`,
      '',
      `Trusted metrics: ${manifest.decision.trustedMetrics.join(', ')}`,
      '',
      `Do not use this run for: ${manifest.decision.ignoredMetrics.join(', ')}`,
    );
  }
  lines.push(...recommendationLines(rows));
  lines.push('', '## Scenario Metrics', '', '| Scenario | Arm | Path | N | p50 E2E | p95 E2E | 95% CI median |', '|---|---|---:|---:|---:|---:|---|');
  for (const [key, group] of groups) {
    const [scenario, arm, path] = key.split('|');
    const summary = summarizeDistribution(
      group.map((row) => row.metrics.e2eLatencyMs).filter(isNumber),
      hashSeed(key, seed),
    );
    lines.push(
      `| ${scenario} | ${arm} | ${path} | ${summary.count} | ${format(summary.p50)} | ${format(summary.p95)} | ${summary.medianCi95 ? `${format(summary.medianCi95[0])} to ${format(summary.medianCi95[1])}` : 'n/a'} |`,
    );
  }

  const comparisonGroups = groupRowsByScenarioPath(rows);
  if (comparisonGroups.size > 0) {
    lines.push('', '## Pairwise E2E Median Differences', '');
    for (const [scope, scopedRows] of comparisonGroups) {
      const arms = [...new Set(scopedRows.map((row) => row.arm))];
      if (arms.length < 2) continue;
      lines.push(`### ${scope}`);
      for (let i = 0; i < arms.length; i += 1) {
        for (let j = i + 1; j < arms.length; j += 1) {
          const a = arms[i]!;
          const b = arms[j]!;
          const cmp = pairwiseMedianDifference(
            scopedRows.filter((row) => row.arm === a).map((row) => row.metrics.e2eLatencyMs).filter(isNumber),
            scopedRows.filter((row) => row.arm === b).map((row) => row.metrics.e2eLatencyMs).filter(isNumber),
            hashSeed(`${scope}|${a}|${b}`, seed),
          );
          lines.push(`- ${b} - ${a}: ${format(cmp.medianDiff)} ms, CI ${cmp.ci95 ? `${format(cmp.ci95[0])} to ${format(cmp.ci95[1])}` : 'n/a'}, significant=${cmp.significant}`);
        }
      }
    }
  }

  return `${lines.join('\n')}\n`;
}

function htmlDashboard(name: string, rows: readonly Row[], seed: number): string {
  const bodyRows = [...groupRows(rows)].map(([key, group]) => {
    const [scenario, arm, path] = key.split('|');
    const summary = summarizeDistribution(
      group.map((row) => row.metrics.e2eLatencyMs).filter(isNumber),
      hashSeed(key, seed),
    );
    return `<tr><td>${escapeHtml(scenario ?? '')}</td><td>${escapeHtml(arm ?? '')}</td><td><span class="badge">${escapeHtml(path ?? '')}</span></td><td>${summary.count}</td><td>${format(summary.p50)}</td><td>${format(summary.p95)}</td></tr>`;
  });
  const audio = rows
    .filter((row) => row.audioPath)
    .slice(0, 50)
    .map((row) => `<li>${escapeHtml(row.scenario)} / ${escapeHtml(row.arm)} <audio controls src="${escapeHtml(row.audioPath ?? '')}"></audio></li>`);
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${escapeHtml(name)}</title>
<style>body{font-family:Inter,system-ui,sans-serif;margin:32px;color:#17202a}table{border-collapse:collapse;width:100%;margin-top:20px}td,th{border-bottom:1px solid #d9e2ec;padding:10px;text-align:left}.badge{background:#e8f1ff;border:1px solid #b6cef5;border-radius:999px;padding:2px 8px}audio{width:280px}</style>
</head><body><h1>${escapeHtml(name)}</h1><table><thead><tr><th>Scenario</th><th>Arm</th><th>Path</th><th>N</th><th>p50 E2E</th><th>p95 E2E</th></tr></thead><tbody>${bodyRows.join('')}</tbody></table><h2>Listening Clips</h2><ul>${audio.join('')}</ul></body></html>`;
}

function groupRows(rows: readonly Row[]): Map<string, Row[]> {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const key = `${row.scenario}|${row.arm}|${row.path}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return groups;
}

function groupRowsByScenarioPath(rows: readonly Row[]): Map<string, Row[]> {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const key = `${row.scenario}|${row.path}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return groups;
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function format(value: number | null): string {
  return value === null ? 'n/a' : value.toFixed(1);
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
}

function safeParseManifest(value: string): Partial<ExperimentManifest> {
  try {
    return JSON.parse(value) as Partial<ExperimentManifest>;
  } catch {
    return {};
  }
}
