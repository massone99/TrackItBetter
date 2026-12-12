import { mad, median } from './signal';
import type { ExtractedFrameSignal } from './exercises';
import type { CalibrationResult, VbtQualityFlag, VbtQualityReport } from './types';

export function buildQualityReport(
  timestampsMs: readonly number[],
  occludedMask: readonly boolean[],
  interpolatedMask: readonly boolean[],
  signals: readonly ExtractedFrameSignal[],
  calibration: CalibrationResult,
): VbtQualityReport {
  const frameCount = timestampsMs.length;
  const durationMs = frameCount >= 2 ? Math.max(0, timestampsMs[frameCount - 1] - timestampsMs[0]) : 0;

  const dts: number[] = [];
  for (let i = 1; i < frameCount; i += 1) {
    const dt = timestampsMs[i] - timestampsMs[i - 1];
    if (dt > 0) dts.push(dt);
  }
  const medianDtMs = median(dts);
  const dtJitterRatio = medianDtMs > 0 ? (mad(dts) * 1.4826) / medianDtMs : 0;
  const avgFps = durationMs > 0 ? ((frameCount - 1) * 1000) / durationMs : 0;
  const isVariableFrameRate = dtJitterRatio > 0.12;

  const occludedCount = occludedMask.filter(Boolean).length;
  const interpCount = interpolatedMask.filter(Boolean).length;
  const camMoveCount = signals.filter((s) => s.cameraMoving).length;
  const fallbackCount = signals.filter((s) => s.usedEquipmentFallback).length;

  const occludedFrameRatio = frameCount > 0 ? occludedCount / frameCount : 1;
  const interpolatedFrameRatio = frameCount > 0 ? interpCount / frameCount : 0;
  const cameraMovementRatio = frameCount > 0 ? camMoveCount / frameCount : 0;
  const meanLandmarkConfidence =
    frameCount > 0 ? signals.reduce((sum, s) => sum + s.confidence, 0) / frameCount : 0;

  const flags: VbtQualityFlag[] = [];
  if (isVariableFrameRate) flags.push('variable_frame_rate');
  if (interpolatedFrameRatio > 0.02) flags.push('short_gap_interpolated');
  if (occludedCount > 0) flags.push('long_occlusion');
  if (meanLandmarkConfidence < 0.6) flags.push('low_landmark_confidence');
  if (cameraMovementRatio > 0.1) flags.push('camera_movement');
  if (fallbackCount > frameCount * 0.2) flags.push('equipment_fallback_to_anatomical');

  let score = 100;
  score -= Math.min(35, occludedFrameRatio * 100);
  score -= Math.min(20, cameraMovementRatio * 80);
  score -= Math.min(15, interpolatedFrameRatio * 40);
  if (meanLandmarkConfidence < 0.7) score -= (0.7 - meanLandmarkConfidence) * 40;
  if (calibration.validity === 'invalid') score -= 15;
  else if (calibration.validity === 'low_confidence_anatomical') score -= 8;

  return {
    frameCount,
    durationMs,
    avgFps,
    medianDtMs,
    dtJitterRatio,
    isVariableFrameRate,
    occludedFrameRatio,
    interpolatedFrameRatio,
    cameraMovementRatio,
    meanLandmarkConfidence,
    score: Math.max(0, Math.min(100, Math.round(score))),
    flags,
  };
}
