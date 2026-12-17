import { pixelsToMeters, resolveCalibration } from './calibration';
import { extractExerciseSignals } from './exercises';
import type {
  CalibrationInput,
  CalibrationResult,
  VbtExerciseConfig,
  VbtPartialReason,
  VbtRawFrame,
  VbtRawTrack,
  VbtRepClassification,
} from './types';

export interface LiveRepEvent {
  repIndex: number;
  classification: VbtRepClassification;
  partialReasons: VbtPartialReason[];
  concentricDurationSec: number;
  romM: number | null;
  romPx: number;
  romPctOfReference: number;
  meanConcentricVelocityMs: number | null;
  peakConcentricVelocityMs: number | null;
  meanConcentricVelocityNorm: number;
  peakConcentricVelocityNorm: number;
  velocityLossPct: number;
  completedAtMs: number;
  clusterIndex: number;
}

export interface LiveVbtSnapshot {
  repCount: number;
  strictRepCount: number;
  partialRepCount: number;
  reps: LiveRepEvent[];
  currentVelocityMs: number | null;
  currentVelocityNorm: number;
  fastestMeanVelocityMs: number | null;
  fastestMeanVelocityNorm: number | null;
  velocityLossPct: number;
  latestRep: LiveRepEvent | null;
  /** Estimated causal filter phase lag at current velocity, in milliseconds. */
  estimatedLatencyMs: number;
  phase: 'idle' | 'concentric' | 'pause' | 'eccentric';
  poseDetected: boolean;
  confidence: number;
  calibration: CalibrationResult;
  trackedPointNorm: { x: number; y: number } | null;
  referenceTopNormY: number | null;
  clusterIndex: number;
  intraRestSec: number;
}

export interface LiveTrackerOptions {
  /** Minimum idle gap between reps (seconds) to advance clusterIndex. Default: 5. */
  clusterPauseThresholdSec?: number;
  /** Whether partial reps count toward velocity-loss alerts. Default: false. */
  includePartialsInLoss?: boolean;
}

export interface LiveToRawTrackOptions {
  /** Drop trailing frames after this raw monotonic timestamp (e.g. stop-gesture onset). */
  trimAfterMs?: number | null;
  /** Monotonic clock timestamp when video recording started, so frame 0 aligns with video 0.00s. */
  originMs?: number | null;
  /** Finalized video duration in ms (used as lower bound for track duration). */
  videoDurationMs?: number | null;
}

/**
 * Ensures a VbtRawTrack uses 0-based relative timestamps so video & skeleton playback sync cleanly.
 * Repairs legacy live tracks that stored raw `SystemClock.elapsedRealtime()` uptime timestamps.
 */
export function normalizeVbtRawTrackTimestamps(
  track: VbtRawTrack,
  explicitOriginMs?: number | null,
): VbtRawTrack {
  if (track.frames.length === 0) return track;
  const firstTs = track.frames[0].timestampMs;
  const lastTs = track.frames[track.frames.length - 1].timestampMs;

  let originMs: number | null = null;
  if (typeof explicitOriginMs === 'number' && Number.isFinite(explicitOriginMs)) {
    originMs = explicitOriginMs;
  } else if (firstTs > 1000 && (track.durationMs <= 0 || firstTs > track.durationMs * 0.5 || firstTs > 60_000)) {
    originMs = firstTs;
  }

  if (originMs === null) {
    const computedDuration = Math.max(track.durationMs, lastTs);
    return computedDuration === track.durationMs ? track : { ...track, durationMs: computedDuration };
  }

  let prevTs = -1;
  const rebasedFrames: VbtRawFrame[] = track.frames.map((frame, index) => {
    let ts = Math.max(0, frame.timestampMs - originMs);
    if (ts < prevTs) ts = prevTs;
    prevTs = ts;
    return {
      ...frame,
      frameIndex: index,
      timestampMs: ts,
    };
  });

  const rebasedLast = rebasedFrames[rebasedFrames.length - 1]?.timestampMs ?? 0;
  const spanMs = Math.max(0, lastTs - firstTs);
  const safeDurationMs = Math.max(
    rebasedLast,
    track.durationMs > 0 && track.durationMs <= Math.max(spanMs, rebasedLast) + 5000 ? track.durationMs : 0,
  );

  return {
    ...track,
    durationMs: safeDurationMs,
    frames: rebasedFrames,
  };
}

function alpha(cutoffHz: number, dtSec: number): number {
  const tau = 1 / (2 * Math.PI * Math.max(1e-4, cutoffHz));
  return 1 / (1 + tau / Math.max(1e-4, dtSec));
}

/**
 * Causal real-time VBT tracker using the One Euro Filter and an incremental FSM.
 * Emits calibrated (or normalized) rep metrics + complete/partial classification live
 * during a set and records all raw frames for zero-phase offline verification on save.
 */
export class LiveVbtTracker {
  private readonly config: VbtExerciseConfig;
  private calibrationInput: CalibrationInput;
  private calibration: CalibrationResult;
  private readonly options: Required<LiveTrackerOptions>;
  private readonly frames: VbtRawFrame[] = [];
  private readonly reps: LiveRepEvent[] = [];

  private xPrev: number | null = null;
  private dxPrev = 0;
  private prevTsMs: number | null = null;

  private phase: 'idle' | 'concentric' | 'pause' | 'eccentric' = 'idle';
  private conStartMs = 0;
  private conStartPx = 0;
  private peakPx = 0;
  private peakVelPxPerSec = 0;
  private eccStartPx = 0;
  private bottomPx = 0;
  private eccStartMs = 0;
  private normScalePx = 220;

  private repMaxElbowDeg: number | null = null;
  private repMaxKneeDeg: number | null = null;
  private repChinCleared = false;
  private repChinChecked = false;
  private referenceRomPx: number | null = null;
  private referenceTopNormY: number | null = null;

  private fastestNorm: number | null = null;
  private fastestMs: number | null = null;
  private lastRepCompletedMs: number | null = null;
  private currentClusterIndex = 1;
  private lastTrackedNorm: { x: number; y: number } | null = null;
  private lastConfidence = 0;
  private lastPoseDetected = false;

  constructor(
    calibrationInput: CalibrationInput,
    config: VbtExerciseConfig,
    options?: LiveTrackerOptions,
  ) {
    this.calibrationInput = calibrationInput;
    this.calibration = resolveCalibration(calibrationInput);
    this.config = config;
    this.options = {
      clusterPauseThresholdSec: options?.clusterPauseThresholdSec ?? 5,
      includePartialsInLoss: options?.includePartialsInLoss ?? false,
    };
  }

  updateCalibration(input: CalibrationInput): void {
    this.calibrationInput = input;
    this.calibration = resolveCalibration(input);
  }

  getCalibration(): CalibrationResult {
    return this.calibration;
  }

  pushFrame(frame: VbtRawFrame): LiveVbtSnapshot {
    this.frames.push(frame);
    const { signals } = extractExerciseSignals([frame], this.config);
    const sig = signals[0];

    if (!sig || !sig.valid || !Number.isFinite(sig.upPx)) {
      this.lastPoseDetected = false;
      this.lastConfidence = sig?.confidence ?? 0;
      this.lastTrackedNorm = null;
      return this.snapshot(0, 60, frame.timestampMs);
    }

    this.lastPoseDetected = true;
    this.lastConfidence = sig.confidence;
    const fw = Math.max(1, frame.width);
    const fh = Math.max(1, frame.height);
    this.lastTrackedNorm = {
      x: Math.max(0, Math.min(1, sig.xPx / fw)),
      y: Math.max(0, Math.min(1, 1 - sig.upPx / fh)),
    };

    if (sig.torsoLenPx && sig.torsoLenPx > 15) {
      this.normScalePx = this.normScalePx * 0.8 + sig.torsoLenPx * 0.2;
      // Dynamically refresh anatomical fallback calibration from observed live torso span.
      if (this.calibrationInput.mode === 'anatomical_fallback' && this.calibrationInput.athleteHeightCm) {
        this.calibration = resolveCalibration({
          ...this.calibrationInput,
          frameWidth: fw,
          frameHeight: fh,
          anatomicalSpanPx: this.normScalePx,
        });
      }
    }

    const ts = frame.timestampMs;
    if (this.xPrev === null || this.prevTsMs === null) {
      this.xPrev = sig.upPx;
      this.prevTsMs = ts;
      this.conStartPx = sig.upPx;
      this.peakPx = sig.upPx;
      this.eccStartPx = sig.upPx;
      this.bottomPx = sig.upPx;
      return this.snapshot(0, 50, ts);
    }

    const dtSec = Math.max(0.004, (ts - this.prevTsMs) / 1000);
    const rawDx = (sig.upPx - this.xPrev) / dtSec;
    const dxHat = alpha(1.0, dtSec) * rawDx + (1 - alpha(1.0, dtSec)) * this.dxPrev;
    const cutoff = 1.2 + 0.08 * Math.abs(dxHat);
    const a = alpha(cutoff, dtSec);
    const xHat = a * sig.upPx + (1 - a) * this.xPrev;
    const velPxPerSec = (xHat - this.xPrev) / dtSec;

    this.xPrev = xHat;
    this.dxPrev = dxHat;
    this.prevTsMs = ts;

    // Accumulate joint angles during active movement for live lockout/ROM checks.
    if (sig.elbowDeg !== null) {
      this.repMaxElbowDeg = this.repMaxElbowDeg === null ? sig.elbowDeg : Math.max(this.repMaxElbowDeg, sig.elbowDeg);
    }
    if (sig.kneeDeg !== null) {
      this.repMaxKneeDeg = this.repMaxKneeDeg === null ? sig.kneeDeg : Math.max(this.repMaxKneeDeg, sig.kneeDeg);
    }
    if (sig.chinUpPx !== null && sig.wristUpPx !== null) {
      this.repChinChecked = true;
      if (sig.chinUpPx >= sig.wristUpPx - Math.max(4, this.normScalePx * 0.04)) {
        this.repChinCleared = true;
      }
    }

    // Adaptive causal thresholds anchored to body scale.
    const startVel = Math.max(24, this.normScalePx * 0.25);
    const stopVel = Math.max(10, startVel * 0.4);
    const minDispPx = Math.max(20, this.normScalePx * 0.22);
    const minDurMs = Math.max(120, this.config.minPhaseDurationMs);

    if (this.config.startDirection === 'concentric_first') {
      if (this.phase === 'idle') {
        if (velPxPerSec > startVel) {
          this.beginConcentric(ts, xHat, velPxPerSec);
        }
      } else if (this.phase === 'concentric') {
        if (xHat > this.peakPx) this.peakPx = xHat;
        if (velPxPerSec > this.peakVelPxPerSec) this.peakVelPxPerSec = velPxPerSec;
        const conDurMs = ts - this.conStartMs;
        if ((velPxPerSec <= stopVel && conDurMs >= minDurMs) || velPxPerSec < -startVel) {
          const dispPx = this.peakPx - this.conStartPx;
          if (dispPx >= minDispPx) {
            this.emitRep(dispPx, conDurMs / 1000, this.peakVelPxPerSec, ts, fh);
            this.phase = velPxPerSec < -startVel ? 'eccentric' : 'pause';
          } else {
            this.phase = 'idle';
          }
        }
      } else if (this.phase === 'pause') {
        if (velPxPerSec < -startVel) {
          this.phase = 'eccentric';
        } else if (velPxPerSec > startVel) {
          this.beginConcentric(ts, xHat, velPxPerSec);
        }
      } else if (this.phase === 'eccentric') {
        if (velPxPerSec >= -stopVel && xHat <= this.conStartPx + minDispPx * 0.4) {
          this.phase = 'idle';
        } else if (velPxPerSec > startVel) {
          this.beginConcentric(ts, xHat, velPxPerSec);
        }
      }
    } else {
      // Eccentric-first live state machine.
      if (this.phase === 'idle') {
        if (velPxPerSec < -startVel) {
          this.phase = 'eccentric';
          this.eccStartMs = ts;
          this.eccStartPx = xHat;
          this.bottomPx = xHat;
          this.resetRepJointTracking();
        }
      } else if (this.phase === 'eccentric') {
        if (xHat < this.bottomPx) this.bottomPx = xHat;
        const eccDur = ts - this.eccStartMs;
        if (velPxPerSec >= -stopVel && eccDur >= minDurMs) {
          if (this.eccStartPx - this.bottomPx >= minDispPx * 0.7) {
            this.phase = 'pause';
          } else {
            this.phase = 'idle';
          }
        } else if (velPxPerSec > startVel && eccDur >= minDurMs) {
          if (this.eccStartPx - this.bottomPx >= minDispPx * 0.7) {
            this.beginConcentric(ts, this.bottomPx, velPxPerSec, false);
            this.peakPx = xHat;
          } else {
            this.phase = 'idle';
          }
        }
      } else if (this.phase === 'pause') {
        if (velPxPerSec > startVel) {
          this.beginConcentric(ts, xHat, velPxPerSec, false);
        }
      } else if (this.phase === 'concentric') {
        if (xHat > this.peakPx) this.peakPx = xHat;
        if (velPxPerSec > this.peakVelPxPerSec) this.peakVelPxPerSec = velPxPerSec;
        const conDurMs = ts - this.conStartMs;
        if ((velPxPerSec <= stopVel && conDurMs >= minDurMs) || velPxPerSec < -startVel) {
          const dispPx = this.peakPx - this.conStartPx;
          if (dispPx >= minDispPx) {
            this.emitRep(dispPx, conDurMs / 1000, this.peakVelPxPerSec, ts, fh);
          }
          this.phase = velPxPerSec < -startVel ? 'eccentric' : 'idle';
          if (this.phase === 'eccentric') {
            this.eccStartMs = ts;
            this.eccStartPx = xHat;
            this.bottomPx = xHat;
            this.resetRepJointTracking();
          }
        }
      }
    }

    const latencyMs = Math.round(1000 / (2 * Math.PI * Math.max(1.2, cutoff)));
    return this.snapshot(velPxPerSec, latencyMs, ts);
  }

  private beginConcentric(ts: number, startPx: number, velPxPerSec: number, resetJoints = true) {
    if (
      this.lastRepCompletedMs !== null &&
      this.options.clusterPauseThresholdSec > 0 &&
      (ts - this.lastRepCompletedMs) / 1000 >= this.options.clusterPauseThresholdSec
    ) {
      this.currentClusterIndex += 1;
    }
    this.phase = 'concentric';
    this.conStartMs = ts;
    this.conStartPx = startPx;
    this.peakPx = startPx;
    this.peakVelPxPerSec = velPxPerSec;
    if (resetJoints) this.resetRepJointTracking();
  }

  private resetRepJointTracking() {
    this.repMaxElbowDeg = null;
    this.repMaxKneeDeg = null;
    this.repChinCleared = false;
    this.repChinChecked = false;
  }

  private emitRep(dispPx: number, conDurSec: number, peakVelPxPerSec: number, tsMs: number, frameHeight: number) {
    const safeDur = Math.max(0.05, conDurSec);
    const meanNorm = (dispPx / this.normScalePx) / safeDur;
    const peakNorm = peakVelPxPerSec / this.normScalePx;
    const dispM = pixelsToMeters(dispPx, this.calibration);
    const meanMs = dispM !== null ? dispM / safeDur : null;
    const peakMs = pixelsToMeters(peakVelPxPerSec, this.calibration);

    // Establish or update reference full ROM (first rep sets baseline; larger full reps refine it).
    if (this.referenceRomPx === null || dispPx > this.referenceRomPx) {
      this.referenceRomPx = dispPx;
      this.referenceTopNormY = Math.max(0.02, Math.min(0.98, 1 - this.peakPx / Math.max(1, frameHeight)));
    }
    const romRatio = this.referenceRomPx > 0 ? dispPx / this.referenceRomPx : 1;
    const romPctOfReference = Math.round(romRatio * 100);

    const partialReasons: VbtPartialReason[] = [];
    if (romRatio < this.config.minRomRatio) {
      partialReasons.push('rom_below_target');
    }
    if (this.config.archetype === 'pull_up') {
      if (this.repMaxElbowDeg !== null && this.repMaxElbowDeg < this.config.extensionAngleDeg - 12) {
        partialReasons.push('incomplete_lockout');
      }
      if (this.repChinChecked && !this.repChinCleared && romRatio < 0.85) {
        partialReasons.push('chin_not_cleared');
      }
    } else if (this.config.archetype === 'dip' || this.config.archetype === 'push_up' || this.config.archetype === 'bench_press') {
      if (this.repMaxElbowDeg !== null && this.repMaxElbowDeg < this.config.extensionAngleDeg - 15) {
        partialReasons.push('incomplete_lockout');
      }
    } else if (this.config.archetype === 'squat' || this.config.archetype === 'deadlift') {
      if (this.repMaxKneeDeg !== null && this.repMaxKneeDeg < this.config.extensionAngleDeg - 15) {
        partialReasons.push('incomplete_lockout');
      }
    }

    const classification: VbtRepClassification = partialReasons.length > 0 ? 'partial_rom' : 'strict_full_rom';
    const countsForVelocity = classification === 'strict_full_rom' || this.options.includePartialsInLoss || this.fastestNorm === null;

    if (countsForVelocity && (this.fastestNorm === null || meanNorm > this.fastestNorm)) {
      this.fastestNorm = meanNorm;
      this.fastestMs = meanMs;
    }

    const base = this.fastestMs ?? this.fastestNorm;
    const cur = this.fastestMs !== null ? meanMs : meanNorm;
    const lossPct =
      base !== null && base > 0 && cur !== null ? Math.max(0, 100 * (1 - cur / base)) : 0;

    this.lastRepCompletedMs = tsMs;
    this.reps.push({
      repIndex: this.reps.length + 1,
      classification,
      partialReasons,
      concentricDurationSec: safeDur,
      romM: dispM,
      romPx: dispPx,
      romPctOfReference,
      meanConcentricVelocityMs: meanMs,
      peakConcentricVelocityMs: peakMs,
      meanConcentricVelocityNorm: meanNorm,
      peakConcentricVelocityNorm: peakNorm,
      velocityLossPct: lossPct,
      completedAtMs: tsMs,
      clusterIndex: this.currentClusterIndex,
    });
  }

  private snapshot(velPxPerSec: number, estimatedLatencyMs: number, currentTsMs: number): LiveVbtSnapshot {
    const latest = this.reps.at(-1) ?? null;
    const strictReps = this.reps.filter((r) => r.classification === 'strict_full_rom');
    const partialReps = this.reps.filter((r) => r.classification === 'partial_rom');
    const activeLossRep = this.options.includePartialsInLoss
      ? latest
      : (strictReps.at(-1) ?? latest);
    const intraRestSec =
      this.lastRepCompletedMs !== null && this.phase === 'idle'
        ? Math.max(0, (currentTsMs - this.lastRepCompletedMs) / 1000)
        : 0;

    return {
      repCount: this.reps.length,
      strictRepCount: strictReps.length,
      partialRepCount: partialReps.length,
      reps: [...this.reps],
      currentVelocityMs: pixelsToMeters(velPxPerSec, this.calibration),
      currentVelocityNorm: velPxPerSec / Math.max(1, this.normScalePx),
      fastestMeanVelocityMs: this.fastestMs,
      fastestMeanVelocityNorm: this.fastestNorm,
      velocityLossPct: activeLossRep?.velocityLossPct ?? 0,
      latestRep: latest,
      estimatedLatencyMs,
      phase: this.phase,
      poseDetected: this.lastPoseDetected,
      confidence: this.lastConfidence,
      calibration: this.calibration,
      trackedPointNorm: this.lastTrackedNorm,
      referenceTopNormY: this.referenceTopNormY,
      clusterIndex: this.currentClusterIndex,
      intraRestSec,
    };
  }

  toRawTrack(trimOrOptions?: number | null | LiveToRawTrackOptions): VbtRawTrack {
    const opts: LiveToRawTrackOptions =
      typeof trimOrOptions === 'object' && trimOrOptions !== null
        ? trimOrOptions
        : { trimAfterMs: trimOrOptions };

    const trimmed =
      typeof opts.trimAfterMs === 'number' && Number.isFinite(opts.trimAfterMs)
        ? this.frames.filter((f) => f.timestampMs <= opts.trimAfterMs!)
        : [...this.frames];

    const first = trimmed[0];
    const originMs =
      typeof opts.originMs === 'number' && Number.isFinite(opts.originMs) && opts.originMs > 0
        ? Math.min(opts.originMs, first?.timestampMs ?? opts.originMs)
        : (first?.timestampMs ?? 0);

    const baseTrack: VbtRawTrack = {
      version: 1,
      width: first?.width ?? this.frames[0]?.width ?? 720,
      height: first?.height ?? this.frames[0]?.height ?? 1280,
      durationMs: 0,
      frames: trimmed,
    };

    const normalized = normalizeVbtRawTrackTimestamps(baseTrack, originMs);
    const videoDur =
      typeof opts.videoDurationMs === 'number' && Number.isFinite(opts.videoDurationMs) && opts.videoDurationMs > 0
        ? opts.videoDurationMs
        : 0;
    return {
      ...normalized,
      durationMs: Math.max(normalized.durationMs, videoDur),
    };
  }
}
