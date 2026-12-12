import type { CalibrationInput, CalibrationResult, CalibrationWarning } from './types';

/** Minimum pixel span accepted for a calibration segment; shorter lines magnify quantization error. */
export const MIN_CALIBRATION_SPAN_PX = 30;
/** Camera roll/tilt above this threshold triggers a warning. */
export const WARN_CAMERA_TILT_DEG = 10;
/** Camera roll/tilt or obliqueness above this threshold invalidates metric m/s output. */
export const MAX_VALID_CAMERA_TILT_DEG = 20;
export const MAX_VALID_OBLIQUE_DEG = 25;

/** Standard anthropometric segment proportions as a fraction of standing height (Winter, 2009). */
export const ANATOMICAL_HEIGHT_RATIOS = {
  torso: 0.288,
  upper_arm: 0.186,
  forearm: 0.146,
} as const;

export const DEFAULT_WEIGHT_PLATE_DIAMETER_MM = 450;

/** Computes pixel distance between two normalized image points. */
export function calibrationPixelDistance(
  p1: { xNorm: number; yNorm: number },
  p2: { xNorm: number; yNorm: number },
  frameWidth: number,
  frameHeight: number,
): number {
  const dx = (p2.xNorm - p1.xNorm) * frameWidth;
  const dy = (p2.yNorm - p1.yNorm) * frameHeight;
  return Math.hypot(dx, dy);
}

/**
 * Resolves real-world spatial calibration (pixels per meter) and validates camera geometry.
 * Metric velocities (m/s) are strictly withheld (`pixelsPerMeter = null`) when calibration
 * is absent or invalid.
 */
export function resolveCalibration(input: CalibrationInput): CalibrationResult {
  const warnings: CalibrationWarning[] = [];
  const tilt = input.cameraTiltDeg ?? null;
  const oblique = input.cameraObliqueDeg ?? null;

  if (tilt !== null && Math.abs(tilt) > WARN_CAMERA_TILT_DEG) {
    warnings.push('excessive_tilt');
  }
  if (oblique !== null && Math.abs(oblique) > MAX_VALID_OBLIQUE_DEG) {
    warnings.push('oblique_camera_angle');
  }

  const geometryInvalidReason =
    tilt !== null && Math.abs(tilt) > MAX_VALID_CAMERA_TILT_DEG
      ? `Camera tilt ${Math.abs(tilt).toFixed(1)}° exceeds ${MAX_VALID_CAMERA_TILT_DEG}° limit for reliable vertical velocity`
      : oblique !== null && Math.abs(oblique) > MAX_VALID_OBLIQUE_DEG
        ? `Camera angle ${Math.abs(oblique).toFixed(1)}° off perpendicular exceeds ${MAX_VALID_OBLIQUE_DEG}° perspective limit`
        : null;

  if (input.mode === 'none') {
    warnings.push('uncalibrated_normalized_only');
    return {
      mode: 'none',
      validity: 'uncalibrated',
      pixelsPerMeter: null,
      pixelSpan: null,
      cameraTiltDeg: tilt,
      cameraObliqueDeg: oblique,
      warnings,
      invalidReason: null,
    };
  }

  let pixelSpan: number | null = null;
  let realMeters: number | null = null;

  if (input.mode === 'two_point' || input.mode === 'reference_object') {
    if (input.p1 && input.p2 && input.frameWidth > 0 && input.frameHeight > 0) {
      pixelSpan = calibrationPixelDistance(input.p1, input.p2, input.frameWidth, input.frameHeight);
    }
    if (input.knownLengthMm && input.knownLengthMm > 0) {
      realMeters = input.knownLengthMm / 1000;
    }
  } else if (input.mode === 'weight_plate') {
    if (input.plateDiameterPx && input.plateDiameterPx > 0) {
      pixelSpan = input.plateDiameterPx;
    } else if (input.p1 && input.p2 && input.frameWidth > 0 && input.frameHeight > 0) {
      pixelSpan = calibrationPixelDistance(input.p1, input.p2, input.frameWidth, input.frameHeight);
    }
    const mm = input.plateDiameterMm ?? DEFAULT_WEIGHT_PLATE_DIAMETER_MM;
    if (mm > 0) realMeters = mm / 1000;
  } else if (input.mode === 'anatomical_fallback') {
    warnings.push('anatomical_fallback_low_confidence');
    const segment = input.anatomicalSegment ?? 'torso';
    if (input.anatomicalSpanPx && input.anatomicalSpanPx > 0) {
      pixelSpan = input.anatomicalSpanPx;
    }
    if (input.athleteHeightCm && input.athleteHeightCm > 80 && input.athleteHeightCm < 250) {
      realMeters = (input.athleteHeightCm / 100) * ANATOMICAL_HEIGHT_RATIOS[segment];
    }
  }

  if (pixelSpan === null || !Number.isFinite(pixelSpan) || pixelSpan <= 0 || realMeters === null || !Number.isFinite(realMeters) || realMeters <= 0) {
    return {
      mode: input.mode,
      validity: 'invalid',
      pixelsPerMeter: null,
      pixelSpan,
      cameraTiltDeg: tilt,
      cameraObliqueDeg: oblique,
      warnings,
      invalidReason: 'Missing or non-positive calibration span or reference dimension',
    };
  }

  if (pixelSpan < MIN_CALIBRATION_SPAN_PX) {
    warnings.push('short_calibration_span');
    return {
      mode: input.mode,
      validity: 'invalid',
      pixelsPerMeter: null,
      pixelSpan,
      cameraTiltDeg: tilt,
      cameraObliqueDeg: oblique,
      warnings,
      invalidReason: `Calibration span (${Math.round(pixelSpan)} px) is below minimum ${MIN_CALIBRATION_SPAN_PX} px`,
    };
  }

  if (geometryInvalidReason) {
    return {
      mode: input.mode,
      validity: 'invalid',
      pixelsPerMeter: null,
      pixelSpan,
      cameraTiltDeg: tilt,
      cameraObliqueDeg: oblique,
      warnings,
      invalidReason: geometryInvalidReason,
    };
  }

  const pixelsPerMeter = pixelSpan / realMeters;
  if (!Number.isFinite(pixelsPerMeter) || pixelsPerMeter <= 10 || pixelsPerMeter > 20000) {
    return {
      mode: input.mode,
      validity: 'invalid',
      pixelsPerMeter: null,
      pixelSpan,
      cameraTiltDeg: tilt,
      cameraObliqueDeg: oblique,
      warnings,
      invalidReason: 'Computed pixels-per-meter ratio is physically out of bounds',
    };
  }

  return {
    mode: input.mode,
    validity: input.mode === 'anatomical_fallback' ? 'low_confidence_anatomical' : 'valid_metric',
    pixelsPerMeter,
    pixelSpan,
    cameraTiltDeg: tilt,
    cameraObliqueDeg: oblique,
    warnings,
    invalidReason: null,
  };
}

/** Converts pixels to meters only when calibration is valid for metric output. */
export function pixelsToMeters(px: number, calibration: CalibrationResult): number | null {
  if (calibration.pixelsPerMeter === null || calibration.validity === 'invalid' || calibration.validity === 'uncalibrated') {
    return null;
  }
  return px / calibration.pixelsPerMeter;
}
