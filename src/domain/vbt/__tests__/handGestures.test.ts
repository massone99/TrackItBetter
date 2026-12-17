import {
  detectCameraFraming,
  detectCrossArms,
  detectOneHandRaised,
  detectOpenHandTowardCamera,
  sanitizeVbtGestureConfig,
  VbtHandGestureDetector,
} from '../handGestures';
import { MP, type NormalizedLandmark } from '../types';

function makePose(overrides: Partial<Record<number, Partial<NormalizedLandmark>>> = {}): NormalizedLandmark[] {
  const base: NormalizedLandmark[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0.95,
    presence: 0.95,
  }));

  // Neutral standing pose (normalized y increases downward)
  base[MP.nose] = { x: 0.5, y: 0.25, z: 0, visibility: 0.95, presence: 0.95 };
  base[MP.leftShoulder] = { x: 0.42, y: 0.35, z: 0, visibility: 0.95, presence: 0.95 };
  base[MP.rightShoulder] = { x: 0.58, y: 0.35, z: 0, visibility: 0.95, presence: 0.95 };
  base[MP.leftElbow] = { x: 0.38, y: 0.48, z: 0, visibility: 0.95, presence: 0.95 };
  base[MP.rightElbow] = { x: 0.62, y: 0.48, z: 0, visibility: 0.95, presence: 0.95 };
  base[MP.leftWrist] = { x: 0.36, y: 0.6, z: 0, visibility: 0.95, presence: 0.95 };
  base[MP.rightWrist] = { x: 0.64, y: 0.6, z: 0, visibility: 0.95, presence: 0.95 };
  base[MP.leftHip] = { x: 0.44, y: 0.6, z: 0, visibility: 0.95, presence: 0.95 };
  base[MP.rightHip] = { x: 0.56, y: 0.6, z: 0, visibility: 0.95, presence: 0.95 };

  for (const [idxStr, patch] of Object.entries(overrides)) {
    const idx = Number(idxStr);
    if (patch && base[idx]) {
      base[idx] = { ...base[idx], ...patch };
    }
  }
  return base;
}

const oneRightHandUp = (wristX = 0.62) =>
  makePose({
    [MP.rightElbow]: { x: 0.62, y: 0.24 },
    [MP.rightWrist]: { x: wristX, y: 0.12 },
  });

const bothHandsDeadHang = () =>
  makePose({
    [MP.leftElbow]: { x: 0.4, y: 0.22 },
    [MP.rightElbow]: { x: 0.6, y: 0.22 },
    [MP.leftWrist]: { x: 0.4, y: 0.1 },
    [MP.rightWrist]: { x: 0.6, y: 0.1 },
  });

const crossedArmsPose = () =>
  makePose({
    [MP.leftElbow]: { x: 0.4, y: 0.48 },
    [MP.rightElbow]: { x: 0.6, y: 0.48 },
    [MP.leftWrist]: { x: 0.57, y: 0.39 },
    [MP.rightWrist]: { x: 0.43, y: 0.39 },
  });

describe('VBT hand gesture detection', () => {
  it('detects one hand raised while rejecting bilateral pull-up hangs and occluded wrists', () => {
    expect(detectOneHandRaised(makePose())).toBeNull();
    expect(detectOneHandRaised(oneRightHandUp())?.side).toBe('right');
    expect(detectOneHandRaised(bothHandsDeadHang())).toBeNull();

    // Side-on occluded opposite wrist must NOT false-trigger
    const occludedOpposite = makePose({
      [MP.rightElbow]: { x: 0.62, y: 0.24 },
      [MP.rightWrist]: { x: 0.62, y: 0.12 },
      [MP.leftWrist]: { visibility: 0.1, presence: 0.1 },
    });
    expect(detectOneHandRaised(occludedOpposite)).toBeNull();
  });

  it('detects crossed arms regardless of camera mirroring', () => {
    expect(detectCrossArms(makePose())).toBe(false);
    expect(detectCrossArms(bothHandsDeadHang())).toBe(false);
    expect(detectCrossArms(crossedArmsPose())).toBe(true);

    // Mirrored (front camera) shoulders & wrists
    const mirroredCross = makePose({
      [MP.leftShoulder]: { x: 0.58, y: 0.35 },
      [MP.rightShoulder]: { x: 0.42, y: 0.35 },
      [MP.leftElbow]: { x: 0.6, y: 0.48 },
      [MP.rightElbow]: { x: 0.4, y: 0.48 },
      [MP.leftWrist]: { x: 0.43, y: 0.39 },
      [MP.rightWrist]: { x: 0.57, y: 0.39 },
    });
    expect(detectCrossArms(mirroredCross)).toBe(true);
  });

  it('triggers start and stop with one_hand_toggle, honours hold duration, dropout grace, and cooldown', () => {
    const detector = new VbtHandGestureDetector({
      enabled: true,
      preset: 'one_hand_toggle',
      holdDurationMs: 1000,
      cooldownMs: 2500,
    });

    // Hold for 500 ms -> ~50% progress, not triggered
    expect(detector.pushFrame(oneRightHandUp(), 1000, false).progress).toBe(0);
    const mid = detector.pushFrame(oneRightHandUp(), 1500, false);
    expect(mid.progress).toBeCloseTo(0.5, 1);
    expect(mid.triggeredAction).toBeNull();

    // Brief 120 ms landmark dropout does not reset hold
    const dropped = detector.pushFrame([], 1620, false);
    expect(dropped.activeGesture).toBe('one_hand_raised');
    expect(dropped.progress).toBeGreaterThan(0.5);

    // Complete 1000 ms hold -> triggers 'start'
    const start = detector.pushFrame(oneRightHandUp(), 2050, false);
    expect(start.triggeredAction).toBe('start');
    expect(start.gestureStartedAtMs).toBe(1000);

    // Immediately during cooldown -> ignored
    const cooling = detector.pushFrame(oneRightHandUp(), 3000, true);
    expect(cooling.triggeredAction).toBeNull();
    expect(cooling.cooldownRemainingMs).toBeGreaterThan(0);

    // Pull-up dead hang after cooldown -> never stops recording
    for (let ts = 5000; ts <= 7500; ts += 200) {
      expect(detector.pushFrame(bothHandsDeadHang(), ts, true).triggeredAction).toBeNull();
    }

    // Raise 1 hand after cooldown while recording -> triggers 'stop' with gestureStartedAtMs
    expect(detector.pushFrame(oneRightHandUp(), 8000, true).triggeredAction).toBeNull();
    const stop = detector.pushFrame(oneRightHandUp(), 9050, true);
    expect(stop.triggeredAction).toBe('stop');
    expect(stop.gestureStartedAtMs).toBe(8000);
  });

  it('supports raise_and_cross preset (raise to start, X arms to stop)', () => {
    const detector = new VbtHandGestureDetector({
      enabled: true,
      preset: 'raise_and_cross',
      holdDurationMs: 800,
      cooldownMs: 1500,
    });

    // Crossed arms does NOT start
    expect(detector.pushFrame(crossedArmsPose(), 1000, false).triggeredAction).toBeNull();
    expect(detector.pushFrame(crossedArmsPose(), 2000, false).triggeredAction).toBeNull();

    // Raised hand DOES start
    detector.pushFrame(oneRightHandUp(), 3000, false);
    expect(detector.pushFrame(oneRightHandUp(), 3850, false).triggeredAction).toBe('start');

    // Raised hand does NOT stop in raise_and_cross mode
    detector.pushFrame(oneRightHandUp(), 6000, true);
    expect(detector.pushFrame(oneRightHandUp(), 7200, true).triggeredAction).toBeNull();

    // Crossed arms DOES stop
    detector.pushFrame(crossedArmsPose(), 8000, true);
    const stop = detector.pushFrame(crossedArmsPose(), 8850, true);
    expect(stop.triggeredAction).toBe('stop');
    expect(stop.gestureStartedAtMs).toBe(8000);
  });

  it('supports wave_toggle preset (side-to-side overhead wave)', () => {
    const detector = new VbtHandGestureDetector({
      enabled: true,
      preset: 'wave_toggle',
      cooldownMs: 2000,
    });

    const waveX = [0.62, 0.72, 0.56, 0.74, 0.58];
    let triggered = false;
    waveX.forEach((x, i) => {
      const res = detector.pushFrame(oneRightHandUp(x), 1000 + i * 220, false);
      if (res.triggeredAction === 'start') triggered = true;
    });
    expect(triggered).toBe(true);
  });

  it('supports side-view one-hand raise and wave while rejecting side-view pull-up dead hangs', () => {
    // Side-view pose: right shoulder occluded, left shoulder visible, hips visible
    const sideBase = (overrides: Partial<Record<number, Partial<NormalizedLandmark>>> = {}) =>
      makePose({
        [MP.leftShoulder]: { x: 0.5, y: 0.35, visibility: 0.95, presence: 0.95 },
        [MP.rightShoulder]: { x: 0.52, y: 0.36, visibility: 0.2, presence: 0.2 },
        [MP.leftHip]: { x: 0.5, y: 0.6, visibility: 0.95, presence: 0.95 },
        [MP.rightHip]: { x: 0.51, y: 0.6, visibility: 0.25, presence: 0.25 },
        ...overrides,
      });

    // Side-view one hand raised (near left arm up, far right wrist occluded but far elbow clearly down)
    const sideOneHandUp = sideBase({
      [MP.leftElbow]: { x: 0.52, y: 0.24, visibility: 0.95, presence: 0.95 },
      [MP.leftWrist]: { x: 0.54, y: 0.12, visibility: 0.95, presence: 0.95 },
      [MP.rightElbow]: { x: 0.49, y: 0.49, visibility: 0.35, presence: 0.35 },
      [MP.rightWrist]: { x: 0.49, y: 0.58, visibility: 0.15, presence: 0.15 },
    });
    expect(detectOneHandRaised(sideOneHandUp)?.side).toBe('left');

    // Side-view pull-up dead hang (both arms overhead, far wrist occluded overhead) -> MUST NOT trigger
    const sideDeadHang = sideBase({
      [MP.leftElbow]: { x: 0.52, y: 0.22, visibility: 0.95, presence: 0.95 },
      [MP.leftWrist]: { x: 0.54, y: 0.1, visibility: 0.95, presence: 0.95 },
      [MP.rightElbow]: { x: 0.53, y: 0.23, visibility: 0.35, presence: 0.35 },
      [MP.rightWrist]: { x: 0.55, y: 0.11, visibility: 0.15, presence: 0.15 },
    });
    expect(detectOneHandRaised(sideDeadHang)).toBeNull();

    // Side-view wave works even when far arm is completely occluded
    const detector = new VbtHandGestureDetector({
      enabled: true,
      preset: 'wave_toggle',
      cooldownMs: 2000,
    });
    const waveX = [0.54, 0.64, 0.46, 0.65, 0.47];
    let triggered = false;
    waveX.forEach((x, i) => {
      const frame = sideBase({
        [MP.leftElbow]: { x: 0.52, y: 0.24, visibility: 0.95, presence: 0.95 },
        [MP.leftWrist]: { x, y: 0.14, visibility: 0.95, presence: 0.95 },
        [MP.rightElbow]: { visibility: 0.05, presence: 0.05 },
        [MP.rightWrist]: { visibility: 0.05, presence: 0.05 },
      });
      if (detector.pushFrame(frame, 1000 + i * 220, false).triggeredAction === 'start') {
        triggered = true;
      }
    });
    expect(triggered).toBe(true);
  });

  it('detects open hand pointed toward camera in front & side views while rejecting exercises and closed hands', () => {
    const openRightHandToCamera = makePose({
      [MP.rightElbow]: { x: 0.6, y: 0.42, z: -0.15 },
      [MP.rightWrist]: { x: 0.58, y: 0.36, z: -0.32 },
      [MP.rightIndex]: { x: 0.58, y: 0.31, z: -0.38 },
      [MP.rightPinky]: { x: 0.62, y: 0.33, z: -0.36 },
      [MP.rightThumb]: { x: 0.54, y: 0.34, z: -0.37 },
    });
    expect(detectOpenHandTowardCamera(openRightHandToCamera)?.side).toBe('right');
    expect(detectOpenHandTowardCamera(makePose())).toBeNull();
    expect(detectOpenHandTowardCamera(bothHandsDeadHang())).toBeNull();

    // Closed/collapsed fist at same depth should NOT trigger
    const closedHand = makePose({
      [MP.rightWrist]: { x: 0.58, y: 0.36, z: -0.32 },
      [MP.rightIndex]: { x: 0.585, y: 0.355, z: -0.33 },
      [MP.rightPinky]: { x: 0.585, y: 0.358, z: -0.33 },
      [MP.rightThumb]: { x: 0.58, y: 0.358, z: -0.33 },
    });
    expect(detectOpenHandTowardCamera(closedHand)).toBeNull();

    // Bilateral symmetric arms extended forward (e.g. dip/push-up/front squat) -> rejected
    const bothForward = makePose({
      [MP.leftWrist]: { x: 0.42, y: 0.36, z: -0.32 },
      [MP.leftIndex]: { x: 0.42, y: 0.31, z: -0.38 },
      [MP.leftPinky]: { x: 0.38, y: 0.33, z: -0.36 },
      [MP.leftThumb]: { x: 0.46, y: 0.34, z: -0.37 },
      [MP.rightWrist]: { x: 0.58, y: 0.36, z: -0.32 },
      [MP.rightIndex]: { x: 0.58, y: 0.31, z: -0.38 },
      [MP.rightPinky]: { x: 0.62, y: 0.33, z: -0.36 },
      [MP.rightThumb]: { x: 0.54, y: 0.34, z: -0.37 },
    });
    expect(detectOpenHandTowardCamera(bothForward)).toBeNull();

    // Side view with near left open hand turned toward camera
    const sideOpenHand = makePose({
      [MP.leftShoulder]: { x: 0.5, y: 0.35, z: -0.04, visibility: 0.95, presence: 0.95 },
      [MP.rightShoulder]: { x: 0.52, y: 0.36, z: 0.12, visibility: 0.2, presence: 0.2 },
      [MP.leftWrist]: { x: 0.52, y: 0.34, z: -0.34, visibility: 0.95, presence: 0.95 },
      [MP.leftIndex]: { x: 0.52, y: 0.29, z: -0.4, visibility: 0.9, presence: 0.9 },
      [MP.leftPinky]: { x: 0.56, y: 0.31, z: -0.38, visibility: 0.85, presence: 0.85 },
      [MP.leftThumb]: { x: 0.48, y: 0.32, z: -0.39, visibility: 0.85, presence: 0.85 },
      [MP.rightWrist]: { x: 0.5, y: 0.58, z: 0.15, visibility: 0.1, presence: 0.1 },
    });
    expect(detectOpenHandTowardCamera(sideOpenHand)?.side).toBe('left');

    // Full start -> stop lifecycle with default open_hand_camera preset
    const detector = new VbtHandGestureDetector({ holdDurationMs: 1000, cooldownMs: 2000 });
    expect(detector.getConfig().preset).toBe('open_hand_camera');
    expect(detector.pushFrame(openRightHandToCamera, 1000, false).triggeredAction).toBeNull();
    const started = detector.pushFrame(openRightHandToCamera, 2050, false);
    expect(started.triggeredAction).toBe('start');
    expect(detector.pushFrame(openRightHandToCamera, 5000, true).triggeredAction).toBeNull();
    const stopped = detector.pushFrame(openRightHandToCamera, 6050, true);
    expect(stopped.triggeredAction).toBe('stop');
    expect(stopped.gestureStartedAtMs).toBe(5000);
  });

  it('detects front vs side camera framing and near-side lock for 1-tap side-view setup', () => {
    const front = detectCameraFraming(makePose());
    expect(front.viewAngle).toBe('front');
    expect(front.isSideView).toBe(false);
    expect(front.inFrame).toBe(true);

    const sideLeft = detectCameraFraming(
      makePose({
        [MP.leftShoulder]: { x: 0.5, y: 0.35, z: -0.05, visibility: 0.95, presence: 0.95 },
        [MP.rightShoulder]: { x: 0.52, y: 0.36, z: 0.15, visibility: 0.25, presence: 0.25 },
        [MP.leftHip]: { x: 0.5, y: 0.6, z: -0.04, visibility: 0.95, presence: 0.95 },
        [MP.rightHip]: { x: 0.51, y: 0.6, z: 0.12, visibility: 0.25, presence: 0.25 },
      }),
    );
    expect(sideLeft.viewAngle).toBe('side_left');
    expect(sideLeft.isSideView).toBe(true);
    expect(sideLeft.nearSide).toBe('left');
    expect(sideLeft.inFrame).toBe(true);
  });

  it('sanitizes out-of-range gesture preferences safely', () => {
    const cfg = sanitizeVbtGestureConfig({
      enabled: false,
      preset: 'invalid',
      holdDurationMs: 99999,
      startDelaySec: -5,
      cooldownMs: 100,
    });
    expect(cfg).toEqual({
      enabled: false,
      preset: 'open_hand_camera',
      holdDurationMs: 3000,
      startDelaySec: 0,
      cooldownMs: 1000,
    });
  });
});
