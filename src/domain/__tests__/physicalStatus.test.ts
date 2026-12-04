import {
  analyzePhysicalStatus,
  DEFAULT_PHYSICAL_STATUS_CONFIG,
  normalizePhysicalStatusConfig,
  parseRegionalSoreness,
  toDateKey,
  type PhysicalStatusEntry,
  type StatusWorkoutSet,
} from '../physicalStatus';

function makeEntry(overrides: Partial<PhysicalStatusEntry> & { dateKey: string }): PhysicalStatusEntry {
  const [y, m, d] = overrides.dateKey.split('-').map(Number);
  return {
    id: overrides.id ?? overrides.dateKey,
    recordedAt: overrides.recordedAt ?? new Date(y, m - 1, d, 8, 0, 0),
    sleepHours: null,
    sleepQuality: null,
    energy: null,
    stress: null,
    soreness: null,
    restingHr: null,
    hrvMs: null,
    perfValue: null,
    regionalSoreness: {},
    note: null,
    ...overrides,
  };
}

describe('analyzePhysicalStatus', () => {
  const now = new Date(2026, 11, 4, 10, 0, 0);

  it('returns insufficient when no check-ins and no workouts exist', () => {
    const result = analyzePhysicalStatus({ entries: [], workoutSets: [], now });
    expect(result.verdict).toBe('insufficient');
    expect(result.score).toBeNull();
    expect(result.factors).toEqual([]);
    expect(result.workload.status).toBe('insufficient');
    expect(result.groupRecovery.every((g) => g.status === 'untrained' && g.percent === 100)).toBe(true);
  });

  it('computes personal rolling baselines from >= 3 prior days and scores biometrics against them', () => {
    const entries: PhysicalStatusEntry[] = [
      makeEntry({ dateKey: '2026-12-01', hrvMs: 60, restingHr: 52, perfValue: 50, sleepHours: 7.5 }),
      makeEntry({ dateKey: '2026-12-02', hrvMs: 62, restingHr: 54, perfValue: 51, sleepHours: 7.5 }),
      makeEntry({ dateKey: '2026-12-03', hrvMs: 58, restingHr: 53, perfValue: 49, sleepHours: 7.5 }),
      makeEntry({
        dateKey: toDateKey(now),
        hrvMs: 66,
        restingHr: 51,
        perfValue: 52,
        sleepHours: 8,
        sleepQuality: 5,
        energy: 5,
        soreness: 1,
        stress: 1,
      }),
    ];

    const result = analyzePhysicalStatus({ entries, workoutSets: [], now, perfUnit: 'kg' });
    expect(result.baselines.hrvMs).toBe(60);
    expect(result.baselines.restingHr).toBe(53);
    expect(result.baselines.perfValue).toBe(50);
    expect(result.verdict).toBe('ready');
    expect(result.score).toBeGreaterThanOrEqual(90);
    expect(result.confidence).toBe('high');

    const hrvFactor = result.factors.find((f) => f.id === 'hrvMs');
    expect(hrvFactor?.deltaText).toBe('+10%');
    expect(hrvFactor?.score).toBe(100);
  });

  it('normalizes weights for partial check-ins and caps verdict on severe regional soreness', () => {
    const entries: PhysicalStatusEntry[] = [
      makeEntry({
        dateKey: toDateKey(now),
        energy: 5,
        sleepQuality: 5,
        regionalSoreness: { elbows: 3 },
      }),
    ];

    const result = analyzePhysicalStatus({ entries, workoutSets: [], now });
    const weightSum = result.factors.reduce((sum, f) => sum + f.normalizedWeight, 0);
    expect(weightSum).toBeGreaterThanOrEqual(99);
    expect(weightSum).toBeLessThanOrEqual(101);
    expect(result.verdict).toBe('caution');
  });

  it('tracks post-workout recovery window and movement-group recovery', () => {
    const sixHoursAgo = new Date(now.getTime() - 6 * 3_600_000);
    const workoutSets: StatusWorkoutSet[] = Array.from({ length: 10 }, () => ({
      workoutId: 'w1',
      workoutStartedAt: new Date(sixHoursAgo.getTime() - 3_600_000),
      workoutEndedAt: sixHoursAgo,
      rpe: 9,
      category: 'push',
      extraCategories: [],
      movementGroup: 'horizontal-push',
    }));

    const result = analyzePhysicalStatus({ entries: [], workoutSets, now });
    expect(result.hoursSinceLastWorkout).toBe(6);
    const push = result.groupRecovery.find((g) => g.group === 'push');
    const pull = result.groupRecovery.find((g) => g.group === 'pull');
    expect(push?.status).toBe('fatigued');
    expect(push?.setsLast72h).toBe(10);
    expect(pull?.status).toBe('untrained');
    expect(result.verdict).toBe('fatigued');
  });

  it('detects ACWR overload and adds workload spike factor', () => {
    const sets: StatusWorkoutSet[] = [];
    // Chronic baseline: 1 workout/week in weeks 2..4 with 4 sets
    for (const daysAgo of [10, 17, 24]) {
      const t = new Date(now.getTime() - daysAgo * 86_400_000);
      for (let i = 0; i < 4; i += 1) {
        sets.push({
          workoutId: `w-${daysAgo}`,
          workoutStartedAt: t,
          workoutEndedAt: t,
          rpe: 8,
          category: 'pull',
          extraCategories: [],
          movementGroup: 'vertical-pull',
        });
      }
    }
    // Acute spike: 18 sets in last 7 days
    const recent = new Date(now.getTime() - 48 * 3_600_000);
    for (let i = 0; i < 18; i += 1) {
      sets.push({
        workoutId: 'w-recent',
        workoutStartedAt: recent,
        workoutEndedAt: recent,
        rpe: 8,
        category: 'pull',
        extraCategories: [],
        movementGroup: 'vertical-pull',
      });
    }

    const result = analyzePhysicalStatus({ entries: [], workoutSets: sets, now });
    expect(result.workload.status).toBe('overload');
    expect(result.workload.acwr).toBeGreaterThan(1.5);
    expect(result.factors.some((f) => f.id === 'workload')).toBe(true);
  });

  it('parses regional soreness JSON safely', () => {
    expect(parseRegionalSoreness('{"shoulders":2,"invalid":9}')).toEqual({ shoulders: 2 });
    expect(parseRegionalSoreness('bad-json')).toEqual({});
  });

  it('excludes mobility sets from recovery, group fatigue, and ACWR while comparing mobility to mobility', () => {
    const twoHoursAgo = new Date(now.getTime() - 2 * 3_600_000);
    const nineDaysAgo = new Date(now.getTime() - 9 * 86_400_000);
    const mobilitySets: StatusWorkoutSet[] = [
      // 4 recent mobility sets across 2 sessions (category, extraCategories, block)
      {
        workoutId: 'm1',
        workoutStartedAt: twoHoursAgo,
        workoutEndedAt: twoHoursAgo,
        rpe: 9,
        category: 'mobility',
        extraCategories: [],
        movementGroup: 'squat',
      },
      {
        workoutId: 'm1',
        workoutStartedAt: twoHoursAgo,
        workoutEndedAt: twoHoursAgo,
        rpe: 9,
        category: 'push',
        extraCategories: ['mobility'],
        movementGroup: 'horizontal-push',
      },
      {
        workoutId: 'm2',
        workoutStartedAt: new Date(now.getTime() - 3 * 86_400_000),
        workoutEndedAt: new Date(now.getTime() - 3 * 86_400_000),
        rpe: 8,
        category: 'legs',
        extraCategories: [],
        movementGroup: 'squat',
        block: 'mobility',
      },
      {
        workoutId: 'm2',
        workoutStartedAt: new Date(now.getTime() - 3 * 86_400_000),
        workoutEndedAt: new Date(now.getTime() - 3 * 86_400_000),
        rpe: 8,
        category: 'mobility',
        extraCategories: [],
        movementGroup: null,
      },
      // 2 mobility sets in previous 7d
      {
        workoutId: 'm-prev',
        workoutStartedAt: nineDaysAgo,
        workoutEndedAt: nineDaysAgo,
        rpe: 7,
        category: 'mobility',
        extraCategories: [],
        movementGroup: null,
      },
      {
        workoutId: 'm-prev',
        workoutStartedAt: nineDaysAgo,
        workoutEndedAt: nineDaysAgo,
        rpe: 7,
        category: 'mobility',
        extraCategories: [],
        movementGroup: null,
      },
    ];

    const result = analyzePhysicalStatus({ entries: [], workoutSets: mobilitySets, now });
    expect(result.verdict).toBe('insufficient');
    expect(result.score).toBeNull();
    expect(result.hoursSinceLastWorkout).toBeNull();
    expect(result.workload.acute7d).toBe(0);
    expect(result.groupRecovery.every((g) => g.status === 'untrained' && g.setsLast72h === 0)).toBe(true);

    expect(result.mobility).toEqual({
      sets7d: 4,
      setsPrev7d: 2,
      sessions7d: 2,
      sessionsPrev7d: 1,
      weeklyAvg28d: 1.5,
      deltaSetsVsPrev7d: 2,
      ratioVs28dAvg: 2.67,
      hoursSinceLast: 2,
      status: 'up',
    });
  });

  it('respects custom PhysicalStatusConfig thresholds, weights, and regional cap toggle', () => {
    const entries: PhysicalStatusEntry[] = [
      makeEntry({
        dateKey: toDateKey(now),
        sleepHours: 7,
        energy: 4,
        regionalSoreness: { shoulders: 3 },
      }),
    ];

    const custom = normalizePhysicalStatusConfig({
      readyThreshold: 60,
      cautionThreshold: 40,
      sleepTargetHours: 7,
      capOnSevereRegional: false,
      weights: {
        ...DEFAULT_PHYSICAL_STATUS_CONFIG.weights,
        regionalSoreness: 0,
      },
    });

    const result = analyzePhysicalStatus({ entries, workoutSets: [], now, config: custom });
    expect(result.factors.some((f) => f.id === 'regionalSoreness')).toBe(false);
    expect(result.score).toBeGreaterThanOrEqual(60);
    expect(result.verdict).toBe('ready');
  });

  it('normalizes and clamps out-of-range config values', () => {
    const normalized = normalizePhysicalStatusConfig({
      readyThreshold: 62,
      cautionThreshold: 70, // should be clamped <= readyThreshold - 5
      acwrHighThreshold: 1.8,
      acwrOverloadThreshold: 1.5, // should be clamped >= acwrHighThreshold + 0.1
      weights: { ...DEFAULT_PHYSICAL_STATUS_CONFIG.weights, hrvMs: 99 },
    });
    expect(normalized.readyThreshold).toBe(62);
    expect(normalized.cautionThreshold).toBe(57);
    expect(normalized.acwrHighThreshold).toBe(1.8);
    expect(normalized.acwrOverloadThreshold).toBe(1.9);
    expect(normalized.weights.hrvMs).toBe(40);
  });
});
