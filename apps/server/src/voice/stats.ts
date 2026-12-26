export interface DistributionSummary {
  count: number;
  p50: number | null;
  p95: number | null;
  mean: number | null;
  sd: number | null;
  medianCi95: [number, number] | null;
}

export function percentile(values: readonly number[], p: number): number | null {
  const sorted = [...values.filter(Number.isFinite)].sort((a: number, b: number) => a - b);
  if (sorted.length === 0) return null;
  const index = (sorted.length - 1) * p;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return sorted[lower] ?? null;
  const lowerValue = sorted[lower] ?? 0;
  const upperValue = sorted[upper] ?? lowerValue;
  return lowerValue + (upperValue - lowerValue) * (index - lower);
}

export function mean(values: readonly number[]): number | null {
  const finite = values.filter(Number.isFinite);
  if (finite.length === 0) return null;
  return finite.reduce((sum, value) => sum + value, 0) / finite.length;
}

export function standardDeviation(values: readonly number[]): number | null {
  const finite = values.filter(Number.isFinite);
  if (finite.length < 2) return null;
  const avg = mean(finite);
  if (avg === null) return null;
  const variance =
    finite.reduce((sum, value) => sum + (value - avg) ** 2, 0) / (finite.length - 1);
  return Math.sqrt(variance);
}

export function bootstrapMedianCi(
  values: readonly number[],
  iterations = 1000,
  confidence = 0.95,
  seed = 1,
): [number, number] | null {
  const finite = values.filter(Number.isFinite);
  if (finite.length < 5) return null;
  const random = seededRandom(seed);
  const medians: number[] = [];
  for (let i = 0; i < iterations; i += 1) {
    const sample: number[] = [];
    for (let j = 0; j < finite.length; j += 1) {
      sample.push(finite[Math.floor(random() * finite.length)] ?? finite[0]!);
    }
    const median = percentile(sample, 0.5);
    if (median !== null) medians.push(median);
  }
  const alpha = (1 - confidence) / 2;
  const lo = percentile(medians, alpha);
  const hi = percentile(medians, 1 - alpha);
  return lo === null || hi === null ? null : [lo, hi];
}

export function summarizeDistribution(values: readonly number[], seed = 1): DistributionSummary {
  const finite = values.filter(Number.isFinite);
  return {
    count: finite.length,
    p50: percentile(finite, 0.5),
    p95: percentile(finite, 0.95),
    mean: mean(finite),
    sd: standardDeviation(finite),
    medianCi95: bootstrapMedianCi(finite, 1000, 0.95, seed),
  };
}

export function pairwiseMedianDifference(
  a: readonly number[],
  b: readonly number[],
  seed = 1,
): { medianDiff: number | null; ci95: [number, number] | null; significant: boolean } {
  const finiteA = a.filter(Number.isFinite);
  const finiteB = b.filter(Number.isFinite);
  const medianA = percentile(finiteA, 0.5);
  const medianB = percentile(finiteB, 0.5);
  if (medianA === null || medianB === null || finiteA.length < 5 || finiteB.length < 5) {
    return { medianDiff: null, ci95: null, significant: false };
  }

  const diffs: number[] = [];
  const iterations = 1000;
  const random = seededRandom(seed);
  for (let i = 0; i < iterations; i += 1) {
    const sampleA = resample(finiteA, random);
    const sampleB = resample(finiteB, random);
    const diff = (percentile(sampleB, 0.5) ?? 0) - (percentile(sampleA, 0.5) ?? 0);
    diffs.push(diff);
  }
  const ci95 = [percentile(diffs, 0.025), percentile(diffs, 0.975)] as const;
  const ci = ci95[0] === null || ci95[1] === null ? null : ([ci95[0], ci95[1]] as [number, number]);
  return {
    medianDiff: medianB - medianA,
    ci95: ci,
    significant: ci ? ci[0] > 0 || ci[1] < 0 : false,
  };
}

function resample(values: readonly number[], random: () => number): number[] {
  return values.map(() => values[Math.floor(random() * values.length)] ?? values[0]!);
}

export function hashSeed(input: string, baseSeed = 1): number {
  let hash = baseSeed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = Math.imul(hash ^ input.charCodeAt(i), 16777619) >>> 0;
  }
  return hash || 1;
}

function seededRandom(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}
