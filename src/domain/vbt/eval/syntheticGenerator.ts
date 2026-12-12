import { MP, type NormalizedLandmark, type VbtArchetype, type VbtRawFrame, type VbtRawTrack, type VbtRepClassification } from '../types';

export interface GroundTruthRep {
  repIndex: number;
  classification: VbtRepClassification;
  concentricStartMs: number;
  concentricEndMs: number;
  eccentricStartMs: number;
  eccentricEndMs: number;
  displacementM: number;
  meanConcentricVelocityMs: number;
  peakConcentricVelocityMs: number;
}

export interface SyntheticScenarioSpec {
  id: string;
  archetype: VbtArchetype;
  fps?: number;
  variableFrameRate?: boolean;
  jitterPx?: number;
  dropShortGap?: boolean;
  longOcclusion?: boolean;
  cameraShakePx?: number;
  hangingPlateSwing?: boolean;
  reps: {
    classification: VbtRepClassification;
    displacementM: number;
    concentricSec: number;
    topPauseSec: number;
    eccentricSec: number;
    bottomPauseSec: number;
    profile: 'constant' | 'sinusoid' | 'explosive';
  }[];
  initialPauseSec?: number;
}

/** Deterministic PRNG (Mulberry32) so benchmarks are 100% reproducible. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand: () => number): number {
  const u1 = Math.max(1e-7, rand());
  const u2 = rand();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/** Evaluates normalized progress [0..1] for concentric ascent. */
function phaseProgress(u: number, profile: 'constant' | 'sinusoid' | 'explosive'): { pos: number; velFactor: number } {
  const t = Math.max(0, Math.min(1, u));
  if (profile === 'constant') {
    // Smooth 10% acceleration/deceleration ramps around constant cruise velocity.
    const ramp = 0.08;
    if (t < ramp) {
      const s = t / ramp;
      return { pos: (0.5 * s * s * ramp) / (1 - ramp), velFactor: s / (1 - ramp) };
    }
    if (t > 1 - ramp) {
      const s = (1 - t) / ramp;
      return { pos: 1 - (0.5 * s * s * ramp) / (1 - ramp), velFactor: s / (1 - ramp) };
    }
    return { pos: (t - 0.5 * ramp) / (1 - ramp), velFactor: 1 / (1 - ramp) };
  }
  if (profile === 'explosive') {
    // Asymmetric minimum-jerk / rapid early acceleration peaking near u = 0.35.
    const warped = 1 - Math.pow(1 - t, 1.55);
    const pos = 0.5 * (1 - Math.cos(Math.PI * warped));
    const dw = 1.55 * Math.pow(1 - t, 0.55);
    const velFactor = 0.5 * Math.PI * Math.sin(Math.PI * warped) * dw;
    return { pos, velFactor };
  }
  // Sinusoid (minimum-jerk-like smooth half-cosine): peak velocity = pi/2 * mean velocity.
  return {
    pos: 0.5 * (1 - Math.cos(Math.PI * t)),
    velFactor: (Math.PI / 2) * Math.sin(Math.PI * t),
  };
}

function makeEmptyLandmarks(): NormalizedLandmark[] {
  return Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0.98, presence: 0.98 }));
}

export function generateSyntheticTrack(
  spec: SyntheticScenarioSpec,
  seed = 42,
): { rawTrack: VbtRawTrack; pixelsPerMeter: number; groundTruth: GroundTruthRep[] } {
  const width = 720;
  const height = 1280;
  const pixelsPerMeter = 400; // 1.0 m = 400 px
  const rand = mulberry32(seed);
  const baseFps = spec.fps ?? 60;

  const concentricFirst = spec.archetype === 'pull_up' || spec.archetype === 'deadlift';

  // Build piecewise schedule in ms.
  let cursorMs = (spec.initialPauseSec ?? 0.6) * 1000;
  const segments: {
    repIndex: number;
    classification: VbtRepClassification;
    conStart: number;
    conEnd: number;
    eccStart: number;
    eccEnd: number;
    displacementM: number;
    profile: 'constant' | 'sinusoid' | 'explosive';
  }[] = [];

  for (let idx = 0; idx < spec.reps.length; idx += 1) {
    const r = spec.reps[idx];
    if (concentricFirst) {
      const conStart = cursorMs;
      const conEnd = conStart + r.concentricSec * 1000;
      const eccStart = conEnd + r.topPauseSec * 1000;
      const eccEnd = eccStart + r.eccentricSec * 1000;
      segments.push({
        repIndex: idx + 1,
        classification: r.classification,
        conStart,
        conEnd,
        eccStart,
        eccEnd,
        displacementM: r.displacementM,
        profile: r.profile,
      });
      cursorMs = eccEnd + r.bottomPauseSec * 1000;
    } else {
      const eccStart = cursorMs;
      const eccEnd = eccStart + r.eccentricSec * 1000;
      const conStart = eccEnd + r.bottomPauseSec * 1000;
      const conEnd = conStart + r.concentricSec * 1000;
      segments.push({
        repIndex: idx + 1,
        classification: r.classification,
        conStart,
        conEnd,
        eccStart,
        eccEnd,
        displacementM: r.displacementM,
        profile: r.profile,
      });
      cursorMs = conEnd + r.topPauseSec * 1000;
    }
  }

  const totalDurationMs = cursorMs + 400;
  const timestampsMs: number[] = [0];
  let t = 0;
  while (t < totalDurationMs) {
    const nominalDt = 1000 / baseFps;
    const dt = spec.variableFrameRate ? nominalDt * (0.65 + rand() * 0.85) : nominalDt;
    t += dt;
    if (t <= totalDurationMs) timestampsMs.push(t);
  }

  const groundTruth: GroundTruthRep[] = segments.map((s) => {
    const conDur = s.conEnd - s.conStart;
    const mcv = s.displacementM / (conDur / 1000);
    // Evaluate dense peak of profile.
    let peakFactor = 1;
    for (let k = 1; k < 100; k += 1) {
      peakFactor = Math.max(peakFactor, phaseProgress(k / 100, s.profile).velFactor);
    }
    return {
      repIndex: s.repIndex,
      classification: s.classification,
      concentricStartMs: s.conStart,
      concentricEndMs: s.conEnd,
      eccentricStartMs: s.eccStart,
      eccentricEndMs: s.eccEnd,
      displacementM: s.displacementM,
      meanConcentricVelocityMs: mcv,
      peakConcentricVelocityMs: mcv * peakFactor,
    };
  });

  // Base posture geometry (image y=0 at top, y=1 at bottom).
  const wristYNorm = 0.22;
  const bottomShoulderYNorm = spec.archetype === 'pull_up' ? 0.45 : 0.42;
  const maxDispM = Math.max(...segments.map((s) => s.displacementM), 0.1);
  const jitterPx = spec.jitterPx ?? 0;

  const frames: VbtRawFrame[] = timestampsMs.map((ts, frameIndex) => {
    let dispM = concentricFirst ? 0 : maxDispM;
    let repPhase = concentricFirst ? 0 : 1; // 0 = bottom, 1 = top
    for (const s of segments) {
      if (concentricFirst) {
        if (ts >= s.conStart && ts <= s.conEnd) {
          const u = (ts - s.conStart) / Math.max(1, s.conEnd - s.conStart);
          const p = phaseProgress(u, s.profile);
          repPhase = p.pos;
          dispM = s.displacementM * p.pos;
          break;
        }
        if (ts > s.conEnd && ts < s.eccStart) {
          repPhase = 1;
          dispM = s.displacementM;
          break;
        }
        if (ts >= s.eccStart && ts <= s.eccEnd) {
          const u = (ts - s.eccStart) / Math.max(1, s.eccEnd - s.eccStart);
          const p = phaseProgress(u, s.profile);
          repPhase = 1 - p.pos;
          dispM = s.displacementM * (1 - p.pos);
          break;
        }
      } else {
        if (ts >= s.eccStart && ts <= s.eccEnd) {
          const u = (ts - s.eccStart) / Math.max(1, s.eccEnd - s.eccStart);
          const p = phaseProgress(u, s.profile);
          repPhase = 1 - p.pos;
          dispM = s.displacementM * (1 - p.pos);
          break;
        }
        if (ts > s.eccEnd && ts < s.conStart) {
          repPhase = 0;
          dispM = 0;
          break;
        }
        if (ts >= s.conStart && ts <= s.conEnd) {
          const u = (ts - s.conStart) / Math.max(1, s.conEnd - s.conStart);
          const p = phaseProgress(u, s.profile);
          repPhase = p.pos;
          dispM = s.displacementM * p.pos;
          break;
        }
      }
    }

    const shakeDx = spec.cameraShakePx ? Math.sin(ts * 0.04) * spec.cameraShakePx : 0;
    const shakeDy = spec.cameraShakePx ? Math.cos(ts * 0.05) * spec.cameraShakePx : 0;

    const dispPx = dispM * pixelsPerMeter;
    const shoulderY = bottomShoulderYNorm - dispPx / height + (gaussian(rand) * jitterPx + shakeDy) / height;
    const shoulderX = 0.5 + (gaussian(rand) * jitterPx + shakeDx) / width;
    const torsoNorm = (0.48 * pixelsPerMeter) / height;
    const upperArmNorm = (0.28 * pixelsPerMeter) / height;

    // For pull-ups, bottom = straight (170°), top = flexed (55°). For dips/push-ups/squats, top = straight (170°), bottom = flexed (85°).
    const extensionPhase = spec.archetype === 'pull_up' ? 1 - repPhase : repPhase;
    const elbowAngleRad = ((85 + extensionPhase * 85) * Math.PI) / 180;
    const elbowX = shoulderX + Math.sin(elbowAngleRad * 0.5) * 0.06;
    const elbowY = spec.archetype === 'pull_up'
      ? (wristYNorm + shoulderY) * 0.5 + (1 - repPhase) * 0.02
      : shoulderY + upperArmNorm * 0.45;

    const landmarks = makeEmptyLandmarks();
    const setPt = (idx: number, x: number, y: number, vis = 0.97) => {
      landmarks[idx] = { x, y, z: 0, visibility: vis, presence: vis };
    };

    const noseY = shoulderY - 0.08;
    const mouthY = shoulderY - 0.05;
    setPt(MP.nose, shoulderX, noseY);
    setPt(MP.mouthLeft, shoulderX - 0.015, mouthY);
    setPt(MP.mouthRight, shoulderX + 0.015, mouthY);

    setPt(MP.leftShoulder, shoulderX - 0.09, shoulderY);
    setPt(MP.rightShoulder, shoulderX + 0.09, shoulderY);
    setPt(MP.leftElbow, elbowX - 0.11, elbowY);
    setPt(MP.rightElbow, elbowX + 0.11, elbowY);

    const actualWristY = spec.archetype === 'pull_up' ? wristYNorm : bottomShoulderYNorm + 0.06;
    setPt(MP.leftWrist, shoulderX - 0.12, actualWristY);
    setPt(MP.rightWrist, shoulderX + 0.12, actualWristY);

    // Simulate hanging weight plate / leg swing below hips if requested (must NOT corrupt shoulder pull-up signal).
    const hipSwingX = spec.hangingPlateSwing ? Math.sin(ts * 0.008) * 0.09 : 0;
    const hipY = shoulderY + torsoNorm;
    setPt(MP.leftHip, shoulderX - 0.06 + hipSwingX, hipY);
    setPt(MP.rightHip, shoulderX + 0.06 + hipSwingX, hipY);
    // For squats/deadlifts, knee flexes at bottom and locks out at top.
    const kneeFlexOffset = (spec.archetype === 'squat' || spec.archetype === 'deadlift') ? (1 - repPhase) * 0.07 : 0;
    setPt(MP.leftKnee, shoulderX - 0.06 + hipSwingX * 1.4 + kneeFlexOffset, hipY + 0.14);
    setPt(MP.rightKnee, shoulderX + 0.06 + hipSwingX * 1.4 + kneeFlexOffset, hipY + 0.14);
    setPt(MP.leftAnkle, shoulderX - 0.06 + hipSwingX * 1.8, hipY + 0.28);
    setPt(MP.rightAnkle, shoulderX + 0.06 + hipSwingX * 1.8, hipY + 0.28);

    const inShortGap = spec.dropShortGap && ts > 1400 && ts < 1450;
    const inLongGap = spec.longOcclusion && ts > 2500 && ts < 2920;
    if (inShortGap || inLongGap) {
      landmarks[MP.leftShoulder].visibility = 0.1;
      landmarks[MP.rightShoulder].visibility = 0.1;
    }

    return {
      frameIndex,
      timestampMs: ts,
      width,
      height,
      landmarks,
      cameraShift: spec.cameraShakePx ? { dxPx: shakeDx, dyPx: shakeDy, confidence: 0.9 } : null,
    };
  });

  return {
    rawTrack: { version: 1, width, height, durationMs: totalDurationMs, frames },
    pixelsPerMeter,
    groundTruth,
  };
}
