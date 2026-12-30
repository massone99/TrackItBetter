import { dailyTarget, hardOf, parseDailyReps, splitDaily } from '../dailyReps';
import type { EstablishedMax } from '../maxSizing';
import { resolveSession, type ResolvedPrescription } from '../programCycle';
import type { DailyReps, UserProgramExercise, UserProgramSession } from '../userProgram';

/** The worked example of the lecture: 15 weekly sets over 5 workouts, RFEM 2/4, three pull-up variations. */
const MAXES = { wide: 10, chin: 16, aussie: 25 };
const RULE = { sets: 3, short: 4 };

describe('the target', () => {
  it('is the lecture’s: 40, and 55 with the maxes of two cycles later', () => {
    expect(dailyTarget(Object.values(MAXES), RULE)).toBe(40);
    expect(dailyTarget([15, 21, 30], RULE)).toBe(55);
  });
  it('stays usable with a max under the reserve', () => {
    expect(dailyTarget([3], RULE)).toBe(5);
  });
});

describe('the sets that reach it', () => {
  it('are the lecture’s: 5 × 8, and 3 × 12 with a remainder of 4', () => {
    expect(splitDaily(40, [{ reps: 8, sets: 3 }])).toEqual([[8, 8, 8, 8, 8]]);
    expect(splitDaily(40, [{ reps: 12, sets: 3 }])).toEqual([[12, 12, 12, 4]]);
  });
  it('are shared as the planned sets are, with one remainder at the end', () => {
    expect(splitDaily(75, [{ reps: 9, sets: 3 }, { reps: 7, sets: 3 }])).toEqual([[9, 9, 9, 9, 9], [7, 7, 7, 7, 2]]);
  });
  it('always add up, leave no exercise out and never go over a full set', () => {
    for (let total = 10; total <= 160; total += 5) {
      for (const reps of [[1, 1], [6, 20], [20, 6], [30, 30], [9, 7, 12], [15]]) {
        for (const weights of [[1, 4, 2], [4, 1, 1], [3, 3, 3]]) {
          const parts = reps.map((value, index) => ({ reps: value, sets: weights[index] }));
          const split = splitDaily(total, parts);
          const full = split.some((values) => values.length === 20);
          if (!full) expect(split.flat().reduce((sum, value) => sum + value, 0)).toBe(total);
          split.forEach((values, index) => {
            expect(values.length).toBeGreaterThan(0);
            for (const value of values) { expect(value).toBeGreaterThan(0); expect(value).toBeLessThanOrEqual(reps[index]); }
          });
        }
      }
    }
  });
  it('open with a full set also when there is not one for each', () => {
    expect(splitDaily(25, [{ reps: 14, sets: 1 }, { reps: 21, sets: 1 }])).toEqual([[14], [11]]);
    expect(splitDaily(10, [{ reps: 14, sets: 1 }, { reps: 21, sets: 1 }])).toEqual([[9], [1]]);
  });
  it('count as volume only within the rotation', () => {
    expect(hardOf([12, 12, 12, 4], 16, 4)).toBe(3);
    expect(hardOf([23, 21], 25, 4)).toBe(2);
  });
});

describe('a workout with a daily target', () => {
  const exercise = (id: string, by: number, change: Partial<UserProgramExercise> = {}, rule: Partial<DailyReps> = {}): UserProgramExercise => ({ id: `${id}-${by}`, exerciseId: id, sets: 3, target: null, fromMax: { kind: 'short', by }, dailyReps: { mark: 'pull', target: null, ...RULE, ...rule }, ...change });
  const session = (name: string, exercises: UserProgramExercise[], groupId: string | null = 'w1'): UserProgramSession => ({ id: name, name, exercises, groupId });
  const max = (value: number): EstablishedMax => ({ value, loadKg: null, at: '2026-12-01T10:00:00Z' });
  const week = [session('A', [exercise('wide', 2)]), session('B', [exercise('chin', 4)]), session('C', [exercise('aussie', 2)]), session('other', [exercise('unknown', 2)], 'w2')];
  const due = (item: UserProgramSession, maxes: Record<string, number> = MAXES, sessions = week, metric = 'reps') => resolveSession({ sessions, cycle: null }, item, { maxes: new Map(Object.entries(maxes).map(([id, value]) => [id, max(value)])), metricOf: () => metric }, null).exercises as ResolvedPrescription[];
  const sets = (list: ReturnType<typeof due>) => list.map((item) => item.setTargets ?? Array.from({ length: item.sets }, () => item.target));

  it('takes the target from the variations of its week', () => {
    expect(week.slice(0, 3).map((item) => sets(due(item))[0])).toEqual([[8, 8, 8, 8, 8], [12, 12, 12, 4], [23, 17]]);
    expect(due(week[0])[0].daily).toEqual({ mark: 'pull', target: 40, full: 8 });
  });
  it('does the planned sets while a max is missing or being found', () => {
    expect(sets(due(week[0], { wide: 10, chin: 16 }))).toEqual([[8, 8, 8]]);
    expect(due(week[0], { chin: 16, aussie: 25 })[0]).toMatchObject({ test: true, sets: 1 });
    expect(sets(due(session('A', [exercise('wide', 2, {}, { target: 24 })]), { wide: 10 }))).toEqual([[8, 8, 8]]);
    // Of two that share it, one is tested: the other does not take its reps too.
    const pair = session('AB', [exercise('wide', 2, {}, { target: 40 }), exercise('new', 2, {}, { target: 40 })]);
    expect(sets(due(pair, { wide: 10 }))).toEqual([[8, 8, 8], [null]]);
  });
  it('keeps the planned sets when an exercise that shared it was taken out, and on holds', () => {
    expect(sets(due(session('A', [exercise('wide', 2, {}, { target: 60, together: 2 })])))).toEqual([[8, 8, 8]]);
    expect(due(week[0], MAXES, week, 'time')[0].daily).toBeUndefined();
  });
  it('leaves the others alone, and is not a max test in disguise', () => {
    const mixed = session('A', [exercise('wide', 2, {}, { target: 40 }), exercise('chin', 4, { dailyReps: null }), exercise('aussie', 3, {}, { mark: 'legs', target: 50 })]);
    expect(sets(due(mixed))).toEqual([[8, 8, 8, 8, 8], [12, 12, 12], [22, 22, 6]]);
  });
});

it('reads only rules that make sense', () => {
  expect(parseDailyReps({ mark: ' pull ', target: 40 })).toEqual({ mark: 'pull', target: 40, sets: 3, short: 4 });
  expect(parseDailyReps({ mark: 'pull', sets: 14 / 3, short: 3, together: 2 })).toEqual({ mark: 'pull', target: null, sets: 14 / 3, short: 3, together: 2 });
  for (const bad of [null, 'x', {}, { mark: 'pull' }, { mark: '', target: 40 }, { mark: 'pull', target: Number.NaN }, { mark: 'pull', target: -5 }]) expect(parseDailyReps(bad)).toBeNull();
});
