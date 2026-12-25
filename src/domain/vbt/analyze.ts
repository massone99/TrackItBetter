import { pixelsToMeters, resolveCalibration } from './calibration';
import { extractExerciseSignals } from './exercises';
import { computeRepKinematics } from './kinematics';
import { normalizeVbtRawTrackTimestamps } from './liveTracker';
import { buildQualityReport } from './quality';
import { applyManualBoundaries, segmentRepetitions } from './segmentation/fsm';
import {
  interpolateShortGaps,
  median,
  rejectJumpOutliers,
  smoothAndDifferentiate,
} from './signal';
import type {
  CalibrationInput,
  ManualRepBoundary,
  TimeSeriesSample,
  VbtAnalysisOptions,
  VbtExerciseConfig,
  VbtRawTrack,
  VbtSessionAnalysis,
} from './types';

/**
 * Pure deterministic VBT analysis pipeline.
 * Completely decoupled from AI/video decoding: takes timestamped landmarks + equipment
 * observations, cleans outliers & short gaps, applies zero-phase/causal filtering, segments reps
 * via exercise-specific FSM, and computes calibrated (or normalized-only) kinematics.
 */
export function analyzeVbtTrack(
  rawTrack: VbtRawTrack,
  calibrationInput: CalibrationInput,
  config: VbtExerciseConfig,
  manualBoundaries?: readonly ManualRepBoundary[],
  options?: VbtAnalysisOptions,
): VbtSessionAnalysis {
  const calibration = resolveCalibration(calibrationInput);
  const normalizedTrack = normalizeVbtRawTrackTimestamps(rawTrack);
  const allFrames = [...normalizedTrack.frames].sort((a, b) => a.timestampMs - b.timestampMs);
  const rawEndMs = allFrames.at(-1)?.timestampMs ?? normalizedTrack.durationMs;

  let trimStartMs =
    options?.trimStartMs != null && Number.isFinite(options.trimStartMs)
      ? Math.max(0, Math.min(rawEndMs, Math.round(options.trimStartMs)))
      : null;
  let trimEndMs =
    options?.trimEndMs != null && Number.isFinite(options.trimEndMs)
      ? Math.max(0, Math.min(rawEndMs, Math.round(options.trimEndMs)))
      : null;
  if (trimStartMs !== null && trimEndMs !== null && trimEndMs <= trimStartMs) {
    trimStartMs = null;
    trimEndMs = null;
  }

  const frames =
    trimStartMs !== null || trimEndMs !== null
      ? allFrames.filter(
          (f) =>
            (trimStartMs === null || f.timestampMs >= trimStartMs) &&
            (trimEndMs === null || f.timestampMs <= trimEndMs),
        )
      : allFrames;
  const timestampsMs = frames.map((f) => f.timestampMs);

  const { signals, primarySource } = extractExerciseSignals(frames, config);
  const rawUp = signals.map((s) => s.upPx);
  const rawX = signals.map((s) => s.xPx);
  const validInitial = signals.map((s) => s.valid);

  // Use torso length (or 35% of frame height) as anatomical normalization scale when uncalibrated.
  const torsoValues = signals.map((s) => s.torsoLenPx).filter((v): v is number => v !== null && v > 15);
  const normScalePx = torsoValues.length > 0 ? median(torsoValues) : Math.max(1, rawTrack.height * 0.35);

  const validUp = rejectJumpOutliers(rawUp, timestampsMs, validInitial, normScalePx);
  const validX = rejectJumpOutliers(rawX, timestampsMs, validUp, normScalePx);
  const cleanedUp = interpolateShortGaps(rawUp, timestampsMs, validX);
  const cleanedX = interpolateShortGaps(rawX, timestampsMs, validX);

  const { position: smoothUpPx, velocity: velPxPerSec } = smoothAndDifferentiate(
    cleanedUp.values,
    timestampsMs,
    config.filterMethod,
    config.cutoffHz,
  );
  const { position: smoothXPx } = smoothAndDifferentiate(
    cleanedX.values,
    timestampsMs,
    config.filterMethod,
    config.cutoffHz,
  );

  // Baseline relative to initial/resting position for chart display.
  const baselineUpPx = smoothUpPx[0] ?? 0;
  const baselineXPx = smoothXPx[0] ?? 0;

  const segInput = {
    timestampsMs,
    upPx: smoothUpPx,
    xPx: smoothXPx,
    velPxPerSec,
    occludedMask: cleanedUp.occludedMask,
    interpolatedMask: cleanedUp.interpolatedMask,
    signals,
    config,
    referenceRepIndex: options?.referenceRepIndex ?? null,
    clusterPauseThresholdSec: options?.clusterPauseThresholdSec ?? null,
  };

  const candidates =
    timestampsMs.length === 0
      ? []
      : manualBoundaries && manualBoundaries.length > 0
        ? applyManualBoundaries(manualBoundaries, segInput)
        : segmentRepetitions(segInput);

  const {
    reps,
    fastestRepIndex,
    slowestRepIndex,
    fastestMeanVelocityMs,
    fastestMeanVelocityNorm,
    setVelocityLossPct,
  } = computeRepKinematics(
    candidates,
    timestampsMs,
    smoothUpPx,
    smoothXPx,
    velPxPerSec,
    signals,
    calibration,
    normScalePx,
  );

  const quality = buildQualityReport(
    timestampsMs,
    cleanedUp.occludedMask,
    cleanedUp.interpolatedMask,
    signals,
    calibration,
  );

  const series: TimeSeriesSample[] = timestampsMs.map((timestampMs, i) => {
    const dispPx = smoothUpPx[i] - baselineUpPx;
    return {
      timestampMs,
      displacementPx: dispPx,
      displacementM: pixelsToMeters(dispPx, calibration),
      displacementNorm: dispPx / normScalePx,
      velocityMs: pixelsToMeters(velPxPerSec[i], calibration),
      velocityNorm: velPxPerSec[i] / normScalePx,
      horizontalPx: smoothXPx[i] - baselineXPx,
      elbowDeg: signals[i]?.elbowDeg ?? null,
      kneeDeg: signals[i]?.kneeDeg ?? null,
      hipDeg: signals[i]?.hipDeg ?? null,
      confidence: signals[i]?.confidence ?? 0,
      interpolated: cleanedUp.interpolatedMask[i] ?? false,
      occluded: cleanedUp.occludedMask[i] ?? false,
      cameraMoving: signals[i]?.cameraMoving ?? false,
      trackedSource: signals[i]?.trackedSource ?? primarySource,
    };
  });

  const activeReps = reps.filter((r) => !r.excluded);

  return {
    archetype: config.archetype,
    trackedPoint: primarySource,
    isCenterOfMass: false,
    calibration,
    filterMethod: config.filterMethod,
    series,
    reps,
    strictRepCount: activeReps.filter((r) => r.classification === 'strict_full_rom').length,
    partialRepCount: activeReps.filter((r) => r.classification === 'partial_rom').length,
    failedRepCount: activeReps.filter((r) => r.classification === 'failed').length,
    uncertainRepCount: activeReps.filter((r) => r.classification === 'uncertain').length,
    excludedRepCount: reps.length - activeReps.length,
    trimStartMs,
    trimEndMs,
    fastestRepIndex,
    slowestRepIndex,
    fastestMeanVelocityMs,
    fastestMeanVelocityNorm,
    setVelocityLossPct,
    quality,
  };
}
