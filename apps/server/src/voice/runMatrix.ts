import { runReplayExperiment } from './experimentService.js';

const sampleSize = Number.parseInt(process.env.EXPERIMENT_N ?? '20', 10);
const result = await runReplayExperiment({
  sampleSize: Number.isFinite(sampleSize) ? sampleSize : 20,
});
console.log(JSON.stringify(result, null, 2));
