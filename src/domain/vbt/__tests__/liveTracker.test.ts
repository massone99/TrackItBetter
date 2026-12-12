import { defaultConfigForExercise } from '../exercises';
import { LiveVbtTracker } from '../liveTracker';
import { generateSyntheticTrack } from '../eval/syntheticGenerator';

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
});
