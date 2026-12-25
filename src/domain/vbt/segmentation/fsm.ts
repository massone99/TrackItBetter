import { mad, median } from '../signal';
import type { ExtractedFrameSignal } from '../exercises';
import type {
  ManualRepBoundary,
  RepJointMetrics,
  VbtExerciseConfig,
  VbtPartialReason,
  VbtQualityFlag,
  VbtRepClassification,
} from '../types';

export interface CandidateRepBoundary {
  repIndex: number;
  startMs: number;
  concentricStartMs: number;
  concentricEndMs: number;
  isometricPauseStartMs: number | null;
  isometricPauseEndMs: number | null;
  eccentricStartMs: number;
  eccentricEndMs: number;
  endMs: number;
  classification: VbtRepClassification;
  romPctOfReference: number;
  partialReasons: VbtPartialReason[];
  clusterIndex: number;
  jointMetrics: RepJointMetrics;
  flags: VbtQualityFlag[];
  manualEdited: boolean;
  excluded: boolean;
}

export interface SegmentationInput {
  timestampsMs: readonly number[];
  /** Smoothed upward position in pixels. */
  upPx: readonly number[];
  /** Smoothed horizontal position in pixels. */
  xPx: readonly number[];
  /** Smoothed upward velocity in px/s. */
  velPxPerSec: readonly number[];
  occludedMask: readonly boolean[];
  interpolatedMask: readonly boolean[];
  signals: readonly ExtractedFrameSignal[];
  config: VbtExerciseConfig;
  referenceRepIndex?: number | null;
  clusterPauseThresholdSec?: number | null;
}

type FsmState = 'IDLE' | 'ECCENTRIC' | 'BOTTOM_PAUSE' | 'CONCENTRIC' | 'TOP_PAUSE';

interface RawCycle {
  startIdx: number;
  conStartIdx: number;
  conEndIdx: number;
  eccStartIdx: number;
  eccEndIdx: number;
  endIdx: number;
  failed?: boolean;
}

function findIndexAtOrAfter(timestampsMs: readonly number[], tMs: number): number {
  let lo = 0;
  let hi = timestampsMs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (timestampsMs[mid] < tMs) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function sliceValidNumbers(arr: readonly (number | null)[], from: number, to: number): number[] {
  const out: number[] = [];
  for (let i = Math.max(0, from); i <= Math.min(arr.length - 1, to); i += 1) {
    const v = arr[i];
    if (v !== null && Number.isFinite(v)) out.push(v);
  }
  return out;
}

function minVal(arr: readonly number[]): number | undefined {
  return arr.length ? Math.min(...arr) : undefined;
}
function maxVal(arr: readonly number[]): number | undefined {
  return arr.length ? Math.max(...arr) : undefined;
}

/**
 * Estimates adaptive velocity thresholds from the signal's peak excursion and quiet-phase
 * noise floor (MAD), avoiding hard-coded timing caps that would discard slow grinding reps.
 */
function computeAdaptiveThresholds(upPx: readonly number[], velPxPerSec: readonly number[]) {
  const validPos = upPx.filter(Number.isFinite);
  const globalSpan = validPos.length >= 2 ? Math.max(...validPos) - Math.min(...validPos) : 0;
  // Quiet samples: lowest 15% of |velocity| represent pauses/turnarounds without pulling mid-rep
  // continuous motion into the noise estimate, capped by span-proportional bounds.
  const absVel = velPxPerSec.map(Math.abs).sort((a, b) => a - b);
  const quiet = absVel.slice(0, Math.max(3, Math.floor(absVel.length * 0.15)));
  const rawNoiseFloor = median(quiet) + 2.5 * 1.4826 * mad(quiet);
  const noiseFloor = Math.min(rawNoiseFloor, Math.max(18, globalSpan * 0.22));

  // Hysteresis: entering movement requires higher velocity than staying in movement,
  // while keeping thresholds low enough to capture slow 0.12-0.2 m/s grinding reps.
  const romBasedStart = Math.max(12, globalSpan * 0.11);
  const startVel = Math.max(noiseFloor * 1.25, romBasedStart, 10);
  const stopVel = Math.max(noiseFloor * 0.55, startVel * 0.35, 4);
  const minCycleDispPx = Math.max(16, globalSpan * 0.2);

  return { startVel, stopVel, minCycleDispPx, globalSpan };
}

/**
 * Segments repetitions using an adaptive-threshold, hysteresis finite-state machine
 * supporting both concentric-first (`pull_up`, `deadlift`) and eccentric-first (`dip`,
 * `push_up`, `squat`, `bench_press`) movements, slow grinds, and multi-second pauses.
 */
export function segmentRepetitions(input: SegmentationInput): CandidateRepBoundary[] {
  const { timestampsMs, upPx, velPxPerSec, config } = input;
  const n = timestampsMs.length;
  if (n < 6) return [];

  const { startVel, stopVel, minCycleDispPx } = computeAdaptiveThresholds(upPx, velPxPerSec);
  const minPhaseMs = Math.max(100, config.minPhaseDurationMs);
  const onsetFloor = Math.max(2.0, stopVel * 0.45);
  const cycles: RawCycle[] = [];

  if (config.startDirection === 'concentric_first') {
    let state: FsmState = 'IDLE';
    let repStartIdx = 0;
    let conStartIdx = 0;
    let conEndIdx = 0;
    let peakIdx = 0;
    let eccStartIdx = 0;

    for (let i = 1; i < n; i += 1) {
      const v = velPxPerSec[i];
      if (state === 'IDLE') {
        if (v > startVel) {
          // Walk backward to the velocity onset deadband just before concentric movement.
          let onset = i;
          const floorIdx = cycles.at(-1)?.endIdx ?? 0;
          while (onset > floorIdx && velPxPerSec[onset - 1] > onsetFloor) {
            onset -= 1;
          }
          repStartIdx = onset;
          conStartIdx = onset;
          peakIdx = i;
          state = 'CONCENTRIC';
        }
      } else if (state === 'CONCENTRIC') {
        if (upPx[i] > upPx[peakIdx]) peakIdx = i;
        const conDur = timestampsMs[i] - timestampsMs[conStartIdx];
        if (v <= stopVel && conDur >= minPhaseMs) {
          const conDisp = upPx[peakIdx] - upPx[conStartIdx];
          if (conDisp < minCycleDispPx * 0.45) {
            // Brief tremor/sway during dead hang — reject without creating a false rep.
            state = 'IDLE';
            continue;
          }
          conEndIdx = peakIdx;
          state = 'TOP_PAUSE';
        } else if (v < -startVel) {
          // Immediate reversal (or failed attempt).
          const conDisp = upPx[peakIdx] - upPx[conStartIdx];
          if (conDisp < minCycleDispPx * 0.45) {
            state = 'IDLE';
            continue;
          }
          conEndIdx = peakIdx;
          eccStartIdx = peakIdx;
          state = 'ECCENTRIC';
        }
      } else if (state === 'TOP_PAUSE') {
        if (v < -startVel) {
          let onset = i;
          while (onset > conEndIdx && velPxPerSec[onset - 1] < -stopVel * 0.5) onset -= 1;
          eccStartIdx = onset;
          state = 'ECCENTRIC';
        } else if (v > startVel && upPx[i] - upPx[conEndIdx] > minCycleDispPx * 0.3) {
          // Continued concentric climb after brief sticking point.
          peakIdx = i;
          state = 'CONCENTRIC';
        }
      } else if (state === 'ECCENTRIC') {
        const eccDur = timestampsMs[i] - timestampsMs[eccStartIdx];
        const returnedNearStart = upPx[i] <= upPx[conStartIdx] + (upPx[conEndIdx] - upPx[conStartIdx]) * 0.25;
        if ((v >= -stopVel && eccDur >= minPhaseMs && returnedNearStart) || (v > startVel && eccDur >= minPhaseMs)) {
          let endIdx = i;
          while (endIdx > eccStartIdx && velPxPerSec[endIdx] > 0) endIdx -= 1;
          const disp = upPx[conEndIdx] - upPx[conStartIdx];
          if (disp >= minCycleDispPx * 0.5) {
            cycles.push({
              startIdx: repStartIdx,
              conStartIdx,
              conEndIdx,
              eccStartIdx,
              eccEndIdx: endIdx,
              endIdx,
            });
          }
          if (v > startVel) {
            repStartIdx = endIdx;
            conStartIdx = endIdx;
            peakIdx = i;
            state = 'CONCENTRIC';
          } else {
            state = 'IDLE';
          }
        }
      }
    }
    // Handle a final rep where concentric finished cleanly near clip end (e.g. athlete drops from bar or video cuts at top).
    if ((state === 'TOP_PAUSE' || state === 'ECCENTRIC') && conEndIdx > conStartIdx) {
      const disp = upPx[conEndIdx] - upPx[conStartIdx];
      if (disp >= minCycleDispPx * 0.6) {
        const lastIdx = n - 1;
        cycles.push({
          startIdx: repStartIdx,
          conStartIdx,
          conEndIdx,
          eccStartIdx: state === 'ECCENTRIC' ? eccStartIdx : conEndIdx,
          eccEndIdx: lastIdx,
          endIdx: lastIdx,
        });
      }
    }
  } else {
    // Eccentric-first lifts (dip, push_up, squat, bench_press): start -> eccentric -> bottom pause -> concentric -> end.
    let state: FsmState = 'IDLE';
    let startIdx = 0;
    let eccStartIdx = 0;
    let eccEndIdx = 0;
    let bottomIdx = 0;
    let conStartIdx = 0;
    let peakIdx = 0;

    for (let i = 1; i < n; i += 1) {
      const v = velPxPerSec[i];
      if (state === 'IDLE') {
        if (v < -startVel) {
          let onset = i;
          while (onset > 0 && velPxPerSec[onset - 1] < -stopVel * 0.5 && onset > (cycles.at(-1)?.endIdx ?? 0)) {
            onset -= 1;
          }
          startIdx = onset;
          eccStartIdx = onset;
          bottomIdx = i;
          state = 'ECCENTRIC';
        }
      } else if (state === 'ECCENTRIC') {
        if (upPx[i] < upPx[bottomIdx]) bottomIdx = i;
        const eccDur = timestampsMs[i] - timestampsMs[eccStartIdx];
        if (v >= -stopVel && eccDur >= minPhaseMs) {
          const eccDisp = upPx[eccStartIdx] - upPx[bottomIdx];
          if (eccDisp < minCycleDispPx * 0.45) {
            state = 'IDLE';
            continue;
          }
          eccEndIdx = bottomIdx;
          state = 'BOTTOM_PAUSE';
        } else if (v > startVel && eccDur >= minPhaseMs) {
          const eccDisp = upPx[eccStartIdx] - upPx[bottomIdx];
          if (eccDisp < minCycleDispPx * 0.45) {
            state = 'IDLE';
            continue;
          }
          eccEndIdx = bottomIdx;
          conStartIdx = bottomIdx;
          peakIdx = i;
          state = 'CONCENTRIC';
        }
      } else if (state === 'BOTTOM_PAUSE') {
        if (v > startVel) {
          let onset = i;
          while (onset > eccEndIdx && velPxPerSec[onset - 1] > onsetFloor) onset -= 1;
          conStartIdx = onset;
          peakIdx = i;
          state = 'CONCENTRIC';
        } else if (v < -startVel && upPx[eccEndIdx] - upPx[i] > minCycleDispPx * 0.3) {
          bottomIdx = i;
          state = 'ECCENTRIC';
        }
      } else if (state === 'CONCENTRIC') {
        if (upPx[i] > upPx[peakIdx]) peakIdx = i;
        const conDur = timestampsMs[i] - timestampsMs[conStartIdx];
        const eccDisp = upPx[eccStartIdx] - upPx[eccEndIdx];
        const conDisp = upPx[peakIdx] - upPx[conStartIdx];
        const returnedTop = conDisp >= eccDisp * 0.55;
        if ((v <= stopVel && conDur >= minPhaseMs && (returnedTop || i === n - 1)) || (v < -startVel && conDur >= minPhaseMs)) {
          let endIdx = peakIdx;
          while (endIdx + 1 < n && velPxPerSec[endIdx + 1] > onsetFloor && upPx[endIdx + 1] >= upPx[endIdx]) {
            endIdx += 1;
          }
          const finalConDisp = upPx[endIdx] - upPx[conStartIdx];
          if (finalConDisp >= minCycleDispPx * 0.4) {
            cycles.push({
              startIdx,
              conStartIdx,
              conEndIdx: endIdx,
              eccStartIdx,
              eccEndIdx,
              endIdx,
              failed: !returnedTop && finalConDisp < eccDisp * 0.55,
            });
          }
          if (v < -startVel) {
            startIdx = endIdx;
            eccStartIdx = endIdx;
            bottomIdx = i;
            state = 'ECCENTRIC';
          } else {
            state = 'IDLE';
          }
        }
      }
    }
  }

  return evaluateCycles(cycles, input);
}

/** Evaluates detected cycles for strict ROM, partial ROM, failed reps, swing, and quality flags. */
export function evaluateCycles(
  cycles: readonly RawCycle[],
  input: SegmentationInput,
  manualFlags?: ReadonlySet<number>,
  excludedFlags?: ReadonlySet<number>,
): CandidateRepBoundary[] {
  if (cycles.length === 0) return [];
  const { timestampsMs, upPx, xPx, occludedMask, interpolatedMask, signals, config } = input;

  const displacements = cycles.map((c) => Math.max(0, upPx[c.conEndIdx] - upPx[c.conStartIdx]));
  const activeDisplacements = displacements.filter((_, idx) => !excludedFlags?.has(idx + 1));
  const refIdx =
    input.referenceRepIndex &&
    input.referenceRepIndex >= 1 &&
    input.referenceRepIndex <= displacements.length &&
    !excludedFlags?.has(input.referenceRepIndex)
      ? input.referenceRepIndex - 1
      : null;
  const fallbackPool = activeDisplacements.length > 0 ? activeDisplacements : displacements;
  const refDisp = refIdx !== null && displacements[refIdx] > 0 ? displacements[refIdx] : Math.max(...fallbackPool, 1);
  const clusterPauseSec = input.clusterPauseThresholdSec ?? 5;

  let currentCluster = 1;
  let lastActiveEndMs: number | null = null;
  return cycles.map((cycle, idx) => {
    const repIndex = idx + 1;
    const excluded = Boolean(excludedFlags?.has(repIndex));
    if (!excluded) {
      const curStartMs = timestampsMs[cycle.startIdx];
      if (lastActiveEndMs !== null && clusterPauseSec > 0 && (curStartMs - lastActiveEndMs) / 1000 >= clusterPauseSec) {
        currentCluster += 1;
      }
      lastActiveEndMs = timestampsMs[cycle.endIdx];
    }
    const clusterIndex = currentCluster;
    const flags: VbtQualityFlag[] = [];
    if (manualFlags?.has(repIndex)) flags.push('manual_boundary_edited');

    const lo = Math.min(cycle.startIdx, cycle.conStartIdx, cycle.eccStartIdx);
    const hi = Math.max(cycle.endIdx, cycle.conEndIdx, cycle.eccEndIdx);

    let occludedCount = 0;
    let interpCount = 0;
    let camMoveCount = 0;
    let lowConfCount = 0;
    let eqFallbackCount = 0;
    const elbows: (number | null)[] = [];
    const knees: (number | null)[] = [];
    const hips: (number | null)[] = [];
    const torsoLens: number[] = [];

    for (let k = lo; k <= hi; k += 1) {
      if (occludedMask[k]) occludedCount += 1;
      if (interpolatedMask[k]) interpCount += 1;
      const sig = signals[k];
      if (sig) {
        if (sig.cameraMoving) camMoveCount += 1;
        if (sig.confidence < 0.5) lowConfCount += 1;
        if (sig.usedEquipmentFallback) eqFallbackCount += 1;
        elbows.push(sig.elbowDeg);
        knees.push(sig.kneeDeg);
        hips.push(sig.hipDeg);
        if (sig.torsoLenPx && sig.torsoLenPx > 10) torsoLens.push(sig.torsoLenPx);
      }
    }

    const totalFrames = Math.max(1, hi - lo + 1);
    if (interpCount > 0) flags.push('short_gap_interpolated');
    if (occludedCount / totalFrames > 0.15) flags.push('long_occlusion');
    if (lowConfCount / totalFrames > 0.25) flags.push('low_landmark_confidence');
    if (camMoveCount / totalFrames > 0.15) flags.push('camera_movement');
    if (eqFallbackCount > 0) flags.push('equipment_fallback_to_anatomical');

    // Horizontal excursion relative to torso length (relevant for hanging/support calisthenics).
    const xSlice = xPx.slice(lo, hi + 1).filter(Number.isFinite);
    const swingPx = xSlice.length >= 2 ? Math.max(...xSlice) - Math.min(...xSlice) : 0;
    const medTorsoPx = median(torsoLens);
    if (
      (config.archetype === 'pull_up' || config.archetype === 'dip') &&
      medTorsoPx > 10 &&
      swingPx / medTorsoPx > config.swingThresholdRatio
    ) {
      flags.push('excessive_swing');
    }

    const jointMetrics: RepJointMetrics = {
      minElbowDeg: minVal(sliceValidNumbers(elbows, 0, elbows.length - 1)),
      maxElbowDeg: maxVal(sliceValidNumbers(elbows, 0, elbows.length - 1)),
      minKneeDeg: minVal(sliceValidNumbers(knees, 0, knees.length - 1)),
      maxKneeDeg: maxVal(sliceValidNumbers(knees, 0, knees.length - 1)),
      minHipDeg: minVal(sliceValidNumbers(hips, 0, hips.length - 1)),
      maxHipDeg: maxVal(sliceValidNumbers(hips, 0, hips.length - 1)),
      chinOverBarConfirmed: null,
    };

    // Exercise-specific ROM & lockout checks.
    const disp = displacements[idx];
    const romRatio = disp / refDisp;
    const romPctOfReference = Math.round(romRatio * 100);
    const partialReasons: VbtPartialReason[] = [];
    let romOk = romRatio >= config.minRomRatio;
    if (!romOk) partialReasons.push('rom_below_target');
    const uncertain = flags.includes('long_occlusion') || flags.includes('low_landmark_confidence');

    if (config.archetype === 'pull_up') {
      // Check bottom elbow extension around start/end of rep.
      const startElbows = sliceValidNumbers(
        signals.map((s) => s.elbowDeg),
        Math.max(0, cycle.conStartIdx - 2),
        Math.min(signals.length - 1, cycle.conStartIdx + 2),
      );
      const bottomElbow = startElbows.length ? Math.max(...startElbows) : jointMetrics.maxElbowDeg;
      if (bottomElbow !== undefined && bottomElbow < config.extensionAngleDeg - 12) {
        flags.push('incomplete_lockout');
        partialReasons.push('incomplete_lockout');
        romOk = false;
      }

      // Check chin-over-bar at concentric peak when wrist and face landmarks are usable.
      const peakWindowLo = Math.max(0, cycle.conEndIdx - 2);
      const peakWindowHi = Math.min(signals.length - 1, cycle.conEndIdx + 2);
      let chinCleared = false;
      let chinChecked = false;
      for (let k = peakWindowLo; k <= peakWindowHi; k += 1) {
        const s = signals[k];
        if (s && s.chinUpPx !== null && s.wristUpPx !== null) {
          chinChecked = true;
          if (s.chinUpPx >= s.wristUpPx - (medTorsoPx > 0 ? medTorsoPx * 0.04 : 4)) {
            chinCleared = true;
          }
        }
      }
      if (chinChecked) {
        jointMetrics.chinOverBarConfirmed = chinCleared;
        if (!chinCleared && romRatio < 0.85) {
          partialReasons.push('chin_not_cleared');
          romOk = false;
        }
      } else {
        jointMetrics.chinOverBarConfirmed = null;
        flags.push('chin_clearance_uncertain');
      }
    } else if (config.archetype === 'dip' || config.archetype === 'push_up' || config.archetype === 'bench_press') {
      const lockoutMax = jointMetrics.maxElbowDeg;
      if (lockoutMax !== undefined && lockoutMax < config.extensionAngleDeg - 15) {
        flags.push('incomplete_lockout');
        partialReasons.push('incomplete_lockout');
        romOk = false;
      }
    } else if (config.archetype === 'squat' || config.archetype === 'deadlift') {
      const lockoutKnee = jointMetrics.maxKneeDeg;
      if (lockoutKnee !== undefined && lockoutKnee < config.extensionAngleDeg - 15) {
        flags.push('incomplete_lockout');
        partialReasons.push('incomplete_lockout');
        romOk = false;
      }
    }

    let classification: VbtRepClassification = 'strict_full_rom';
    if (cycle.failed) {
      classification = 'failed';
    } else if (uncertain && !romOk) {
      classification = 'uncertain';
    } else if (!romOk) {
      classification = 'partial_rom';
    } else if (uncertain) {
      classification = 'uncertain';
    }

    const isoStart =
      config.startDirection === 'concentric_first'
        ? cycle.eccStartIdx > cycle.conEndIdx
          ? timestampsMs[cycle.conEndIdx]
          : null
        : cycle.conStartIdx > cycle.eccEndIdx
          ? timestampsMs[cycle.eccEndIdx]
          : null;
    const isoEnd =
      config.startDirection === 'concentric_first'
        ? cycle.eccStartIdx > cycle.conEndIdx
          ? timestampsMs[cycle.eccStartIdx]
          : null
        : cycle.conStartIdx > cycle.eccEndIdx
          ? timestampsMs[cycle.conStartIdx]
          : null;

    return {
      repIndex,
      classification,
      romPctOfReference,
      partialReasons,
      clusterIndex,
      startMs: timestampsMs[cycle.startIdx],
      concentricStartMs: timestampsMs[cycle.conStartIdx],
      concentricEndMs: timestampsMs[cycle.conEndIdx],
      isometricPauseStartMs: isoStart,
      isometricPauseEndMs: isoEnd,
      eccentricStartMs: timestampsMs[cycle.eccStartIdx],
      eccentricEndMs: timestampsMs[cycle.eccEndIdx],
      endMs: timestampsMs[cycle.endIdx],
      jointMetrics,
      flags,
      manualEdited: Boolean(manualFlags?.has(repIndex)),
      excluded,
    };
  });
}

/** Maps user-edited millisecond boundaries and rep exclusions back onto sample indices and re-evaluates metrics. */
export function applyManualBoundaries(
  boundaries: readonly ManualRepBoundary[],
  input: SegmentationInput,
): CandidateRepBoundary[] {
  const { timestampsMs } = input;
  if (timestampsMs.length === 0 || boundaries.length === 0) return [];
  const manualSet = new Set<number>();
  const excludedSet = new Set<number>();
  const cycles: RawCycle[] = boundaries.map((b, i) => {
    const seqIdx = i + 1;
    if (b.manualEdited ?? true) manualSet.add(seqIdx);
    if (b.excluded) excludedSet.add(seqIdx);
    const conStartIdx = findIndexAtOrAfter(timestampsMs, b.concentricStartMs);
    const conEndIdx = Math.max(conStartIdx, findIndexAtOrAfter(timestampsMs, b.concentricEndMs));
    const eccStartIdx = findIndexAtOrAfter(timestampsMs, b.eccentricStartMs);
    const eccEndIdx = Math.max(eccStartIdx, findIndexAtOrAfter(timestampsMs, b.eccentricEndMs));
    const startIdx = Math.min(conStartIdx, eccStartIdx);
    const endIdx = Math.max(conEndIdx, eccEndIdx);
    return {
      startIdx,
      conStartIdx,
      conEndIdx,
      eccStartIdx,
      eccEndIdx,
      endIdx,
      failed: b.classification === 'failed',
    };
  });
  const evaluated = evaluateCycles(cycles, input, manualSet, excludedSet);
  return evaluated.map((rep, i) => ({
    ...rep,
    classification: boundaries[i].classification ?? rep.classification,
    manualEdited: boundaries[i].manualEdited ?? true,
    excluded: Boolean(boundaries[i].excluded),
  }));
}
