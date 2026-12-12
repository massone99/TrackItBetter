import type { VbtRep } from '../types';
import type { GroundTruthRep } from './syntheticGenerator';

export interface BenchmarkMetrics {
  truePositives: number;
  falsePositives: number;
  falseNegatives: number;
  precision: number;
  recall: number;
  meanConStartErrMs: number;
  meanConEndErrMs: number;
  p95TimingErrMs: number;
  mcvMaeMs: number;
  mcvRmseMs: number;
  mcvBiasMs: number;
  mcvLoaLowMs: number;
  mcvLoaHighMs: number;
  peakVelMaeMs: number;
}

export function evaluateBenchmark(
  predicted: readonly VbtRep[],
  truth: readonly GroundTruthRep[],
  matchToleranceMs = 350,
): BenchmarkMetrics {
  const usedPred = new Set<number>();
  const matches: { pred: VbtRep; gt: GroundTruthRep }[] = [];

  for (const gt of truth) {
    let bestIdx = -1;
    let bestScore = Infinity;
    for (let i = 0; i < predicted.length; i += 1) {
      if (usedPred.has(i)) continue;
      const p = predicted[i];
      const err =
        (Math.abs(p.concentricStartMs - gt.concentricStartMs) +
          Math.abs(p.concentricEndMs - gt.concentricEndMs)) /
        2;
      if (err <= matchToleranceMs && err < bestScore) {
        bestScore = err;
        bestIdx = i;
      }
    }
    if (bestIdx !== -1) {
      usedPred.add(bestIdx);
      matches.push({ pred: predicted[bestIdx], gt });
    }
  }

  const tp = matches.length;
  const fp = predicted.length - tp;
  const fn = truth.length - tp;
  const precision = tp + fp > 0 ? tp / (tp + fp) : 1;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 1;

  if (tp === 0) {
    return {
      truePositives: 0,
      falsePositives: fp,
      falseNegatives: fn,
      precision,
      recall,
      meanConStartErrMs: Infinity,
      meanConEndErrMs: Infinity,
      p95TimingErrMs: Infinity,
      mcvMaeMs: Infinity,
      mcvRmseMs: Infinity,
      mcvBiasMs: 0,
      mcvLoaLowMs: 0,
      mcvLoaHighMs: 0,
      peakVelMaeMs: Infinity,
    };
  }

  const startErrs = matches.map((m) => Math.abs(m.pred.concentricStartMs - m.gt.concentricStartMs));
  const endErrs = matches.map((m) => Math.abs(m.pred.concentricEndMs - m.gt.concentricEndMs));
  const allTiming = [...startErrs, ...endErrs].sort((a, b) => a - b);
  const p95TimingErrMs = allTiming[Math.min(allTiming.length - 1, Math.floor(allTiming.length * 0.95))];

  const velDiffs = matches.map((m) => (m.pred.meanConcentricVelocityMs ?? 0) - m.gt.meanConcentricVelocityMs);
  const absVelDiffs = velDiffs.map(Math.abs);
  const mcvMaeMs = absVelDiffs.reduce((s, v) => s + v, 0) / tp;
  const mcvRmseMs = Math.sqrt(velDiffs.reduce((s, v) => s + v * v, 0) / tp);
  const mcvBiasMs = velDiffs.reduce((s, v) => s + v, 0) / tp;
  const variance = tp > 1 ? velDiffs.reduce((s, v) => s + (v - mcvBiasMs) ** 2, 0) / (tp - 1) : 0;
  const sd = Math.sqrt(variance);
  const peakVelMaeMs =
    matches.reduce((s, m) => s + Math.abs((m.pred.peakConcentricVelocityMs ?? 0) - m.gt.peakConcentricVelocityMs), 0) /
    tp;

  return {
    truePositives: tp,
    falsePositives: fp,
    falseNegatives: fn,
    precision,
    recall,
    meanConStartErrMs: startErrs.reduce((s, v) => s + v, 0) / tp,
    meanConEndErrMs: endErrs.reduce((s, v) => s + v, 0) / tp,
    p95TimingErrMs,
    mcvMaeMs,
    mcvRmseMs,
    mcvBiasMs,
    mcvLoaLowMs: mcvBiasMs - 1.96 * sd,
    mcvLoaHighMs: mcvBiasMs + 1.96 * sd,
    peakVelMaeMs,
  };
}
