import { runReplayExperiment } from './experimentService.js';

const sampleSize = Number.parseInt(process.env.EXPERIMENT_N ?? '20', 10);
const result = await runReplayExperiment({
  sampleSize: Number.isFinite(sampleSize) ? sampleSize : 20,
  decisionTemplateId: process.env.EXPERIMENT_DECISION || undefined,
  scenarios: parseCsv(process.env.EXPERIMENT_SCENARIOS),
  arms: parseCsv(process.env.EXPERIMENT_ARMS),
});
console.log(JSON.stringify(result, null, 2));

function parseCsv(value: string | undefined): string[] | undefined {
  const items = value?.split(',').map((item) => item.trim()).filter(Boolean) ?? [];
  return items.length > 0 ? items : undefined;
}
