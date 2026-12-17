import { analyzeVbtTrack } from '../analyze';
import { defaultConfigForExercise } from '../exercises';
import { LiveVbtTracker, normalizeVbtRawTrackTimestamps } from '../liveTracker';
import { generateSyntheticTrack } from '../eval/syntheticGenerator';
import { MP } from '../types';

describe('LiveVbtTracker (causal One Euro streaming)', () => {
  it('emits pull-up reps and velocity loss in real time during a live frame stream', () => {
    const { rawTrack, pixelsPerMeter } = generateSyntheticTrack(
      {
        id: 'live_pullup',
        archetype: 'pull_up',
        fps: 30,
        initialPauseSec: 1.5,
        reps: [
          { classification: 'strict_full_rom', displacementM: 0.55, concentricSec: 0.8, topPauseSec: 0.2, eccentricSec: 1.2, bottomPauseSec: 1.0, profile: 'sinusoid' },
          { classification: 'strict_full_rom', displacementM: 0.55, concentricSec: 1.25, topPauseSec: 0.2, eccentricSec: 1.3, bottomPauseSec: 0.8, profile: 'sinusoid' },
        ],
      },
      55,
    );

    const tracker = new LiveVbtTracker(
      {
        mode: 'two_point',
        frameWidth: rawTrack.width,
        frameHeight: rawTrack.height,
        p1: { xNorm: 0.2, yNorm: 0.2 },
        p2: { xNorm: 0.2, yNorm: 0.2 + pixelsPerMeter / rawTrack.height },
        knownLengthMm: 1000,
      },
      defaultConfigForExercise('pull-up'),
    );

    let last = tracker.pushFrame(rawTrack.frames[0]);
    for (let i = 1; i < rawTrack.frames.length; i += 1) {
      last = tracker.pushFrame(rawTrack.frames[i]);
    }

    expect(last.repCount).toBe(2);
    expect(last.reps[0].meanConcentricVelocityMs).toBeGreaterThan(0.45);
    expect(last.reps[1].velocityLossPct).toBeGreaterThan(20);
    expect(tracker.toRawTrack().frames.length).toBe(rawTrack.frames.length);
  });

  it('tracks eccentric-first dips without false triggers during initial setup', () => {
    const { rawTrack } = generateSyntheticTrack(
      {
        id: 'live_dip',
        archetype: 'dip',
        fps: 30,
        initialPauseSec: 1.2,
        reps: [
          { classification: 'strict_full_rom', displacementM: 0.45, concentricSec: 0.9, topPauseSec: 0.4, eccentricSec: 1.2, bottomPauseSec: 0.2, profile: 'sinusoid' },
        ],
      },
      77,
    );

    const tracker = new LiveVbtTracker(
      { mode: 'none', frameWidth: rawTrack.width, frameHeight: rawTrack.height },
      defaultConfigForExercise('parallel-bar-dip'),
    );

    let last = tracker.pushFrame(rawTrack.frames[0]);
    for (let i = 1; i < rawTrack.frames.length; i += 1) {
      last = tracker.pushFrame(rawTrack.frames[i]);
    }
    expect(last.repCount).toBe(1);
    expect(last.reps[0].meanConcentricVelocityMs).toBeNull();
    expect(last.reps[0].meanConcentricVelocityNorm).toBeGreaterThan(0);
  });

  it('classifies shorter live reps as partial_rom and detects cluster pauses', () => {
    const { rawTrack, pixelsPerMeter } = generateSyntheticTrack(
      {
        id: 'live_pullup_partial_cluster',
        archetype: 'pull_up',
        fps: 30,
        initialPauseSec: 1.0,
        reps: [
          { classification: 'strict_full_rom', displacementM: 0.55, concentricSec: 0.8, topPauseSec: 0.2, eccentricSec: 1.0, bottomPauseSec: 6.5, profile: 'sinusoid' },
          { classification: 'partial_rom', displacementM: 0.3, concentricSec: 0.7, topPauseSec: 0.2, eccentricSec: 0.9, bottomPauseSec: 0.8, profile: 'sinusoid' },
        ],
      },
      99,
    );

    const tracker = new LiveVbtTracker(
      {
        mode: 'two_point',
        frameWidth: rawTrack.width,
        frameHeight: rawTrack.height,
        p1: { xNorm: 0.2, yNorm: 0.2 },
        p2: { xNorm: 0.2, yNorm: 0.2 + pixelsPerMeter / rawTrack.height },
        knownLengthMm: 1000,
      },
      { ...defaultConfigForExercise('pull-up'), minRomRatio: 0.8 },
      { clusterPauseThresholdSec: 5 },
    );

    let last = tracker.pushFrame(rawTrack.frames[0]);
    for (let i = 1; i < rawTrack.frames.length; i += 1) {
      last = tracker.pushFrame(rawTrack.frames[i]);
    }

    expect(last.repCount).toBe(2);
    expect(last.strictRepCount).toBe(1);
    expect(last.partialRepCount).toBe(1);
    expect(last.reps[1].classification).toBe('partial_rom');
    expect(last.reps[1].partialReasons).toContain('rom_below_target');
    expect(last.reps[0].clusterIndex).toBe(1);
    expect(last.reps[1].clusterIndex).toBe(2);
  });

  it('rebases raw Android elapsedRealtime() timestamps to 0-based video time for playable sync', () => {
    const uptimeOffsetMs = 52_410_000; // ~14.5 hours of device uptime
    const { rawTrack, pixelsPerMeter } = generateSyntheticTrack(
      {
        id: 'live_uptime_pullup',
        archetype: 'pull_up',
        fps: 30,
        initialPauseSec: 1.0,
        reps: [
          { classification: 'strict_full_rom', displacementM: 0.52, concentricSec: 0.85, topPauseSec: 0.2, eccentricSec: 1.1, bottomPauseSec: 0.9, profile: 'sinusoid' },
          { classification: 'strict_full_rom', displacementM: 0.52, concentricSec: 1.05, topPauseSec: 0.2, eccentricSec: 1.2, bottomPauseSec: 0.8, profile: 'sinusoid' },
        ],
      },
      123,
    );

    const calib = {
      mode: 'two_point' as const,
      frameWidth: rawTrack.width,
      frameHeight: rawTrack.height,
      p1: { xNorm: 0.2, yNorm: 0.2 },
      p2: { xNorm: 0.2, yNorm: 0.2 + pixelsPerMeter / rawTrack.height },
      knownLengthMm: 1000,
    };
    const cfg = defaultConfigForExercise('pull-up');
    const tracker = new LiveVbtTracker(calib, cfg);

    for (const f of rawTrack.frames) {
      tracker.pushFrame({ ...f, timestampMs: uptimeOffsetMs + f.timestampMs });
    }

    const savedTrack = tracker.toRawTrack({
      originMs: uptimeOffsetMs,
      videoDurationMs: rawTrack.durationMs + 200,
    });

    expect(savedTrack.frames[0].timestampMs).toBe(0);
    expect(savedTrack.frames.at(-1)!.timestampMs).toBeLessThan(15_000);
    expect(savedTrack.durationMs).toBeGreaterThanOrEqual(savedTrack.frames.at(-1)!.timestampMs);

    const analysis = analyzeVbtTrack(savedTrack, calib, cfg);
    expect(analysis.reps.length).toBe(2);
    for (const rep of analysis.reps) {
      expect(rep.startMs).toBeGreaterThanOrEqual(0);
      expect(rep.endMs).toBeLessThanOrEqual(savedTrack.durationMs);
    }
  });

  it('repairs legacy saved live tracks with non-zero uptime timestamps via normalizeVbtRawTrackTimestamps', () => {
    const { rawTrack } = generateSyntheticTrack(
      {
        id: 'legacy_uptime_track',
        archetype: 'pull_up',
        fps: 30,
        initialPauseSec: 0.8,
        reps: [
          { classification: 'strict_full_rom', displacementM: 0.5, concentricSec: 0.8, topPauseSec: 0.2, eccentricSec: 1.0, bottomPauseSec: 0.5, profile: 'sinusoid' },
        ],
      },
      141,
    );
    const offset = 48_000_000;
    const legacyBroken = {
      ...rawTrack,
      frames: rawTrack.frames.map((f) => ({ ...f, timestampMs: f.timestampMs + offset })),
    };

    const repaired = normalizeVbtRawTrackTimestamps(legacyBroken);
    const expectedSpan = rawTrack.frames.at(-1)!.timestampMs - rawTrack.frames[0].timestampMs;
    expect(repaired.frames[0].timestampMs).toBe(0);
    expect(repaired.frames.at(-1)!.timestampMs).toBeCloseTo(expectedSpan, 1);
    expect(repaired.durationMs).toBeCloseTo(rawTrack.durationMs, -1);

    // Already 0-based track is untouched
    const alreadyClean = normalizeVbtRawTrackTimestamps(rawTrack);
    expect(alreadyClean.frames[0].timestampMs).toBe(rawTrack.frames[0].timestampMs);
  });

  it('tracks side-view pull-ups accurately when far-side landmarks are occluded', () => {
    const { rawTrack, pixelsPerMeter } = generateSyntheticTrack(
      {
        id: 'side_view_pullup',
        archetype: 'pull_up',
        fps: 30,
        initialPauseSec: 1.0,
        reps: [
          { classification: 'strict_full_rom', displacementM: 0.55, concentricSec: 0.8, topPauseSec: 0.2, eccentricSec: 1.1, bottomPauseSec: 0.9, profile: 'sinusoid' },
          { classification: 'strict_full_rom', displacementM: 0.55, concentricSec: 1.0, topPauseSec: 0.2, eccentricSec: 1.1, bottomPauseSec: 0.8, profile: 'sinusoid' },
        ],
      },
      202,
    );

    // Simulate 90-degree side view: right side (far) occluded/noisy, left side (near) clean.
    const sideFrames = rawTrack.frames.map((f) => ({
      ...f,
      landmarks: f.landmarks.map((lm, idx) => {
        if (
          idx === MP.rightShoulder ||
          idx === MP.rightElbow ||
          idx === MP.rightWrist ||
          idx === MP.rightHip ||
          idx === MP.rightKnee ||
          idx === MP.rightAnkle
        ) {
          return { ...lm, x: lm.x + 0.03, y: lm.y + 0.02, visibility: 0.12, presence: 0.18 };
        }
        return lm;
      }),
    }));

    const calib = {
      mode: 'two_point' as const,
      frameWidth: rawTrack.width,
      frameHeight: rawTrack.height,
      p1: { xNorm: 0.2, yNorm: 0.2 },
      p2: { xNorm: 0.2, yNorm: 0.2 + pixelsPerMeter / rawTrack.height },
      knownLengthMm: 1000,
    };
    const cfg = defaultConfigForExercise('pull-up');
    const tracker = new LiveVbtTracker(calib, cfg);

    let last = tracker.pushFrame(sideFrames[0]);
    for (let i = 1; i < sideFrames.length; i += 1) {
      last = tracker.pushFrame(sideFrames[i]);
    }
    expect(last.repCount).toBe(2);
    expect(last.strictRepCount).toBe(2);

    const analysis = analyzeVbtTrack(tracker.toRawTrack(), calib, cfg);
    expect(analysis.strictRepCount).toBe(2);
    expect(analysis.uncertainRepCount).toBe(0);
    expect(analysis.quality.flags).not.toContain('low_landmark_confidence');
  });
});
