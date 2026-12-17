import {
  MP,
  type AnatomicalLandmarkPoint,
  type LegacyTrackedPointSource,
  type NormalizedLandmark,
  type SegmentAnchorPoint,
  type TrackedPointSource,
  type TrackingTarget,
  type VbtArchetype,
  type VbtRawFrame,
} from './types';

export const MIN_LANDMARK_VISIBILITY = 0.45;
export const MIN_LANDMARK_PRESENCE = 0.45;
export const MIN_EQUIPMENT_CONFIDENCE = 0.45;

export const ANATOMICAL_PRESET_POINTS: readonly (LegacyTrackedPointSource | AnatomicalLandmarkPoint)[] = [
  'shoulder_midpoint',
  'torso_centroid',
  'hip_midpoint',
  'wrist_midpoint',
  'elbow_midpoint',
  'knee_midpoint',
  'ankle_midpoint',
];

export const INDIVIDUAL_LANDMARK_POINTS: readonly AnatomicalLandmarkPoint[] = [
  'nose',
  'left_shoulder',
  'right_shoulder',
  'left_elbow',
  'right_elbow',
  'left_wrist',
  'right_wrist',
  'left_hip',
  'right_hip',
  'left_knee',
  'right_knee',
  'left_ankle',
  'right_ankle',
];

export const LANDMARK_POINT_TO_MP: Record<AnatomicalLandmarkPoint, number | [number, number]> = {
  elbow_midpoint: [MP.leftElbow, MP.rightElbow],
  knee_midpoint: [MP.leftKnee, MP.rightKnee],
  ankle_midpoint: [MP.leftAnkle, MP.rightAnkle],
  nose: MP.nose,
  left_shoulder: MP.leftShoulder,
  right_shoulder: MP.rightShoulder,
  left_elbow: MP.leftElbow,
  right_elbow: MP.rightElbow,
  left_wrist: MP.leftWrist,
  right_wrist: MP.rightWrist,
  left_hip: MP.leftHip,
  right_hip: MP.rightHip,
  left_knee: MP.leftKnee,
  right_knee: MP.rightKnee,
  left_ankle: MP.leftAnkle,
  right_ankle: MP.rightAnkle,
};

export const MP_INDEX_TO_POINT: Partial<Record<number, AnatomicalLandmarkPoint>> = {
  [MP.nose]: 'nose',
  [MP.leftShoulder]: 'left_shoulder',
  [MP.rightShoulder]: 'right_shoulder',
  [MP.leftElbow]: 'left_elbow',
  [MP.rightElbow]: 'right_elbow',
  [MP.leftWrist]: 'left_wrist',
  [MP.rightWrist]: 'right_wrist',
  [MP.leftHip]: 'left_hip',
  [MP.rightHip]: 'right_hip',
  [MP.leftKnee]: 'left_knee',
  [MP.rightKnee]: 'right_knee',
  [MP.leftAnkle]: 'left_ankle',
  [MP.rightAnkle]: 'right_ankle',
};

/** Body segments used to anchor exact user-placed points so they track stably with body motion. */
export const ANATOMICAL_SEGMENTS: readonly [number, number][] = [
  [MP.leftShoulder, MP.rightShoulder],
  [MP.leftHip, MP.rightHip],
  [MP.leftShoulder, MP.leftHip],
  [MP.rightShoulder, MP.rightHip],
  [MP.leftShoulder, MP.rightHip],
  [MP.rightShoulder, MP.leftHip],
  [MP.leftShoulder, MP.leftElbow],
  [MP.leftElbow, MP.leftWrist],
  [MP.rightShoulder, MP.rightElbow],
  [MP.rightElbow, MP.rightWrist],
  [MP.leftHip, MP.leftKnee],
  [MP.leftKnee, MP.leftAnkle],
  [MP.rightHip, MP.rightKnee],
  [MP.rightKnee, MP.rightAnkle],
];

export interface ParsedSegmentAnchor {
  anchorA: number;
  anchorB: number;
  /** Fraction along anchorA -> anchorB (0 = anchorA, 1 = anchorB). */
  t: number;
  /** Signed perpendicular offset in units of segment length (in pixel-aspect-corrected space). */
  perp: number;
}

const SEG_REGEX = /^seg:(\d{1,2}):(\d{1,2}):(-?\d+(?:\.\d+)?):(-?\d+(?:\.\d+)?)$/;

export function parseSegmentAnchor(raw: string): ParsedSegmentAnchor | null {
  const m = SEG_REGEX.exec(raw);
  if (!m) return null;
  const anchorA = Number(m[1]);
  const anchorB = Number(m[2]);
  const t = Number(m[3]);
  const perp = Number(m[4]);
  if (
    !Number.isInteger(anchorA) ||
    !Number.isInteger(anchorB) ||
    anchorA < 0 ||
    anchorA > 32 ||
    anchorB < 0 ||
    anchorB > 32 ||
    anchorA === anchorB ||
    !Number.isFinite(t) ||
    !Number.isFinite(perp)
  ) {
    return null;
  }
  return {
    anchorA,
    anchorB,
    t: Math.max(-0.5, Math.min(1.5, t)),
    perp: Math.max(-1.0, Math.min(1.0, perp)),
  };
}

export function encodeSegmentAnchor(
  anchorA: number,
  anchorB: number,
  t: number,
  perp: number,
): SegmentAnchorPoint {
  const ct = Math.max(-0.5, Math.min(1.5, t));
  const cp = Math.max(-1.0, Math.min(1.0, perp));
  return `seg:${anchorA}:${anchorB}:${ct.toFixed(3)}:${cp.toFixed(3)}`;
}

export function isEquipmentTrackedPoint(source: TrackedPointSource): boolean {
  return source === 'barbell_plate' || source === 'visual_marker';
}

export function isSegmentAnchorPoint(source: string): source is SegmentAnchorPoint {
  return parseSegmentAnchor(source) !== null;
}

export function isKnownTrackedPoint(raw: string): raw is TrackedPointSource {
  if (
    raw === 'shoulder_midpoint' ||
    raw === 'torso_centroid' ||
    raw === 'hip_midpoint' ||
    raw === 'wrist_midpoint' ||
    raw === 'barbell_plate' ||
    raw === 'visual_marker'
  ) {
    return true;
  }
  if (raw in LANDMARK_POINT_TO_MP) return true;
  return parseSegmentAnchor(raw) !== null;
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

/**
 * Confidence-weighted midpoint between left and right landmarks.
 * Side-view aware: when one side is occluded or significantly less visible (profile view),
 * locks cleanly to the nearer high-confidence side without penalizing its confidence into
 * false `low_landmark_confidence` / `uncertain` flags.
 */
export function bilateralPoint(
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
    // In profile/side view the near side is sharply visible while the far side is noisy/occluded.
    if (wl - wr >= 0.3 || (wl >= 0.7 && wr < 0.55)) {
      return { x: left.x, y: left.y, confidence: wl };
    }
    if (wr - wl >= 0.3 || (wr >= 0.7 && wl < 0.55)) {
      return { x: right.x, y: right.y, confidence: wr };
    }
    const wl2 = wl * wl;
    const wr2 = wr * wr;
    const total = wl2 + wr2 || 1;
    return {
      x: (left.x * wl2 + right.x * wr2) / total,
      y: (left.y * wl2 + right.y * wr2) / total,
      confidence: (wl + wr) / 2,
    };
  }
  if (lOk) return { x: left.x, y: left.y, confidence: Math.min(1, landmarkScore(left) * 0.95) };
  if (rOk) return { x: right.x, y: right.y, confidence: Math.min(1, landmarkScore(right) * 0.95) };
  return null;
}

function singleLandmarkPoint(
  landmarks: readonly NormalizedLandmark[],
  idx: number,
): { x: number; y: number; confidence: number } | null {
  const lm = landmarks[idx];
  if (!isLandmarkUsable(lm)) return null;
  return { x: lm.x, y: lm.y, confidence: landmarkScore(lm) };
}

function resolveSegmentAnchorPoint(
  landmarks: readonly NormalizedLandmark[],
  anchor: ParsedSegmentAnchor,
  width: number,
  height: number,
): { x: number; y: number; confidence: number } | null {
  const a = landmarks[anchor.anchorA];
  const b = landmarks[anchor.anchorB];
  const aOk = isLandmarkUsable(a);
  const bOk = isLandmarkUsable(b);
  if (aOk && bOk) {
    const safeW = Math.max(1, width);
    const safeH = Math.max(1, height);
    const ax = a.x * safeW;
    const ay = a.y * safeH;
    const bx = b.x * safeW;
    const by = b.y * safeH;
    const dx = bx - ax;
    const dy = by - ay;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) {
      return { x: a.x, y: a.y, confidence: Math.min(landmarkScore(a), landmarkScore(b)) };
    }
    const nx = -dy / len;
    const ny = dx / len;
    const px = ax + anchor.t * dx + anchor.perp * len * nx;
    const py = ay + anchor.t * dy + anchor.perp * len * ny;
    return {
      x: Math.max(0, Math.min(1, px / safeW)),
      y: Math.max(0, Math.min(1, py / safeH)),
      confidence: Math.min(landmarkScore(a), landmarkScore(b)),
    };
  }
  if (aOk && anchor.t <= 0.6) {
    return { x: a.x, y: a.y, confidence: landmarkScore(a) * 0.7 };
  }
  if (bOk && anchor.t >= 0.4) {
    return { x: b.x, y: b.y, confidence: landmarkScore(b) * 0.7 };
  }
  return null;
}

/**
 * Resolves a pinpoint anatomical target from a user's tap/loupe coordinate on a frame with landmarks.
 * - When `snapToJoint` is true and a visible joint is within `snapRadiusNorm`, snaps to that exact joint.
 * - Otherwise anchors the exact tapped pixel to the closest visible body segment so it moves cleanly with the athlete.
 */
export function createPinpointAnatomicalTarget(
  tapXNorm: number,
  tapYNorm: number,
  landmarks: readonly NormalizedLandmark[],
  width: number,
  height: number,
  options?: { snapToJoint?: boolean; snapRadiusNorm?: number },
): TrackedPointSource | null {
  if (landmarks.length < 29) return null;
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const minDim = Math.min(safeW, safeH);
  const tx = tapXNorm * safeW;
  const ty = tapYNorm * safeH;

  if (options?.snapToJoint) {
    const snapPx = (options.snapRadiusNorm ?? 0.038) * minDim;
    let bestJoint: AnatomicalLandmarkPoint | null = null;
    let bestDist = Infinity;
    for (const pointName of INDIVIDUAL_LANDMARK_POINTS) {
      const idx = LANDMARK_POINT_TO_MP[pointName];
      if (typeof idx !== 'number') continue;
      const lm = landmarks[idx];
      if (!isLandmarkUsable(lm)) continue;
      const d = Math.hypot(lm.x * safeW - tx, lm.y * safeH - ty);
      if (d <= snapPx && d < bestDist) {
        bestDist = d;
        bestJoint = pointName;
      }
    }
    if (bestJoint) return bestJoint;
  }

  let bestSeg: { a: number; b: number; t: number; perp: number; dist: number } | null = null;
  for (const [aIdx, bIdx] of ANATOMICAL_SEGMENTS) {
    const a = landmarks[aIdx];
    const b = landmarks[bIdx];
    if (!isLandmarkUsable(a) || !isLandmarkUsable(b)) continue;
    const ax = a.x * safeW;
    const ay = a.y * safeH;
    const bx = b.x * safeW;
    const by = b.y * safeH;
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 16) continue;
    const len = Math.sqrt(lenSq);
    const rawT = ((tx - ax) * dx + (ty - ay) * dy) / lenSq;
    const clampedOnSeg = Math.max(0, Math.min(1, rawT));
    const projX = ax + clampedOnSeg * dx;
    const projY = ay + clampedOnSeg * dy;
    const distToSeg = Math.hypot(tx - projX, ty - projY);

    // Compute exact signed perpendicular offset relative to unclamped t (clamped to [-0.5, 1.5]).
    const t = Math.max(-0.5, Math.min(1.5, rawT));
    const nx = -dy / len;
    const ny = dx / len;
    const perpPx = (tx - (ax + t * dx)) * nx + (ty - (ay + t * dy)) * ny;
    const perp = Math.max(-1.0, Math.min(1.0, perpPx / len));

    if (!bestSeg || distToSeg < bestSeg.dist) {
      bestSeg = { a: aIdx, b: bIdx, t, perp, dist: distToSeg };
    }
  }

  if (bestSeg) {
    return encodeSegmentAnchor(bestSeg.a, bestSeg.b, bestSeg.t, bestSeg.perp);
  }

  // Fallback to closest individual landmark if no full segment is visible.
  let nearest: AnatomicalLandmarkPoint | null = null;
  let nearestDist = Infinity;
  for (const pointName of INDIVIDUAL_LANDMARK_POINTS) {
    const idx = LANDMARK_POINT_TO_MP[pointName];
    if (typeof idx !== 'number') continue;
    const lm = landmarks[idx];
    if (!isLandmarkUsable(lm)) continue;
    const d = Math.hypot(lm.x * safeW - tx, lm.y * safeH - ty);
    if (d < nearestDist) {
      nearestDist = d;
      nearest = pointName;
    }
  }
  return nearest;
}

/**
 * Single source of truth for resolving a tracked point on a raw frame.
 * Used identically by signal extraction, live tracking, video replay, and pinpoint preview.
 */
export function resolveTrackedPointOnFrame(
  frame: Pick<VbtRawFrame, 'width' | 'height' | 'landmarks' | 'equipment'>,
  preferredPoint: TrackedPointSource,
  trackingTarget: TrackingTarget,
  archetype: VbtArchetype,
): {
  point: { x: number; y: number; confidence: number } | null;
  source: TrackedPointSource;
  usedEquipmentFallback: boolean;
} {
  const { width, height, landmarks } = frame;
  const hasPose = landmarks.length >= 29;
  const wantsEquipment = trackingTarget === 'equipment' || trackingTarget === 'marker';

  if (wantsEquipment && frame.equipment && frame.equipment.confidence >= MIN_EQUIPMENT_CONFIDENCE) {
    return {
      point: { x: frame.equipment.x, y: frame.equipment.y, confidence: frame.equipment.confidence },
      source: frame.equipment.source === 'marker' ? 'visual_marker' : 'barbell_plate',
      usedEquipmentFallback: false,
    };
  }

  const usedEquipmentFallback = wantsEquipment;
  if (!hasPose) {
    return { point: null, source: preferredPoint, usedEquipmentFallback };
  }

  const shoulder = bilateralPoint(landmarks, MP.leftShoulder, MP.rightShoulder);
  const hip = bilateralPoint(landmarks, MP.leftHip, MP.rightHip);
  const wrist = bilateralPoint(landmarks, MP.leftWrist, MP.rightWrist);

  // If falling back from equipment/marker, use the archetype's anatomical proxy.
  if (wantsEquipment || isEquipmentTrackedPoint(preferredPoint)) {
    if (archetype === 'squat') {
      return { point: hip ?? shoulder, source: hip ? 'hip_midpoint' : 'shoulder_midpoint', usedEquipmentFallback };
    }
    if (wantsEquipment && (archetype === 'bench_press' || archetype === 'deadlift')) {
      return { point: wrist ?? shoulder, source: wrist ? 'wrist_midpoint' : 'shoulder_midpoint', usedEquipmentFallback };
    }
    return { point: shoulder, source: 'shoulder_midpoint', usedEquipmentFallback };
  }

  // 1. Custom segment-anchored pinpoint target.
  const seg = parseSegmentAnchor(preferredPoint);
  if (seg) {
    const resolved = resolveSegmentAnchorPoint(landmarks, seg, width, height);
    if (resolved) return { point: resolved, source: preferredPoint, usedEquipmentFallback };
    return { point: shoulder ?? hip, source: shoulder ? 'shoulder_midpoint' : 'hip_midpoint', usedEquipmentFallback };
  }

  // 2. Named legacy presets.
  if (preferredPoint === 'hip_midpoint') {
    return { point: hip ?? shoulder, source: hip ? 'hip_midpoint' : 'shoulder_midpoint', usedEquipmentFallback };
  }
  if (preferredPoint === 'wrist_midpoint') {
    return { point: wrist ?? shoulder, source: wrist ? 'wrist_midpoint' : 'shoulder_midpoint', usedEquipmentFallback };
  }
  if (preferredPoint === 'torso_centroid') {
    if (shoulder && hip) {
      return {
        point: {
          x: shoulder.x * 0.65 + hip.x * 0.35,
          y: shoulder.y * 0.65 + hip.y * 0.35,
          confidence: Math.min(shoulder.confidence, hip.confidence),
        },
        source: 'torso_centroid',
        usedEquipmentFallback,
      };
    }
    return { point: shoulder ?? hip, source: shoulder ? 'shoulder_midpoint' : 'hip_midpoint', usedEquipmentFallback };
  }
  if (preferredPoint === 'shoulder_midpoint') {
    return { point: shoulder, source: 'shoulder_midpoint', usedEquipmentFallback };
  }

  // 3. Additional bilateral midpoints & individual left/right landmarks.
  const mapped = LANDMARK_POINT_TO_MP[preferredPoint as AnatomicalLandmarkPoint];
  if (Array.isArray(mapped)) {
    const pt = bilateralPoint(landmarks, mapped[0], mapped[1]);
    if (pt) return { point: pt, source: preferredPoint, usedEquipmentFallback };
  } else if (typeof mapped === 'number') {
    const pt = singleLandmarkPoint(landmarks, mapped);
    if (pt) return { point: pt, source: preferredPoint, usedEquipmentFallback };
  }

  // Final anatomical fallback if the chosen joint is occluded in this frame.
  if (archetype === 'squat') {
    return { point: hip ?? shoulder, source: hip ? 'hip_midpoint' : 'shoulder_midpoint', usedEquipmentFallback };
  }
  return { point: shoulder ?? hip, source: shoulder ? 'shoulder_midpoint' : 'hip_midpoint', usedEquipmentFallback };
}

/** Formats any tracked point (preset, individual joint, or segment-anchored pinpoint) for localized display. */
export function formatTrackedPointLabel(
  point: TrackedPointSource,
  t: (key: string, opts?: Record<string, unknown>) => string,
): string {
  const seg = parseSegmentAnchor(point);
  if (seg) {
    const aName = MP_INDEX_TO_POINT[seg.anchorA];
    const bName = MP_INDEX_TO_POINT[seg.anchorB];
    const aLabel = aName ? t(`vbt.trackedPoints.${aName}`) : `#${seg.anchorA}`;
    const bLabel = bName ? t(`vbt.trackedPoints.${bName}`) : `#${seg.anchorB}`;
    const pct = Math.max(0, Math.min(100, Math.round(seg.t * 100)));
    return t('vbt.trackedPoints.customPinpoint', { a: aLabel, b: bLabel, pct });
  }
  return t(`vbt.trackedPoints.${point}`);
}
