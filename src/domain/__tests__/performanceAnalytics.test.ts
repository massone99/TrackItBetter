import {
  computeAcwr,
  computeEffectiveSets,
  computeIsometricPrilepinTargets,
  computeProgressionCoach,
  computeReadinessCorrelations,
  computeRelativeStrength,
  computeRpeNormalizedIndex,
  computeSkillDropoff,
  computeStructuralBalance,
  computeTendonGuardrails,
  computeUnilateralAsymmetry,
  detectPlateaus,
  type ExerciseSessionSummary,
  type PerfSetInput,
} from '../performanceAnalytics';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = 1_700_000_000_000;

function makeSet(patch: Partial<PerfSetInput> = {}): PerfSetInput {
  return {
    workoutId: 'w1',
    startedAtMs: NOW - DAY_MS,
    exerciseId: 'pullup',
    exerciseName: 'Pull-up',
    metric: 'reps',
    category: 'pull',
    movementGroup: 'vertical-pull',
    movementTags: [],
    setIndex: 0,
    kind: 'working',
    reps: 8,
    durationSec: null,
    addedLoadKg: 0,
    assistKg: null,
    rpe: 8,
    rir: null,
    formRating: 4,
    romRating: 4,
    restSec: 180,
    side: 'both',
    pairId: null,
    ...patch,
  };
}

describe('performanceAnalytics', () => {
  it('computes OG2 isometric Prilepin targets from max holds', () => {
    const sets = [
      makeSet({ exerciseId: 'fl', exerciseName: 'Tuck Front Lever', metric: 'time', reps: null, durationSec: 16 }),
      makeSet({ exerciseId: 'fl', exerciseName: 'Tuck Front Lever', metric: 'time', reps: null, durationSec: 20 }),
    ];
    const targets = computeIsometricPrilepinTargets(sets);
    expect(targets).toHaveLength(1);
    expect(targets[0].prescription.maxHoldSec).toBe(20);
    expect(targets[0].prescription.prilepin.holdSec).toBeGreaterThan(10);
  });

  it('detects straight-arm tendon spikes and frequency warnings', () => {
    const sets: PerfSetInput[] = [];
    for (let i = 0; i < 3; i += 1) {
      sets.push(makeSet({ workoutId: `prev-${i}`, startedAtMs: NOW - 10 * DAY_MS, exerciseId: 'pl', exerciseName: 'Tuck Planche', metric: 'time', durationSec: 10 }));
    }
    for (let i = 0; i < 4; i += 1) {
      sets.push(makeSet({ workoutId: `cur-${i}`, startedAtMs: NOW - (i + 1) * DAY_MS, exerciseId: 'pl', exerciseName: 'Tuck Planche', metric: 'time', durationSec: 10 }));
      sets.push(makeSet({ workoutId: `cur-${i}`, startedAtMs: NOW - (i + 1) * DAY_MS, exerciseId: 'pl', exerciseName: 'Tuck Planche', metric: 'time', durationSec: 10 }));
    }
    const res = computeTendonGuardrails(sets, NOW);
    expect(res.straightArmSets7d).toBe(8);
    expect(res.straightArmSetsPrev7d).toBe(3);
    expect(res.straightArmSessions7d).toBe(4);
    expect(res.status).toBe('spike');
    expect(res.warnings).toContain('straight_arm_spike');
    expect(res.warnings).toContain('straight_arm_frequency');
  });

  it('computes 4-quadrant structural balance and flags dominance', () => {
    const sets = [
      ...Array.from({ length: 6 }, (_, i) => makeSet({ setIndex: i, movementGroup: 'horizontal-push' })),
      makeSet({ movementGroup: 'horizontal-pull' }),
    ];
    const matrix = computeStructuralBalance(sets, NOW);
    expect(matrix.horizontalPush).toBe(6);
    expect(matrix.horizontalPull).toBe(1);
    expect(matrix.imbalances).toContain('horizontal_push_dominant');
  });

  it('computes effective sets, ACWR, progression coach, RPE index, relative strength, plateaus, skill dropoff, and L/R asymmetry', () => {
    const eff = computeEffectiveSets([
      makeSet({ rpe: 8 }),
      makeSet({ rpe: 5 }), // warm/easy, excluded from hard sets
      makeSet({ rpe: 9 }),
    ], NOW);
    expect(eff[0].hardSets7d).toBe(2);
    expect(eff[0].totalSets7d).toBe(3);

    const acwrSets = [
      ...Array.from({ length: 8 }, () => makeSet({ startedAtMs: NOW - 2 * DAY_MS })),
      ...Array.from({ length: 4 }, () => makeSet({ startedAtMs: NOW - 15 * DAY_MS })),
    ];
    const acwr = computeAcwr(acwrSets, NOW);
    expect(acwr[0].acute7d).toBe(8);
    expect(acwr[0].chronicWeekly28d).toBe(3);
    expect(acwr[0].zone).toBe('spike');

    const sessions: ExerciseSessionSummary[] = [
      {
        workoutId: 'w1', startedAtMs: NOW - 14 * DAY_MS, exerciseId: 'dip', exerciseName: 'Ring Dip', metric: 'reps', movementGroup: 'vertical-push',
        sets: [makeSet({ reps: 8, addedLoadKg: 10, rpe: 9.5, restSec: 90, formRating: 4 })],
      },
      {
        workoutId: 'w2', startedAtMs: NOW - 7 * DAY_MS, exerciseId: 'dip', exerciseName: 'Ring Dip', metric: 'reps', movementGroup: 'vertical-push',
        sets: [makeSet({ reps: 8, addedLoadKg: 10, rpe: 9.5, restSec: 90, formRating: 4 })],
      },
      {
        workoutId: 'w3', startedAtMs: NOW - 1 * DAY_MS, exerciseId: 'dip', exerciseName: 'Ring Dip', metric: 'reps', movementGroup: 'vertical-push',
        sets: [makeSet({ reps: 8, addedLoadKg: 10, rpe: 9.5, restSec: 90, formRating: 4 })],
      },
    ];
    expect(computeProgressionCoach(sessions)[0].confidence).toBe('repeat');
    expect(computeRpeNormalizedIndex(sessions, 70)[0].formGatedBest).toBeGreaterThan(0);
    expect(computeRelativeStrength(sessions, 70)[0].ratioToBw).toBeGreaterThan(1);
    expect(detectPlateaus(sessions, 70)[0].limiter).toBe('rpe_ceiling');

    const skillSessions: ExerciseSessionSummary[] = [{
      workoutId: 'w4', startedAtMs: NOW - DAY_MS, exerciseId: 'hs', exerciseName: 'Handstand', metric: 'time', movementGroup: 'vertical-push',
      sets: [
        makeSet({ exerciseId: 'hs', metric: 'time', reps: null, durationSec: 30, formRating: 5 }),
        makeSet({ exerciseId: 'hs', metric: 'time', reps: null, durationSec: 28, formRating: 5 }),
        makeSet({ exerciseId: 'hs', metric: 'time', reps: null, durationSec: 18, formRating: 3 }),
      ],
    }];
    expect(computeSkillDropoff(skillSessions)[0].dropoffSetIndex).toBe(3);

    const asym = computeUnilateralAsymmetry([
      makeSet({ exerciseId: 'oa', exerciseName: 'One-arm Row', pairId: 'p1', side: 'left', reps: 10 }),
      makeSet({ exerciseId: 'oa', exerciseName: 'One-arm Row', pairId: 'p1', side: 'right', reps: 7 }),
    ]);
    expect(asym[0].flagged).toBe(true);
    expect(asym[0].strongerSide).toBe('L');
    expect(asym[0].gapPct).toBe(30);
  });

  it('correlates pre-workout sleep, energy, and soreness with workout performance', () => {
    const workouts = [
      { workoutId: 'w1', startedAtMs: NOW - 4 * DAY_MS, sleep: 2, energy: 2, soreness: 5, sessionRpe: 9 },
      { workoutId: 'w2', startedAtMs: NOW - 3 * DAY_MS, sleep: 3, energy: 3, soreness: 3, sessionRpe: 8 },
      { workoutId: 'w3', startedAtMs: NOW - 2 * DAY_MS, sleep: 5, energy: 5, soreness: 1, sessionRpe: 7 },
    ];
    const sets = [
      makeSet({ workoutId: 'w1', reps: 5, addedLoadKg: 0, rpe: 9.5, formRating: 3 }),
      makeSet({ workoutId: 'w2', reps: 8, addedLoadKg: 10, rpe: 8, formRating: 4 }),
      makeSet({ workoutId: 'w3', reps: 10, addedLoadKg: 20, rpe: 7, formRating: 5 }),
    ];
    const res = computeReadinessCorrelations(workouts, sets, 70);
    const sleep = res.find((r) => r.metric === 'sleep')!;
    const energy = res.find((r) => r.metric === 'energy')!;
    const soreness = res.find((r) => r.metric === 'soreness')!;

    expect(sleep.sampleCount).toBe(3);
    expect(sleep.outputR).toBeGreaterThan(0.9);
    expect(sleep.strength).toBe('strong_positive');
    expect(sleep.highOutputDeltaPct).toBeGreaterThan(0);

    expect(energy.outputR).toBeGreaterThan(0.9);
    expect(soreness.outputR).toBeLessThan(-0.9);
    expect(soreness.strength).toBe('strong_negative');

    const insufficient = computeReadinessCorrelations(workouts.slice(0, 2), sets, 70);
    expect(insufficient.every((r) => r.strength === 'insufficient')).toBe(true);
  });
});
