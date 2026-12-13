import {
  detectCrossArms,
  detectOneHandRaised,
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
      preset: 'one_hand_toggle',
      holdDurationMs: 3000,
      startDelaySec: 0,
      cooldownMs: 1000,
    });
  });
});
