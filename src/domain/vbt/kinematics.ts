import { pixelsToMeters } from './calibration';
import type { ExtractedFrameSignal } from './exercises';
import type { CandidateRepBoundary } from './segmentation/fsm';
import type { CalibrationResult, VbtRep } from './types';

function indexAtOrNearest(timestampsMs: readonly number[], targetMs: number): number {
  let best = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < timestampsMs.length; i += 1) {
    const diff = Math.abs(timestampsMs[i] - targetMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = i;
    }
  }
  return best;
}

/**
 * Computes deterministic repetition kinematics from smoothed displacement/velocity arrays
 * and spatial calibration.
 *
 * Strictly uses:
 * - `meanConcentricVelocity = verticalConcentricDisplacement / concentricDurationSec`
 * - `velocityLossPct = 100 * (1 - currentMCV / fastestValidMCV)`
 */
export function computeRepKinematics(
  candidates: readonly CandidateRepBoundary[],
  timestampsMs: readonly number[],
  upPx: readonly number[],
  xPx: readonly number[],
  velPxPerSec: readonly number[],
  signals: readonly ExtractedFrameSignal[],
  calibration: CalibrationResult,
  normScalePx: number,
): {
  reps: VbtRep[];
  fastestRepIndex: number | null;
  slowestRepIndex: number | null;
  fastestMeanVelocityMs: number | null;
  fastestMeanVelocityNorm: number | null;
  setVelocityLossPct: number | null;
} {
  const safeNormScale = Math.max(1, normScalePx);

  const partialReps: Omit<VbtRep, 'velocityLossPct'>[] = candidates.map((rep) => {
    const conStart = indexAtOrNearest(timestampsMs, rep.concentricStartMs);
    const conEnd = Math.max(conStart, indexAtOrNearest(timestampsMs, rep.concentricEndMs));
    const eccStart = indexAtOrNearest(timestampsMs, rep.eccentricStartMs);
    const eccEnd = Math.max(eccStart, indexAtOrNearest(timestampsMs, rep.eccentricEndMs));
    const lo = Math.min(conStart, eccStart);
    const hi = Math.max(conEnd, eccEnd);

    const conDurSec = Math.max(0.01, (timestampsMs[conEnd] - timestampsMs[conStart]) / 1000);
    const eccDurSec = Math.max(0.01, (timestampsMs[eccEnd] - timestampsMs[eccStart]) / 1000);
    const isoDurSec =
      rep.isometricPauseStartMs !== null && rep.isometricPauseEndMs !== null
        ? Math.max(0, (rep.isometricPauseEndMs - rep.isometricPauseStartMs) / 1000)
        : 0;
    const totalDurSec = Math.max(conDurSec, (rep.endMs - rep.startMs) / 1000);

    const conDispPx = Math.max(0, upPx[conEnd] - upPx[conStart]);
    const sliceUp = upPx.slice(lo, hi + 1);
    const romPx = sliceUp.length >= 2 ? Math.max(...sliceUp) - Math.min(...sliceUp) : conDispPx;

    let peakVelPx = 0;
    for (let i = conStart; i <= conEnd; i += 1) {
      if (velPxPerSec[i] > peakVelPx) peakVelPx = velPxPerSec[i];
    }

    const eccDispPx = Math.max(0, upPx[eccStart] - upPx[eccEnd]);
    const meanEccVelPx = eccDispPx / eccDurSec;
    const meanConVelPx = conDispPx / conDurSec;

    const sliceX = xPx.slice(lo, hi + 1);
    const swingPx = sliceX.length >= 2 ? Math.max(...sliceX) - Math.min(...sliceX) : 0;

    // Angular velocity (elbow for upper-body, knee for squats/deadlift) via actual timestamps.
    let peakAngularVel = 0;
    for (let i = conStart + 1; i <= conEnd; i += 1) {
      const a0 = signals[i - 1]?.elbowDeg ?? signals[i - 1]?.kneeDeg ?? null;
      const a1 = signals[i]?.elbowDeg ?? signals[i]?.kneeDeg ?? null;
      const dt = (timestampsMs[i] - timestampsMs[i - 1]) / 1000;
      if (a0 !== null && a1 !== null && dt > 0.001) {
        const rate = Math.abs(a1 - a0) / dt;
        if (rate > peakAngularVel) peakAngularVel = rate;
      }
    }

    const verticalDisplacementM = pixelsToMeters(conDispPx, calibration);
    const romM = pixelsToMeters(romPx, calibration);
    const meanConcentricVelocityMs = verticalDisplacementM !== null ? verticalDisplacementM / conDurSec : null;
    const peakConcentricVelocityMs = pixelsToMeters(peakVelPx, calibration);
    const eccDispM = pixelsToMeters(eccDispPx, calibration);
    const meanEccentricVelocityMs = eccDispM !== null ? eccDispM / eccDurSec : null;
    const horizontalSwingM = pixelsToMeters(swingPx, calibration);

    return {
      repIndex: rep.repIndex,
      classification: rep.classification,
      startMs: rep.startMs,
      concentricStartMs: rep.concentricStartMs,
      concentricEndMs: rep.concentricEndMs,
      isometricPauseStartMs: rep.isometricPauseStartMs,
      isometricPauseEndMs: rep.isometricPauseEndMs,
      eccentricStartMs: rep.eccentricStartMs,
      eccentricEndMs: rep.eccentricEndMs,
      endMs: rep.endMs,
      concentricDurationSec: conDurSec,
      eccentricDurationSec: eccDurSec,
      isometricPauseSec: isoDurSec,
      totalDurationSec: totalDurSec,
      verticalDisplacementM,
      romM,
      romNormalized: romPx / safeNormScale,
      romPctOfReference: rep.romPctOfReference,
      partialReasons: rep.partialReasons,
      clusterIndex: rep.clusterIndex,
      meanConcentricVelocityMs,
      peakConcentricVelocityMs,
      meanEccentricVelocityMs,
      meanConcentricVelocityNorm: meanConVelPx / safeNormScale,
      peakConcentricVelocityNorm: peakVelPx / safeNormScale,
      meanEccentricVelocityNorm: meanEccVelPx / safeNormScale,
      horizontalSwingM,
      horizontalSwingNorm: swingPx / safeNormScale,
      jointMetrics: {
        ...rep.jointMetrics,
        peakAngularVelocityDegPerSec: peakAngularVel > 0 ? peakAngularVel : undefined,
      },
      qualityFlags: rep.flags,
      manualEdited: rep.manualEdited,
      excluded: rep.excluded,
    };
  });

  // Fastest valid rep uses strict_full_rom non-excluded reps when available, else non-failed non-excluded reps.
  const activeReps = partialReps.filter((r) => !r.excluded);
  const validPool = activeReps.filter((r) => r.classification === 'strict_full_rom');
  const pool = validPool.length > 0 ? validPool : activeReps.filter((r) => r.classification !== 'failed');

  let fastestRepIndex: number | null = null;
  let slowestRepIndex: number | null = null;
  let fastestMeanNorm: number | null = null;
  let fastestMeanMs: number | null = null;
  let slowestNorm = Infinity;

  for (const r of pool) {
    if (fastestMeanNorm === null || r.meanConcentricVelocityNorm > fastestMeanNorm) {
      fastestMeanNorm = r.meanConcentricVelocityNorm;
      fastestMeanMs = r.meanConcentricVelocityMs;
      fastestRepIndex = r.repIndex;
    }
    if (r.meanConcentricVelocityNorm < slowestNorm) {
      slowestNorm = r.meanConcentricVelocityNorm;
      slowestRepIndex = r.repIndex;
    }
  }

  const reps: VbtRep[] = partialReps.map((r) => {
    if (r.excluded) return { ...r, velocityLossPct: 0 };
    const baseline = fastestMeanMs ?? fastestMeanNorm;
    const current = fastestMeanMs !== null ? r.meanConcentricVelocityMs : r.meanConcentricVelocityNorm;
    const loss =
      baseline !== null && baseline > 0 && current !== null
        ? Math.max(0, 100 * (1 - current / baseline))
        : 0;
    return { ...r, velocityLossPct: loss };
  });

  const validReps = reps.filter((r) => !r.excluded && pool.some((p) => p.repIndex === r.repIndex));
  const lastValidRep = validReps.at(-1) ?? null;
  const setVelocityLossPct =
    validReps.length >= 2 && lastValidRep
      ? lastValidRep.velocityLossPct
      : validReps.length === 1
        ? 0
        : null;

  return {
    reps,
    fastestRepIndex,
    slowestRepIndex,
    fastestMeanVelocityMs: fastestMeanMs,
    fastestMeanVelocityNorm: fastestMeanNorm,
    setVelocityLossPct,
  };
}
