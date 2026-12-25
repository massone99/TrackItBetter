import type { VbtExerciseConfig, VbtRep } from './types';

export type VbtEffortZone =
  | 'speed_power'
  | 'strength_explosive'
  | 'strength_hypertrophy'
  | 'high_fatigue';

export interface VbtClusterGroupSummary {
  clusterIndex: number;
  repIndices: number[];
  meanVelocityMs: number | null;
  meanVelocityNorm: number;
  velocityLossPct: number;
  restBeforeSec: number | null;
}

export interface VbtSetInterpretation {
  countedRepCount: number;
  strictRepCount: number;
  partialRepCount: number;
  failedRepCount: number;
  excludedRepCount: number;
  includePartials: boolean;
  isMetric: boolean;
  meanVelocityMs: number | null;
  meanVelocityNorm: number | null;
  peakVelocityMs: number | null;
  peakVelocityNorm: number | null;
  fastestRepIndex: number | null;
  slowestRepIndex: number | null;
  velocityLossPct: number | null;
  effortZone: VbtEffortZone | null;
  meanRomM: number | null;
  minRomPct: number | null;
  maxRomPct: number | null;
  romDropDetected: boolean;
  exceededLossThreshold: boolean;
  clusters: VbtClusterGroupSummary[];
  /** Concise diagnostic keys for localized coaching bullets. */
  insightKeys: (
    | 'zone_speed_power'
    | 'zone_strength_explosive'
    | 'zone_strength_hypertrophy'
    | 'zone_high_fatigue'
    | 'rom_drop_late'
    | 'partials_present'
    | 'loss_threshold_reached'
    | 'cluster_recovery_good'
  )[];
}

export function classifyEffortZone(velocityLossPct: number): VbtEffortZone {
  if (velocityLossPct < 10) return 'speed_power';
  if (velocityLossPct < 20) return 'strength_explosive';
  if (velocityLossPct < 30) return 'strength_hypertrophy';
  return 'high_fatigue';
}

/**
 * Computes actionable, plain-language VBT set interpretation from rep kinematics,
 * with a toggle to include or exclude partial reps from set averages and velocity loss.
 */
export function interpretVbtSet(
  reps: readonly VbtRep[],
  config: Pick<VbtExerciseConfig, 'velocityLossThresholdPct' | 'minRomRatio'>,
  options?: { includePartials?: boolean; isMetric?: boolean },
): VbtSetInterpretation {
  const activeReps = reps.filter((r) => !r.excluded);
  const excludedRepCount = reps.length - activeReps.length;
  const includePartials = options?.includePartials ?? false;
  const isMetric = options?.isMetric ?? activeReps.some((r) => r.meanConcentricVelocityMs !== null);

  const strictReps = activeReps.filter((r) => r.classification === 'strict_full_rom');
  const partialReps = activeReps.filter((r) => r.classification === 'partial_rom');
  const failedReps = activeReps.filter((r) => r.classification === 'failed');

  const pool = includePartials
    ? activeReps.filter((r) => r.classification !== 'failed')
    : strictReps.length > 0
      ? strictReps
      : activeReps.filter((r) => r.classification !== 'failed');

  let fastestRep: VbtRep | null = null;
  let slowestRep: VbtRep | null = null;
  for (const r of pool) {
    const cur = isMetric && r.meanConcentricVelocityMs !== null ? r.meanConcentricVelocityMs : r.meanConcentricVelocityNorm;
    const fast = fastestRep
      ? isMetric && fastestRep.meanConcentricVelocityMs !== null
        ? fastestRep.meanConcentricVelocityMs
        : fastestRep.meanConcentricVelocityNorm
      : -Infinity;
    const slow = slowestRep
      ? isMetric && slowestRep.meanConcentricVelocityMs !== null
        ? slowestRep.meanConcentricVelocityMs
        : slowestRep.meanConcentricVelocityNorm
      : Infinity;
    if (cur > fast) fastestRep = r;
    if (cur < slow) slowestRep = r;
  }

  const metricVels = pool.map((r) => r.meanConcentricVelocityMs).filter((v): v is number => v !== null);
  const peakMetricVels = pool.map((r) => r.peakConcentricVelocityMs).filter((v): v is number => v !== null);
  const normVels = pool.map((r) => r.meanConcentricVelocityNorm);
  const peakNormVels = pool.map((r) => r.peakConcentricVelocityNorm);

  const meanVelocityMs = metricVels.length ? metricVels.reduce((a, b) => a + b, 0) / metricVels.length : null;
  const peakVelocityMs = peakMetricVels.length ? Math.max(...peakMetricVels) : null;
  const meanVelocityNorm = normVels.length ? normVels.reduce((a, b) => a + b, 0) / normVels.length : null;
  const peakVelocityNorm = peakNormVels.length ? Math.max(...peakNormVels) : null;

  const fastVal = fastestRep
    ? isMetric && fastestRep.meanConcentricVelocityMs !== null
      ? fastestRep.meanConcentricVelocityMs
      : fastestRep.meanConcentricVelocityNorm
    : 0;
  const lastRep = pool.at(-1) ?? null;
  const lastVal = lastRep
    ? isMetric && lastRep.meanConcentricVelocityMs !== null
      ? lastRep.meanConcentricVelocityMs
      : lastRep.meanConcentricVelocityNorm
    : 0;
  const velocityLossPct =
    pool.length === 0
      ? null
      : fastVal > 0 && pool.length >= 2
        ? Math.max(0, 100 * (1 - lastVal / fastVal))
        : 0;

  const romMs = pool.map((r) => r.verticalDisplacementM).filter((v): v is number => v !== null);
  const meanRomM = romMs.length ? romMs.reduce((a, b) => a + b, 0) / romMs.length : null;

  const allRomPcts = activeReps
    .filter((r) => r.classification !== 'failed')
    .map((r) => r.romPctOfReference ?? Math.round(r.romNormalized * 100));
  const minRomPct = allRomPcts.length ? Math.min(...allRomPcts) : null;
  const maxRomPct = allRomPcts.length ? Math.max(...allRomPcts) : null;
  const romDropDetected =
    allRomPcts.length >= 2 &&
    minRomPct !== null &&
    minRomPct < Math.round(config.minRomRatio * 100);

  const effortZone = velocityLossPct !== null ? classifyEffortZone(velocityLossPct) : null;
  const exceededLossThreshold = velocityLossPct !== null && velocityLossPct >= config.velocityLossThresholdPct;

  // Group non-excluded reps by clusterIndex when cluster pauses are present.
  const clusterMap = new Map<number, VbtRep[]>();
  for (const r of activeReps) {
    const cid = r.clusterIndex ?? 1;
    const arr = clusterMap.get(cid) ?? [];
    arr.push(r);
    clusterMap.set(cid, arr);
  }
  const clusters: VbtClusterGroupSummary[] = [];
  if (clusterMap.size > 1) {
    const sortedKeys = [...clusterMap.keys()].sort((a, b) => a - b);
    let prevEndMs: number | null = null;
    for (const cid of sortedKeys) {
      const group = clusterMap.get(cid) ?? [];
      const firstStart = group[0]?.startMs ?? null;
      const restBeforeSec =
        prevEndMs !== null && firstStart !== null ? Math.max(0, (firstStart - prevEndMs) / 1000) : null;
      const gMetric = group.map((r) => r.meanConcentricVelocityMs).filter((v): v is number => v !== null);
      const gMeanMs = gMetric.length ? gMetric.reduce((a, b) => a + b, 0) / gMetric.length : null;
      const gMeanNorm = group.length ? group.reduce((a, b) => a + b.meanConcentricVelocityNorm, 0) / group.length : 0;
      const gFast = group.reduce(
        (m, r) => Math.max(m, isMetric && r.meanConcentricVelocityMs !== null ? r.meanConcentricVelocityMs : r.meanConcentricVelocityNorm),
        0,
      );
      const gLast = group.at(-1);
      const gLastV = gLast
        ? isMetric && gLast.meanConcentricVelocityMs !== null
          ? gLast.meanConcentricVelocityMs
          : gLast.meanConcentricVelocityNorm
        : 0;
      const gLoss = gFast > 0 && group.length >= 2 ? Math.max(0, 100 * (1 - gLastV / gFast)) : 0;
      clusters.push({
        clusterIndex: cid,
        repIndices: group.map((r) => r.repIndex),
        meanVelocityMs: gMeanMs,
        meanVelocityNorm: gMeanNorm,
        velocityLossPct: gLoss,
        restBeforeSec,
      });
      prevEndMs = group.at(-1)?.endMs ?? prevEndMs;
    }
  }

  const insightKeys: VbtSetInterpretation['insightKeys'] = effortZone ? [`zone_${effortZone}`] : [];
  if (exceededLossThreshold) insightKeys.push('loss_threshold_reached');
  if (romDropDetected) insightKeys.push('rom_drop_late');
  if (partialReps.length > 0) insightKeys.push('partials_present');
  if (clusters.length > 1 && velocityLossPct !== null && velocityLossPct < 15) insightKeys.push('cluster_recovery_good');

  return {
    countedRepCount: pool.length,
    strictRepCount: strictReps.length,
    partialRepCount: partialReps.length,
    failedRepCount: failedReps.length,
    excludedRepCount,
    includePartials,
    isMetric,
    meanVelocityMs,
    meanVelocityNorm,
    peakVelocityMs,
    peakVelocityNorm,
    fastestRepIndex: fastestRep?.repIndex ?? null,
    slowestRepIndex: slowestRep?.repIndex ?? null,
    velocityLossPct,
    effortZone,
    meanRomM,
    minRomPct,
    maxRomPct,
    romDropDetected,
    exceededLossThreshold,
    clusters,
    insightKeys,
  };
}
