import {
  MP,
  type NormalizedLandmark,
  type StartDirection,
  type TrackedPointSource,
  type VbtArchetype,
  type VbtExerciseConfig,
  type VbtRawFrame,
} from './types';

export const MIN_LANDMARK_VISIBILITY = 0.45;
export const MIN_LANDMARK_PRESENCE = 0.45;
export const MIN_EQUIPMENT_CONFIDENCE = 0.45;

export const ARCHETYPE_DEFAULTS: Record<VbtArchetype, VbtExerciseConfig> = {
  pull_up: {
    archetype: 'pull_up',
    trackingTarget: 'anatomical',
    preferredTrackedPoint: 'shoulder_midpoint',
    startDirection: 'concentric_first',
    minRomRatio: 0.72,
    minPhaseDurationMs: 180,
    extensionAngleDeg: 155,
    flexionAngleDeg: 95,
    velocityLossThresholdPct: 20,
    filterMethod: 'butterworth',
    cutoffHz: 6,
    swingThresholdRatio: 0.35,
  },
  dip: {
    archetype: 'dip',
    trackingTarget: 'anatomical',
    preferredTrackedPoint: 'shoulder_midpoint',
    startDirection: 'eccentric_first',
    minRomRatio: 0.72,
    minPhaseDurationMs: 180,
    extensionAngleDeg: 155,
    flexionAngleDeg: 100,
    velocityLossThresholdPct: 20,
    filterMethod: 'butterworth',
    cutoffHz: 6,
    swingThresholdRatio: 0.35,
  },
  push_up: {
    archetype: 'push_up',
    trackingTarget: 'anatomical',
    preferredTrackedPoint: 'shoulder_midpoint',
    startDirection: 'eccentric_first',
    minRomRatio: 0.7,
    minPhaseDurationMs: 160,
    extensionAngleDeg: 155,
    flexionAngleDeg: 105,
    velocityLossThresholdPct: 20,
    filterMethod: 'butterworth',
    cutoffHz: 6,
    swingThresholdRatio: 0.4,
  },
  squat: {
    archetype: 'squat',
    trackingTarget: 'anatomical',
    preferredTrackedPoint: 'hip_midpoint',
    startDirection: 'eccentric_first',
    minRomRatio: 0.75,
    minPhaseDurationMs: 200,
    extensionAngleDeg: 160,
    flexionAngleDeg: 105,
    velocityLossThresholdPct: 20,
    filterMethod: 'butterworth',
    cutoffHz: 6,
    swingThresholdRatio: 0.4,
  },
  bench_press: {
    archetype: 'bench_press',
    trackingTarget: 'equipment',
    preferredTrackedPoint: 'barbell_plate',
    startDirection: 'eccentric_first',
    minRomRatio: 0.75,
    minPhaseDurationMs: 180,
    extensionAngleDeg: 155,
    flexionAngleDeg: 100,
    velocityLossThresholdPct: 20,
    filterMethod: 'butterworth',
    cutoffHz: 6,
    swingThresholdRatio: 0.35,
  },
  deadlift: {
    archetype: 'deadlift',
    trackingTarget: 'equipment',
    preferredTrackedPoint: 'barbell_plate',
    startDirection: 'concentric_first',
    minRomRatio: 0.75,
    minPhaseDurationMs: 220,
    extensionAngleDeg: 160,
    flexionAngleDeg: 120,
    velocityLossThresholdPct: 20,
    filterMethod: 'butterworth',
    cutoffHz: 6,
    swingThresholdRatio: 0.35,
  },
  custom_vertical: {
    archetype: 'custom_vertical',
    trackingTarget: 'anatomical',
    preferredTrackedPoint: 'shoulder_midpoint',
    startDirection: 'concentric_first',
    minRomRatio: 0.7,
    minPhaseDurationMs: 180,
    extensionAngleDeg: 150,
    flexionAngleDeg: 110,
    velocityLossThresholdPct: 20,
    filterMethod: 'butterworth',
    cutoffHz: 6,
    swingThresholdRatio: 0.4,
  },
};

/** Default VBT mappings for TrackItBetter's built-in calisthenics & weighted calisthenics seed catalog. */
export const DEFAULT_SEEDED_VBT_ARCHETYPES: Record<string, VbtArchetype> = {
  'pull-up': 'pull_up',
  'weighted-pull-up': 'pull_up',
  'chin-up': 'pull_up',
  'neutral-grip-pull-up': 'pull_up',
  'strict-pull-up': 'pull_up',
  'strict-chest-to-bar-pull-up': 'pull_up',
  'band-assisted-pull-up': 'pull_up',
  'negative-pull-up': 'pull_up',
  'parallel-bar-dip': 'dip',
  'ring-dip': 'dip',
  'weighted-dip': 'dip',
  'bench-dip': 'dip',
  'bench-dip-progression': 'dip',
  'parallel-bar-dip-progression': 'dip',
  'ring-dip-progression': 'dip',
  'band-assisted-dip': 'dip',
  'push-up': 'push_up',
  'wide-push-up': 'push_up',
  'diamond-push-up': 'push_up',
  'decline-push-up': 'push_up',
  'pike-push-up': 'push_up',
  'incline-push-up': 'push_up',
  'push-up-progression-standard': 'push_up',
  'decline-push-up-progression': 'push_up',
  'pike-push-up-progression': 'push_up',
  'elevated-pike-push-up': 'push_up',
  'bodyweight-squat': 'squat',
  'split-squat': 'squat',
  'pistol-squat': 'squat',
  'assisted-pistol-squat': 'squat',
  'box-pistol-squat': 'squat',
  'counterbalanced-pistol-squat': 'squat',
};

export function defaultConfigForExercise(exerciseId: string, overrideArchetype?: VbtArchetype): VbtExerciseConfig {
  const archetype = overrideArchetype ?? DEFAULT_SEEDED_VBT_ARCHETYPES[exerciseId] ?? 'custom_vertical';
  return { ...ARCHETYPE_DEFAULTS[archetype] };
}

export function defaultStartDirection(archetype: VbtArchetype): StartDirection {
  return ARCHETYPE_DEFAULTS[archetype].startDirection;
}

export function landmarkScore(lm: NormalizedLandmark | undefined): number {
  if (!lm) return 0;
  return Math.min(lm.visibility ?? 1, lm.presence ?? 1);
}

export function isLandmarkUsable(lm: NormalizedLandmark | undefined): lm is NormalizedLandmark {
  return Boolean(
    lm &&
      Number.isFinite(lm.x) &&
      Number.isFinite(lm.y) &&
      lm.visibility >= MIN_LANDMARK_VISIBILITY &&
      lm.presence >= MIN_LANDMARK_PRESENCE,
  );
}

/** Interior angle in degrees (0..180) at vertex `b` in pixel-aspect-corrected coordinates. */
export function landmarkAngleDeg(
  a: NormalizedLandmark,
  b: NormalizedLandmark,
  c: NormalizedLandmark,
  width: number,
  height: number,
): number {
  const v1x = (a.x - b.x) * width;
  const v1y = (a.y - b.y) * height;
  const v2x = (c.x - b.x) * width;
  const v2y = (c.y - b.y) * height;
  const denom = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  if (denom < 1e-6) return 0;
  const cos = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / denom));
  return (Math.acos(cos) * 180) / Math.PI;
}

/** Weighted midpoint between left and right landmarks; uses the usable side when one side is occluded. */
function bilateralPoint(
  landmarks: readonly NormalizedLandmark[],
  leftIdx: number,
  rightIdx: number,
): { x: number; y: number; confidence: number } | null {
  const left = landmarks[leftIdx];
  const right = landmarks[rightIdx];
  const lOk = isLandmarkUsable(left);
  const rOk = isLandmarkUsable(right);
  if (lOk && rOk) {
    const wl = landmarkScore(left);
    const wr = landmarkScore(right);
    const total = wl + wr || 1;
    return {
      x: (left.x * wl + right.x * wr) / total,
      y: (left.y * wl + right.y * wr) / total,
      confidence: (wl + wr) / 2,
    };
  }
  if (lOk) return { x: left.x, y: left.y, confidence: landmarkScore(left) * 0.85 };
  if (rOk) return { x: right.x, y: right.y, confidence: landmarkScore(right) * 0.85 };
  return null;
}

function clearerSideAngle(
  landmarks: readonly NormalizedLandmark[],
  leftTriplet: [number, number, number],
  rightTriplet: [number, number, number],
  width: number,
  height: number,
): number | null {
  const scoreSide = (t: [number, number, number]) => {
    const pts = t.map((idx) => landmarks[idx]);
    if (!pts.every(isLandmarkUsable)) return -1;
    return Math.min(...pts.map(landmarkScore));
  };
  const ls = scoreSide(leftTriplet);
  const rs = scoreSide(rightTriplet);
  if (ls < 0 && rs < 0) return null;
  const chosen = ls >= rs ? leftTriplet : rightTriplet;
  return landmarkAngleDeg(landmarks[chosen[0]], landmarks[chosen[1]], landmarks[chosen[2]], width, height);
}

export interface ExtractedFrameSignal {
  timestampMs: number;
  /** Upward pixel coordinate (height - yPx), so higher physical position = larger value. */
  upPx: number;
  /** Horizontal pixel coordinate (xPx). */
  xPx: number;
  /** Normalized upward coordinate relative to image height (or torso height). */
  upNorm: number;
  xNorm: number;
  confidence: number;
  valid: boolean;
  trackedSource: TrackedPointSource;
  usedEquipmentFallback: boolean;
  torsoLenPx: number | null;
  elbowDeg: number | null;
  kneeDeg: number | null;
  hipDeg: number | null;
  wristUpPx: number | null;
  chinUpPx: number | null;
  cameraMoving: boolean;
}

const CAMERA_SHAKE_PX_THRESHOLD = 4.0;

/**
 * Extracts exercise-specific motion & joint-angle signals per video frame.
 * For pull-ups, strictly tracks upper body (shoulders/torso) and never legs/hanging weights.
 * For barbell lifts with equipment tracking, prefers equipment/marker tracks over anatomical proxies.
 */
export function extractExerciseSignals(
  frames: readonly VbtRawFrame[],
  config: VbtExerciseConfig,
): { signals: ExtractedFrameSignal[]; primarySource: TrackedPointSource } {
  let primarySource = config.preferredTrackedPoint;
  let equipmentFrames = 0;

  const signals: ExtractedFrameSignal[] = frames.map((frame) => {
    const { width, height, landmarks } = frame;
    const hasPose = landmarks.length >= 29;
    const cameraMoving = Boolean(
      frame.cameraShift &&
        frame.cameraShift.confidence >= 0.4 &&
        Math.hypot(frame.cameraShift.dxPx, frame.cameraShift.dyPx) > CAMERA_SHAKE_PX_THRESHOLD,
    );

    const shoulder = hasPose ? bilateralPoint(landmarks, MP.leftShoulder, MP.rightShoulder) : null;
    const hip = hasPose ? bilateralPoint(landmarks, MP.leftHip, MP.rightHip) : null;
    const wrist = hasPose ? bilateralPoint(landmarks, MP.leftWrist, MP.rightWrist) : null;
    const mouth = hasPose ? bilateralPoint(landmarks, MP.mouthLeft, MP.mouthRight) : null;
    const nose = hasPose && isLandmarkUsable(landmarks[MP.nose])
      ? { x: landmarks[MP.nose].x, y: landmarks[MP.nose].y, confidence: landmarkScore(landmarks[MP.nose]) }
      : null;

    const torsoLenPx =
      shoulder && hip ? Math.hypot((shoulder.x - hip.x) * width, (shoulder.y - hip.y) * height) : null;

    const elbowDeg = hasPose
      ? clearerSideAngle(
          landmarks,
          [MP.leftShoulder, MP.leftElbow, MP.leftWrist],
          [MP.rightShoulder, MP.rightElbow, MP.rightWrist],
          width,
          height,
        )
      : null;
    const kneeDeg = hasPose
      ? clearerSideAngle(
          landmarks,
          [MP.leftHip, MP.leftKnee, MP.leftAnkle],
          [MP.rightHip, MP.rightKnee, MP.rightAnkle],
          width,
          height,
        )
      : null;
    const hipDeg = hasPose
      ? clearerSideAngle(
          landmarks,
          [MP.leftShoulder, MP.leftHip, MP.leftKnee],
          [MP.rightShoulder, MP.rightHip, MP.rightKnee],
          width,
          height,
        )
      : null;

    const wristUpPx = wrist ? (1 - wrist.y) * height : null;
    const chinNormY = mouth ? mouth.y + 0.018 : nose ? nose.y + 0.035 : null;
    const chinUpPx = chinNormY !== null ? (1 - chinNormY) * height : null;

    // Select tracking point according to exercise target & availability.
    let chosen: { x: number; y: number; confidence: number } | null = null;
    let source: TrackedPointSource = config.preferredTrackedPoint;
    let usedEquipmentFallback = false;

    const wantsEquipment = config.trackingTarget === 'equipment' || config.trackingTarget === 'marker';
    if (wantsEquipment && frame.equipment && frame.equipment.confidence >= MIN_EQUIPMENT_CONFIDENCE) {
      chosen = { x: frame.equipment.x, y: frame.equipment.y, confidence: frame.equipment.confidence };
      source = frame.equipment.source === 'marker' ? 'visual_marker' : 'barbell_plate';
      equipmentFrames += 1;
    } else {
      if (wantsEquipment) usedEquipmentFallback = true;
      if (config.preferredTrackedPoint === 'hip_midpoint' || config.archetype === 'squat') {
        chosen = hip ?? shoulder;
        source = hip ? 'hip_midpoint' : 'shoulder_midpoint';
      } else if (config.preferredTrackedPoint === 'wrist_midpoint' || (wantsEquipment && (config.archetype === 'bench_press' || config.archetype === 'deadlift'))) {
        chosen = wrist ?? shoulder;
        source = wrist ? 'wrist_midpoint' : 'shoulder_midpoint';
      } else if (config.preferredTrackedPoint === 'torso_centroid' && shoulder && hip) {
        chosen = {
          x: shoulder.x * 0.65 + hip.x * 0.35,
          y: shoulder.y * 0.65 + hip.y * 0.35,
          confidence: Math.min(shoulder.confidence, hip.confidence),
        };
        source = 'torso_centroid';
      } else {
        // Pull-up, dip, push-up, or fallback: primary upper-body signal = shoulder midpoint (never hanging weights).
        chosen = shoulder;
        source = 'shoulder_midpoint';
      }
    }

    if (!chosen) {
      return {
        timestampMs: frame.timestampMs,
        upPx: NaN,
        xPx: NaN,
        upNorm: NaN,
        xNorm: NaN,
        confidence: 0,
        valid: false,
        trackedSource: source,
        usedEquipmentFallback,
        torsoLenPx,
        elbowDeg,
        kneeDeg,
        hipDeg,
        wristUpPx,
        chinUpPx,
        cameraMoving,
      };
    }

    return {
      timestampMs: frame.timestampMs,
      upPx: (1 - chosen.y) * height,
      xPx: chosen.x * width,
      upNorm: 1 - chosen.y,
      xNorm: chosen.x,
      confidence: chosen.confidence,
      valid: true,
      trackedSource: source,
      usedEquipmentFallback,
      torsoLenPx,
      elbowDeg,
      kneeDeg,
      hipDeg,
      wristUpPx,
      chinUpPx,
      cameraMoving,
    };
  });

  if ((config.trackingTarget === 'equipment' || config.trackingTarget === 'marker') && equipmentFrames === 0) {
    primarySource =
      config.archetype === 'squat'
        ? 'hip_midpoint'
        : config.archetype === 'bench_press' || config.archetype === 'deadlift'
          ? 'wrist_midpoint'
          : 'shoulder_midpoint';
  } else if (equipmentFrames > frames.length * 0.3) {
    primarySource = config.trackingTarget === 'marker' ? 'visual_marker' : 'barbell_plate';
  }

  return { signals, primarySource };
}
