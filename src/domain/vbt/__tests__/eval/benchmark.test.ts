import { analyzeVbtTrack } from '../../analyze';
import { defaultConfigForExercise } from '../../exercises';
import type { CalibrationInput, FilterMethod, VbtArchetype } from '../../types';
import { evaluateBenchmark, type BenchmarkMetrics } from '../../eval/metrics';
import { generateSyntheticTrack, type SyntheticScenarioSpec } from '../../eval/syntheticGenerator';

function calibrationFor(width: number, height: number, pixelsPerMeter: number): CalibrationInput {
  return {
    mode: 'two_point',
    frameWidth: width,
    frameHeight: height,
    p1: { xNorm: 0.2, yNorm: 0.2 },
    p2: { xNorm: 0.2, yNorm: 0.2 + pixelsPerMeter / height },
    knownLengthMm: 1000,
  };
}

const MULTI_EXERCISE_SCENARIOS: SyntheticScenarioSpec[] = [
  {
    id: 'constant_vel_pullups',
    archetype: 'pull_up',
    fps: 60,
    reps: [
      { classification: 'strict_full_rom', displacementM: 0.55, concentricSec: 1.0, topPauseSec: 0.15, eccentricSec: 1.4, bottomPauseSec: 0.8, profile: 'constant' },
      { classification: 'strict_full_rom', displacementM: 0.55, concentricSec: 1.1, topPauseSec: 0.15, eccentricSec: 1.4, bottomPauseSec: 0.8, profile: 'constant' },
      { classification: 'strict_full_rom', displacementM: 0.55, concentricSec: 1.25, topPauseSec: 0.15, eccentricSec: 1.5, bottomPauseSec: 0.8, profile: 'constant' },
    ],
  },
  {
    id: 'explosive_plus_grind_and_deadhang',
    archetype: 'pull_up',
    fps: 60,
    initialPauseSec: 2.5,
    reps: [
      { classification: 'strict_full_rom', displacementM: 0.58, concentricSec: 0.55, topPauseSec: 0.1, eccentricSec: 1.1, bottomPauseSec: 3.2, profile: 'explosive' },
      { classification: 'strict_full_rom', displacementM: 0.55, concentricSec: 3.6, topPauseSec: 0.2, eccentricSec: 1.8, bottomPauseSec: 0.9, profile: 'sinusoid' },
    ],
  },
  {
    id: 'vfr_jitter_short_gap_hanging_plate',
    archetype: 'pull_up',
    fps: 45,
    variableFrameRate: true,
    jitterPx: 2.0,
    dropShortGap: true,
    hangingPlateSwing: true,
    reps: [
      { classification: 'strict_full_rom', displacementM: 0.52, concentricSec: 0.95, topPauseSec: 0.2, eccentricSec: 1.3, bottomPauseSec: 1.0, profile: 'sinusoid' },
      { classification: 'strict_full_rom', displacementM: 0.52, concentricSec: 1.15, topPauseSec: 0.2, eccentricSec: 1.4, bottomPauseSec: 1.0, profile: 'sinusoid' },
      { classification: 'strict_full_rom', displacementM: 0.52, concentricSec: 1.4, topPauseSec: 0.2, eccentricSec: 1.5, bottomPauseSec: 0.8, profile: 'sinusoid' },
    ],
  },
  {
    id: 'weighted_dips_eccentric_first',
    archetype: 'dip',
    fps: 60,
    reps: [
      { classification: 'strict_full_rom', displacementM: 0.44, concentricSec: 0.85, topPauseSec: 0.3, eccentricSec: 1.3, bottomPauseSec: 0.2, profile: 'sinusoid' },
      { classification: 'strict_full_rom', displacementM: 0.44, concentricSec: 1.05, topPauseSec: 0.3, eccentricSec: 1.4, bottomPauseSec: 0.3, profile: 'sinusoid' },
    ],
  },
  {
    id: 'pushups_fast_tempo',
    archetype: 'push_up',
    fps: 60,
    jitterPx: 1.5,
    reps: [
      { classification: 'strict_full_rom', displacementM: 0.36, concentricSec: 0.6, topPauseSec: 0.2, eccentricSec: 0.9, bottomPauseSec: 0.15, profile: 'explosive' },
      { classification: 'strict_full_rom', displacementM: 0.36, concentricSec: 0.72, topPauseSec: 0.2, eccentricSec: 0.95, bottomPauseSec: 0.15, profile: 'sinusoid' },
      { classification: 'strict_full_rom', displacementM: 0.36, concentricSec: 0.88, topPauseSec: 0.2, eccentricSec: 1.0, bottomPauseSec: 0.15, profile: 'sinusoid' },
    ],
  },
  {
    id: 'squats_vfr_paused',
    archetype: 'squat',
    fps: 50,
    variableFrameRate: true,
    reps: [
      { classification: 'strict_full_rom', displacementM: 0.58, concentricSec: 1.05, topPauseSec: 0.4, eccentricSec: 1.5, bottomPauseSec: 1.8, profile: 'sinusoid' },
      { classification: 'strict_full_rom', displacementM: 0.58, concentricSec: 1.35, topPauseSec: 0.4, eccentricSec: 1.6, bottomPauseSec: 0.5, profile: 'sinusoid' },
    ],
  },
  {
    id: 'deadlift_concentric_first',
    archetype: 'deadlift',
    fps: 60,
    reps: [
      { classification: 'strict_full_rom', displacementM: 0.52, concentricSec: 1.1, topPauseSec: 0.4, eccentricSec: 1.2, bottomPauseSec: 1.0, profile: 'sinusoid' },
      { classification: 'strict_full_rom', displacementM: 0.52, concentricSec: 1.45, topPauseSec: 0.4, eccentricSec: 1.3, bottomPauseSec: 0.8, profile: 'sinusoid' },
    ],
  },
];

function configForArchetype(archetype: VbtArchetype, filterMethod: FilterMethod) {
  return {
    ...defaultConfigForExercise(`bench-${archetype}`, archetype),
    trackingTarget: 'anatomical' as const,
    filterMethod,
  };
}

describe('VBT scientific benchmark suite (Pull-ups, Dips, Push-ups, Squats, Deadlifts)', () => {
  const methods: FilterMethod[] = ['butterworth', 'savitzky_golay', 'one_euro'];

  it('compares Butterworth, Savitzky-Golay, and One Euro across all target movement archetypes', () => {
    const summary: Record<FilterMethod, BenchmarkMetrics[]> = {
      butterworth: [],
      savitzky_golay: [],
      one_euro: [],
    };

    for (const method of methods) {
      for (const spec of MULTI_EXERCISE_SCENARIOS) {
        const { rawTrack, pixelsPerMeter, groundTruth } = generateSyntheticTrack(spec, 1337);
        const config = configForArchetype(spec.archetype, method);
        const analysis = analyzeVbtTrack(
          rawTrack,
          calibrationFor(rawTrack.width, rawTrack.height, pixelsPerMeter),
          config,
        );
        const metrics = evaluateBenchmark(analysis.reps, groundTruth);
        summary[method].push(metrics);
      }
    }

    for (const method of ['butterworth', 'savitzky_golay'] as const) {
      let meanAbsBias = 0;
      for (const m of summary[method]) {
        expect(m.precision).toBeGreaterThanOrEqual(0.99);
        expect(m.recall).toBeGreaterThanOrEqual(0.99);
        expect(m.meanConStartErrMs).toBeLessThan(150);
        expect(m.meanConEndErrMs).toBeLessThan(150);
        expect(m.mcvMaeMs).toBeLessThan(0.08);
        expect(m.mcvRmseMs).toBeLessThan(0.10);
        expect(Math.abs(m.mcvBiasMs)).toBeLessThan(0.08);
        meanAbsBias += Math.abs(m.mcvBiasMs);
      }
      expect(meanAbsBias / summary[method].length).toBeLessThan(0.045);
    }

    for (const m of summary.one_euro) {
      expect(m.precision).toBeGreaterThanOrEqual(0.99);
      expect(m.recall).toBeGreaterThanOrEqual(0.99);
      expect(m.mcvMaeMs).toBeLessThan(0.11);
    }
  });

  it('flags partial reps, camera shake, long occlusions, and invalid calibration without fabricating m/s', () => {
    const partialSpec: SyntheticScenarioSpec = {
      id: 'partial_and_shake',
      archetype: 'pull_up',
      fps: 60,
      cameraShakePx: 8,
      longOcclusion: true,
      reps: [
        { classification: 'strict_full_rom', displacementM: 0.56, concentricSec: 0.9, topPauseSec: 0.15, eccentricSec: 1.3, bottomPauseSec: 0.8, profile: 'sinusoid' },
        { classification: 'partial_rom', displacementM: 0.28, concentricSec: 0.7, topPauseSec: 0.1, eccentricSec: 0.8, bottomPauseSec: 0.8, profile: 'sinusoid' },
      ],
    };
    const { rawTrack, pixelsPerMeter } = generateSyntheticTrack(partialSpec, 99);
    const config = defaultConfigForExercise('pull-up');

    const withCalib = analyzeVbtTrack(rawTrack, calibrationFor(rawTrack.width, rawTrack.height, pixelsPerMeter), config);
    expect(withCalib.reps.length).toBe(2);
    expect(withCalib.partialRepCount).toBeGreaterThanOrEqual(1);
    expect(withCalib.quality.flags).toContain('camera_movement');
    expect(withCalib.quality.flags).toContain('long_occlusion');

    const uncalib = analyzeVbtTrack(rawTrack, { mode: 'none', frameWidth: rawTrack.width, frameHeight: rawTrack.height }, config);
    expect(uncalib.calibration.validity).toBe('uncalibrated');
    expect(uncalib.fastestMeanVelocityMs).toBeNull();
    expect(uncalib.fastestMeanVelocityNorm).not.toBeNull();
    for (const r of uncalib.reps) {
      expect(r.meanConcentricVelocityMs).toBeNull();
      expect(r.verticalDisplacementM).toBeNull();
      expect(r.meanConcentricVelocityNorm).toBeGreaterThan(0);
    }
  });
});
