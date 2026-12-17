import { isLandmarkUsable } from './trackedPoint';
import { MP, type NormalizedLandmark } from './types';

export type VbtGesturePreset = 'one_hand_toggle' | 'raise_and_cross' | 'wave_toggle';

export type VbtDetectedGesture = 'one_hand_raised' | 'cross_arms' | 'wave_hand';

export type VbtGestureAction = 'start' | 'stop';

export interface VbtHandGestureConfig {
  enabled: boolean;
  preset: VbtGesturePreset;
  /** Continuous hold duration (ms) before hold-based gestures fire. */
  holdDurationMs: number;
  /** Optional countdown (seconds) after start gesture before recording begins. */
  startDelaySec: number;
  /** Minimum cooldown (ms) after any trigger before another gesture can fire. */
  cooldownMs: number;
}

export const DEFAULT_VBT_GESTURE_CONFIG: VbtHandGestureConfig = {
  enabled: true,
  preset: 'one_hand_toggle',
  holdDurationMs: 1200,
  startDelaySec: 2,
  cooldownMs: 3000,
};

export interface VbtGestureFrameStatus {
  /** Gesture currently being held/performed toward a trigger, if any. */
  activeGesture: VbtDetectedGesture | null;
  /** Action that will fire when progress reaches 1. */
  pendingAction: VbtGestureAction | null;
  /** 0..1 completion progress for live HUD feedback. */
  progress: number;
  /** Non-null on the exact frame a gesture completes and fires an action. */
  triggeredAction: VbtGestureAction | null;
  /** Timestamp when the triggered gesture began (used to trim trailing stop-gesture frames). */
  gestureStartedAtMs: number | null;
  /** Remaining cooldown in ms (0 when ready). */
  cooldownRemainingMs: number;
}

interface BodyGeometry {
  shoulderMidY: number;
  shoulderWidth: number;
  torsoHeight: number;
  headY: number;
  shoulderDir: number;
  leftShoulder: NormalizedLandmark;
  rightShoulder: NormalizedLandmark;
  bothShouldersUsable: boolean;
  isSideView: boolean;
}

const DROPOUT_GRACE_MS = 220;
const WAVE_WINDOW_MS = 1800;
const WAVE_SWINGS_REQUIRED = 3;

function isSoftVisible(lm: NormalizedLandmark | undefined): lm is NormalizedLandmark {
  return Boolean(lm && Number.isFinite(lm.x) && Number.isFinite(lm.y) && lm.visibility >= 0.2 && lm.presence >= 0.2);
}

function extractBodyGeometry(landmarks: readonly NormalizedLandmark[]): BodyGeometry | null {
  if (landmarks.length < 25) return null;
  const ls = landmarks[MP.leftShoulder];
  const rs = landmarks[MP.rightShoulder];
  const lOk = isLandmarkUsable(ls);
  const rOk = isLandmarkUsable(rs);
  if (!lOk && !rOk) return null;

  const effLs = lOk ? ls : rs;
  const effRs = rOk ? rs : ls;
  const shoulderMidY = lOk && rOk ? (ls.y + rs.y) / 2 : effLs.y;
  const shoulderDx = effRs.x - effLs.x;
  const rawShoulderSpan = lOk && rOk ? Math.abs(shoulderDx) : 0;
  const shoulderWidth = Math.max(0.06, rawShoulderSpan);
  const shoulderDir = shoulderDx >= 0 ? 1 : -1;

  const lh = landmarks[MP.leftHip];
  const rh = landmarks[MP.rightHip];
  let hipY: number | null = null;
  if (isLandmarkUsable(lh) && isLandmarkUsable(rh)) {
    hipY = (lh.y + rh.y) / 2;
  } else if (isLandmarkUsable(lh)) {
    hipY = lh.y;
  } else if (isLandmarkUsable(rh)) {
    hipY = rh.y;
  }

  const rawTorso = hipY !== null ? hipY - shoulderMidY : shoulderWidth * 1.45;
  const torsoHeight = Math.max(0.08, Math.min(0.65, rawTorso > 0.05 ? rawTorso : shoulderWidth * 1.45));

  const nose = landmarks[MP.nose];
  const lEar = landmarks[MP.leftEar];
  const rEar = landmarks[MP.rightEar];
  const headY = isLandmarkUsable(nose)
    ? nose.y
    : isLandmarkUsable(lEar)
      ? lEar.y
      : isLandmarkUsable(rEar)
        ? rEar.y
        : shoulderMidY - torsoHeight * 0.35;

  const isSideView = !(lOk && rOk) || rawShoulderSpan < torsoHeight * 0.28;

  return {
    shoulderMidY,
    shoulderWidth,
    torsoHeight,
    headY,
    shoulderDir,
    leftShoulder: effLs,
    rightShoulder: effRs,
    bothShouldersUsable: lOk && rOk,
    isSideView,
  };
}

/**
 * Detects a single arm raised clearly overhead while the opposite arm stays down.
 * Works in both front/back views and side/profile views (where the far-side shoulder or wrist
 * may be partially occluded), while staying immune to bilateral overhead pull-up dead hangs.
 */
export function detectOneHandRaised(
  landmarks: readonly NormalizedLandmark[],
  options?: { allowLowerForWave?: boolean },
): { side: 'left' | 'right'; wrist: NormalizedLandmark } | null {
  const body = extractBodyGeometry(landmarks);
  if (!body) return null;

  const lw = landmarks[MP.leftWrist];
  const rw = landmarks[MP.rightWrist];
  const le = landmarks[MP.leftElbow];
  const re = landmarks[MP.rightElbow];

  const lwOk = isLandmarkUsable(lw);
  const rwOk = isLandmarkUsable(rw);
  if (!lwOk && !rwOk) return null;

  const minAboveShoulder = options?.allowLowerForWave ? body.torsoHeight * 0.22 : body.torsoHeight * 0.32;
  const headMargin = options?.allowLowerForWave ? body.torsoHeight * 0.08 : -body.torsoHeight * 0.04;
  const minDownBelowShoulder = body.torsoHeight * 0.24;

  const isRaised = (wrist: NormalizedLandmark, elbow: NormalizedLandmark | undefined, shoulder: NormalizedLandmark) => {
    const highEnough =
      wrist.y < shoulder.y - minAboveShoulder &&
      wrist.y < body.headY + headMargin;
    if (!highEnough) return false;
    if (isLandmarkUsable(elbow) && elbow.y > shoulder.y + body.torsoHeight * 0.18) {
      return false;
    }
    return true;
  };

  const isDown = (wrist: NormalizedLandmark, shoulder: NormalizedLandmark) =>
    wrist.y > shoulder.y + minDownBelowShoulder;

  const isOppositeArmConfirmedDownInSideView = (
    oppWrist: NormalizedLandmark | undefined,
    oppElbow: NormalizedLandmark | undefined,
    oppShoulder: NormalizedLandmark,
  ): boolean => {
    if (isSoftVisible(oppWrist)) {
      return oppWrist.y > oppShoulder.y + minDownBelowShoulder * 0.75;
    }
    if (isSoftVisible(oppElbow)) {
      return oppElbow.y > oppShoulder.y + body.torsoHeight * 0.12;
    }
    return false;
  };

  if (lwOk && rwOk) {
    const leftUp = isRaised(lw, le, body.leftShoulder);
    const rightUp = isRaised(rw, re, body.rightShoulder);
    const leftDown = isDown(lw, body.leftShoulder);
    const rightDown = isDown(rw, body.rightShoulder);

    if (leftUp && rightDown && !rightUp) {
      return { side: 'left', wrist: lw };
    }
    if (rightUp && leftDown && !leftUp) {
      return { side: 'right', wrist: rw };
    }
    return null;
  }

  // Single-wrist path for side/profile view where far wrist is occluded.
  if (body.isSideView || options?.allowLowerForWave) {
    if (lwOk && isRaised(lw, le, body.leftShoulder)) {
      if (options?.allowLowerForWave || isOppositeArmConfirmedDownInSideView(rw, re, body.rightShoulder)) {
        return { side: 'left', wrist: lw };
      }
    }
    if (rwOk && isRaised(rw, re, body.rightShoulder)) {
      if (options?.allowLowerForWave || isOppositeArmConfirmedDownInSideView(lw, le, body.leftShoulder)) {
        return { side: 'right', wrist: rw };
      }
    }
  }
  return null;
}

/**
 * Detects forearms crossed in an "X" in front of the chest (wrists swapped past midline).
 */
export function detectCrossArms(landmarks: readonly NormalizedLandmark[]): boolean {
  const body = extractBodyGeometry(landmarks);
  if (!body || !body.bothShouldersUsable || body.isSideView) return false;

  const lw = landmarks[MP.leftWrist];
  const rw = landmarks[MP.rightWrist];
  const le = landmarks[MP.leftElbow];
  const re = landmarks[MP.rightElbow];
  if (!isLandmarkUsable(lw) || !isLandmarkUsable(rw) || !isLandmarkUsable(le) || !isLandmarkUsable(re)) {
    return false;
  }

  // Uncrossed arms have (rw.x - lw.x) * shoulderDir > 0; crossed arms flip the sign clearly.
  const crossedGap = (rw.x - lw.x) * body.shoulderDir;
  if (crossedGap > -body.shoulderWidth * 0.12) return false;

  // Both wrists must lie in the chest/shoulder band (neither overhead nor hanging by thighs).
  const minY = body.headY - body.torsoHeight * 0.05;
  const maxY = body.shoulderMidY + body.torsoHeight * 0.72;
  if (lw.y < minY || lw.y > maxY || rw.y < minY || rw.y > maxY) return false;

  // Elbows stay below shoulder line, distinguishing an X across chest from arms behind head.
  const elbowFloor = body.shoulderMidY - body.torsoHeight * 0.05;
  if (le.y < elbowFloor || re.y < elbowFloor) return false;

  // Keep wrists within reasonable horizontal envelope around the shoulders.
  const minX = Math.min(body.leftShoulder.x, body.rightShoulder.x) - body.shoulderWidth * 0.45;
  const maxX = Math.max(body.leftShoulder.x, body.rightShoulder.x) + body.shoulderWidth * 0.45;
  if (lw.x < minX || lw.x > maxX || rw.x < minX || rw.x > maxX) return false;

  return true;
}

export function expectedGestureForState(
  preset: VbtGesturePreset,
  isRecording: boolean,
): VbtDetectedGesture {
  switch (preset) {
    case 'one_hand_toggle':
      return 'one_hand_raised';
    case 'raise_and_cross':
      return isRecording ? 'cross_arms' : 'one_hand_raised';
    case 'wave_toggle':
      return 'wave_hand';
  }
}

export function sanitizeVbtGestureConfig(raw: unknown): VbtHandGestureConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_VBT_GESTURE_CONFIG };
  const obj = raw as Record<string, unknown>;
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : DEFAULT_VBT_GESTURE_CONFIG.enabled;
  const preset: VbtGesturePreset =
    obj.preset === 'one_hand_toggle' || obj.preset === 'raise_and_cross' || obj.preset === 'wave_toggle'
      ? obj.preset
      : DEFAULT_VBT_GESTURE_CONFIG.preset;
  const holdDurationMs =
    typeof obj.holdDurationMs === 'number' && Number.isFinite(obj.holdDurationMs)
      ? Math.max(500, Math.min(3000, Math.round(obj.holdDurationMs)))
      : DEFAULT_VBT_GESTURE_CONFIG.holdDurationMs;
  const startDelaySec =
    typeof obj.startDelaySec === 'number' && Number.isFinite(obj.startDelaySec)
      ? Math.max(0, Math.min(10, Math.round(obj.startDelaySec)))
      : DEFAULT_VBT_GESTURE_CONFIG.startDelaySec;
  const cooldownMs =
    typeof obj.cooldownMs === 'number' && Number.isFinite(obj.cooldownMs)
      ? Math.max(1000, Math.min(10000, Math.round(obj.cooldownMs)))
      : DEFAULT_VBT_GESTURE_CONFIG.cooldownMs;
  return { enabled, preset, holdDurationMs, startDelaySec, cooldownMs };
}

/**
 * Stateful, causal hand-gesture detector for hands-free live VBT start/stop.
 * Feeds directly off MediaPipe Pose 33-landmark live stream frames (no extra model required).
 */
export class VbtHandGestureDetector {
  private config: VbtHandGestureConfig;
  private cooldownUntilMs = 0;

  // Hold state (one_hand_raised / cross_arms)
  private holdGesture: 'one_hand_raised' | 'cross_arms' | null = null;
  private holdSide: 'left' | 'right' | null = null;
  private holdStartedAtMs: number | null = null;
  private holdLastSeenAtMs: number | null = null;
  private holdAnchor: { x: number; y: number } | null = null;

  // Wave state (wave_hand)
  private waveSide: 'left' | 'right' | null = null;
  private waveSamples: { ts: number; x: number }[] = [];
  private waveLastSeenAtMs: number | null = null;

  constructor(config?: Partial<VbtHandGestureConfig>) {
    this.config = sanitizeVbtGestureConfig({ ...DEFAULT_VBT_GESTURE_CONFIG, ...config });
  }

  updateConfig(next: Partial<VbtHandGestureConfig>): void {
    const merged = sanitizeVbtGestureConfig({ ...this.config, ...next });
    const presetChanged = merged.preset !== this.config.preset;
    this.config = merged;
    if (presetChanged || !merged.enabled) {
      this.resetGestureProgress();
    }
  }

  getConfig(): VbtHandGestureConfig {
    return { ...this.config };
  }

  /** Resets active gesture tracking and optionally arms a cooldown (e.g. after manual start/stop). */
  reset(nowMs?: number): void {
    this.resetGestureProgress();
    if (typeof nowMs === 'number' && Number.isFinite(nowMs)) {
      this.cooldownUntilMs = nowMs + this.config.cooldownMs;
    } else {
      this.cooldownUntilMs = 0;
    }
  }

  private resetGestureProgress(): void {
    this.holdGesture = null;
    this.holdSide = null;
    this.holdStartedAtMs = null;
    this.holdLastSeenAtMs = null;
    this.holdAnchor = null;
    this.waveSide = null;
    this.waveSamples = [];
    this.waveLastSeenAtMs = null;
  }

  pushFrame(
    landmarks: readonly NormalizedLandmark[],
    timestampMs: number,
    isRecording: boolean,
  ): VbtGestureFrameStatus {
    if (!this.config.enabled) {
      return {
        activeGesture: null,
        pendingAction: null,
        progress: 0,
        triggeredAction: null,
        gestureStartedAtMs: null,
        cooldownRemainingMs: 0,
      };
    }

    if (timestampMs < this.cooldownUntilMs) {
      this.resetGestureProgress();
      return {
        activeGesture: null,
        pendingAction: null,
        progress: 0,
        triggeredAction: null,
        gestureStartedAtMs: null,
        cooldownRemainingMs: Math.max(0, Math.round(this.cooldownUntilMs - timestampMs)),
      };
    }

    const targetGesture = expectedGestureForState(this.config.preset, isRecording);
    const pendingAction: VbtGestureAction = isRecording ? 'stop' : 'start';

    if (targetGesture === 'wave_hand') {
      return this.processWave(landmarks, timestampMs, pendingAction);
    }

    return this.processHold(landmarks, timestampMs, targetGesture, pendingAction);
  }

  private processHold(
    landmarks: readonly NormalizedLandmark[],
    timestampMs: number,
    target: 'one_hand_raised' | 'cross_arms',
    pendingAction: VbtGestureAction,
  ): VbtGestureFrameStatus {
    const body = extractBodyGeometry(landmarks);
    let matched = false;
    let side: 'left' | 'right' | null = null;
    let anchor: { x: number; y: number } | null = null;

    if (target === 'one_hand_raised') {
      const raised = detectOneHandRaised(landmarks);
      if (raised) {
        matched = true;
        side = raised.side;
        anchor = { x: raised.wrist.x, y: raised.wrist.y };
      }
    } else if (detectCrossArms(landmarks)) {
      matched = true;
      const lw = landmarks[MP.leftWrist];
      const rw = landmarks[MP.rightWrist];
      anchor = { x: (lw.x + rw.x) / 2, y: (lw.y + rw.y) / 2 };
    }

    if (!matched) {
      if (
        this.holdGesture === target &&
        this.holdStartedAtMs !== null &&
        this.holdLastSeenAtMs !== null &&
        timestampMs - this.holdLastSeenAtMs <= DROPOUT_GRACE_MS
      ) {
        const progress = Math.min(0.99, (timestampMs - this.holdStartedAtMs) / this.config.holdDurationMs);
        return {
          activeGesture: target,
          pendingAction,
          progress,
          triggeredAction: null,
          gestureStartedAtMs: this.holdStartedAtMs,
          cooldownRemainingMs: 0,
        };
      }
      this.resetGestureProgress();
      return {
        activeGesture: null,
        pendingAction: null,
        progress: 0,
        triggeredAction: null,
        gestureStartedAtMs: null,
        cooldownRemainingMs: 0,
      };
    }

    const maxDrift = (body?.torsoHeight ?? 0.25) * 0.42;
    const drifted =
      this.holdAnchor !== null &&
      anchor !== null &&
      Math.hypot(anchor.x - this.holdAnchor.x, anchor.y - this.holdAnchor.y) > maxDrift;

    if (this.holdGesture !== target || this.holdSide !== side || drifted || this.holdStartedAtMs === null) {
      this.holdGesture = target;
      this.holdSide = side;
      this.holdStartedAtMs = timestampMs;
      this.holdAnchor = anchor;
    }
    this.holdLastSeenAtMs = timestampMs;

    const elapsed = Math.max(0, timestampMs - this.holdStartedAtMs);
    const progress = Math.min(1, elapsed / this.config.holdDurationMs);

    if (elapsed >= this.config.holdDurationMs) {
      const startedAt = this.holdStartedAtMs;
      this.cooldownUntilMs = timestampMs + this.config.cooldownMs;
      this.resetGestureProgress();
      return {
        activeGesture: target,
        pendingAction,
        progress: 1,
        triggeredAction: pendingAction,
        gestureStartedAtMs: startedAt,
        cooldownRemainingMs: this.config.cooldownMs,
      };
    }

    return {
      activeGesture: target,
      pendingAction,
      progress,
      triggeredAction: null,
      gestureStartedAtMs: this.holdStartedAtMs,
      cooldownRemainingMs: 0,
    };
  }

  private processWave(
    landmarks: readonly NormalizedLandmark[],
    timestampMs: number,
    pendingAction: VbtGestureAction,
  ): VbtGestureFrameStatus {
    const body = extractBodyGeometry(landmarks);
    const raised = detectOneHandRaised(landmarks, { allowLowerForWave: true });

    if (!raised || !body) {
      if (this.waveLastSeenAtMs !== null && timestampMs - this.waveLastSeenAtMs <= DROPOUT_GRACE_MS) {
        const swings = this.countWaveSwings(0.05);
        return {
          activeGesture: swings > 0 ? 'wave_hand' : null,
          pendingAction: swings > 0 ? pendingAction : null,
          progress: Math.min(0.95, swings / WAVE_SWINGS_REQUIRED),
          triggeredAction: null,
          gestureStartedAtMs: this.waveSamples[0]?.ts ?? null,
          cooldownRemainingMs: 0,
        };
      }
      this.resetGestureProgress();
      return {
        activeGesture: null,
        pendingAction: null,
        progress: 0,
        triggeredAction: null,
        gestureStartedAtMs: null,
        cooldownRemainingMs: 0,
      };
    }

    if (this.waveSide !== raised.side) {
      this.waveSide = raised.side;
      this.waveSamples = [];
    }
    this.waveLastSeenAtMs = timestampMs;
    this.waveSamples.push({ ts: timestampMs, x: raised.wrist.x });
    const cutoff = timestampMs - WAVE_WINDOW_MS;
    while (this.waveSamples.length > 0 && this.waveSamples[0].ts < cutoff) {
      this.waveSamples.shift();
    }

    const minSwingAmp = body.isSideView
      ? Math.max(0.04, body.torsoHeight * 0.18)
      : Math.max(0.045, body.shoulderWidth * 0.4);
    const swings = this.countWaveSwings(minSwingAmp);
    const progress = Math.min(1, swings / WAVE_SWINGS_REQUIRED);

    if (swings >= WAVE_SWINGS_REQUIRED) {
      const startedAt = this.waveSamples[0]?.ts ?? timestampMs;
      this.cooldownUntilMs = timestampMs + this.config.cooldownMs;
      this.resetGestureProgress();
      return {
        activeGesture: 'wave_hand',
        pendingAction,
        progress: 1,
        triggeredAction: pendingAction,
        gestureStartedAtMs: startedAt,
        cooldownRemainingMs: this.config.cooldownMs,
      };
    }

    return {
      activeGesture: 'wave_hand',
      pendingAction,
      progress,
      triggeredAction: null,
      gestureStartedAtMs: this.waveSamples[0]?.ts ?? null,
      cooldownRemainingMs: 0,
    };
  }

  /** Counts distinct horizontal sweeps exceeding `minAmp` within the sliding wave window. */
  private countWaveSwings(minAmp: number): number {
    if (this.waveSamples.length < 3) return 0;
    let swings = 0;
    let dir: -1 | 0 | 1 = 0;
    let extremeX = this.waveSamples[0].x;

    for (let i = 1; i < this.waveSamples.length; i += 1) {
      const x = this.waveSamples[i].x;
      if (dir === 0) {
        if (x - extremeX >= minAmp) {
          dir = 1;
          extremeX = x;
          swings += 1;
        } else if (extremeX - x >= minAmp) {
          dir = -1;
          extremeX = x;
          swings += 1;
        }
      } else if (dir === 1) {
        if (x > extremeX) {
          extremeX = x;
        } else if (extremeX - x >= minAmp) {
          dir = -1;
          extremeX = x;
          swings += 1;
        }
      } else {
        if (x < extremeX) {
          extremeX = x;
        } else if (x - extremeX >= minAmp) {
          dir = 1;
          extremeX = x;
          swings += 1;
        }
      }
    }
    return swings;
  }
}
