import catalog from '../../../../db/seed/exercises.json';
import { resolveSession } from '../../../../domain/programCycle';
import { afterReps, afterValues, newAfterTest, testedSets, withSize } from '../afterTest';
import { afterOfSlot, kbogesMethod, ownAfterCount, testWorkouts, type KBogesSettings } from '../kboges';
import { draftProgram } from '../save';

jest.mock('../../../../db/client', () => ({ db: {}, initializeDatabase: jest.fn(async () => undefined) }));
jest.mock('expo-crypto', () => ({ randomUUID: jest.requireActual('node:crypto').randomUUID }));

const library = (Array.isArray(catalog) ? catalog : (catalog as { exercises: unknown[] }).exercises) as { id: string; name: string; metric: string }[];
const metrics = new Map(library.map((exercise) => [exercise.id, exercise.metric]));
const base = kbogesMethod.parse(null);
const sessionsOf = (settings: KBogesSettings) => draftProgram(kbogesMethod, settings, 'en', library)!.sessions;
const find = (settings: KBogesSettings, week: 'first' | 'last', exercise: string) => {
  const sessions = sessionsOf(settings);
  const group = week === 'first' ? /^W1 ·/ : new RegExp(`^W${settings.weeks + 2} ·`);
  return sessions.filter((session) => group.test(session.name)).flatMap((session) => session.exercises).find((item) => item.exerciseId === exercise && (item.perSet?.some((plan) => plan.test) || (typeof item.fromMax === 'object' && item.fromMax?.kind === 'max')))!;
};

describe('sets after a max test', () => {
  it('sizes each set from the max, in reps, in shares and for holds', () => {
    expect(afterReps(newAfterTest(3, 4, { each: true, short: [2, 3, 4, 4, 4, 4] }), 12, 'reps')).toEqual([10, 9, 8]);
    expect(afterReps(newAfterTest(2, 4, { kind: 'percent', each: true, percent: [80, 60, 60, 60, 60, 60] }), 10, 'reps')).toEqual([8, 6]);
    expect(afterReps(newAfterTest(2, 3), 40, 'time')).toEqual([28, 28]);
    expect(afterReps(newAfterTest(0, 4), 12, 'reps')).toEqual([]);
  });

  it('keeps every set easier than the max, also when a share rounds up to it', () => {
    const share = (percent: number, max: number) => afterReps(newAfterTest(1, 4, { kind: 'percent', percent: Array(6).fill(percent) }), max, 'reps')[0];
    expect([share(70, 2), share(70, 3), share(95, 12), share(70, 1), share(70, 10)]).toEqual([1, 2, 11, 1, 7]);
  });

  it('says what it does: the same for all or set by set, with nothing lost between the two', () => {
    const own = withSize({ ...newAfterTest(3, 4), each: true }, 0, 2);
    expect(afterValues(own)).toEqual([2, 4, 4]);
    const alike = { ...own, each: false };
    expect(afterValues(alike)).toEqual([2, 2, 2]);
    expect(afterValues({ ...withSize(alike, null, 3), each: true })).toEqual([3, 4, 4]);
    // One set for a while, then three again.
    expect(afterValues({ ...withSize({ ...own, sets: 1 }, null, 3), sets: 3 })).toEqual([3, 4, 4]);
    // Never told apart: one number moves them all.
    expect(afterValues({ ...withSize(newAfterTest(2, 4), null, 1), each: true })).toEqual([1, 1]);
    expect(afterValues({ ...alike, kind: 'percent' })).toEqual([70, 70, 70]);
  });

  it('counts the groups and exercises that differ from the block', () => {
    expect([ownAfterCount(base, 'start'), ownAfterCount(base, 'end')]).toEqual([0, 0]);
    const grip = (end: ReturnType<typeof newAfterTest> | null) => ownAfterCount({ ...base, groupAfterTest: { ...base.groupAfterTest, push: { start: null, end: newAfterTest(1, 2) }, grip: { start: null, end } } }, 'end');
    expect([grip(newAfterTest(0, 3)), grip(null), grip(newAfterTest(2, 3))]).toEqual([1, 1, 2]);
  });

  it('keeps the long rest after the max only when the others rest less', () => {
    expect(testedSets(newAfterTest(2, 4), 180, false)).toEqual({ fromMax: { short: 4 }, perSet: [{ test: true }, { value: 4 }, { value: 4 }], restSeconds: 180 });
    expect(testedSets(newAfterTest(1, 4, { rest: 90 }), 180, true)).toEqual({ fromMax: { short: 4 }, perSet: [{ test: true, always: true, restSec: 180 }, { value: 4 }], restSeconds: 90 });
    expect(testedSets(newAfterTest(0, 4), 180, true)).toEqual({ sets: 1, fromMax: 'max', restSeconds: 180 });
  });

  it('lets an exercise win over its group, and the group over the block, for each test on its own', () => {
    const settings = kbogesMethod.parse({
      ...base,
      afterTest: { start: newAfterTest(3, 2), end: newAfterTest(1, 5) },
      groupAfterTest: { ...base.groupAfterTest, push: { start: newAfterTest(0, 4), end: null }, grip: { start: null, end: newAfterTest(2, 3, { kind: 'percent' }) } },
      exercises: { ...base.exercises, push: base.exercises.push.map((slot, index) => (index === 1 ? { ...slot, afterTest: { start: null, end: newAfterTest(4, 3) } } : slot)) },
    });
    expect([0, 1].map((letter) => (['start', 'end'] as const).map((when) => afterOfSlot(settings, when, 'push', letter as 0 | 1).sets))).toEqual([[0, 1], [0, 4]]);
    const [first, second] = settings.exercises.push.map((slot) => slot.exercise);
    expect(find(settings, 'first', first).sets).toBe(1);
    expect(find(settings, 'last', first).perSet).toEqual([{ value: null, test: true, always: true }, { value: 5 }]);
    expect(find(settings, 'last', second).sets).toBe(5);
    expect(find(settings, 'first', settings.exercises.pull[0].exercise).sets).toBe(4);
    // The grip follows the block when told to, and its own number of hangs otherwise.
    expect(find(settings, 'first', settings.grip).sets).toBe(4);
    expect(find(settings, 'last', settings.grip).fromMax).toEqual({ kind: 'percent', percent: 70 });
  });

  it('tests again at the end even right after a max, but skips a recent one in the first week unless told not to', () => {
    const now = new Date('2026-12-23T10:00:00Z');
    const settings = { ...base, afterTest: { start: newAfterTest(2, 4), end: newAfterTest(2, 4) } };
    const pull = settings.exercises.pull[0].exercise;
    const context = { maxes: new Map([[pull, { value: 12, loadKg: null, at: '2026-12-20T10:00:00.000Z' }]]), metricOf: (id: string) => metrics.get(id) ?? 'reps', now };
    const sets = (own: KBogesSettings, week: 'first' | 'last') => {
      const program = draftProgram(kbogesMethod, own, 'en', library)!;
      return resolveSession(program, { id: 'x', name: 'x', exercises: [find(own, week, pull)] }, context, null).exercises[0].sets;
    };
    expect([sets(settings, 'first'), sets(settings, 'last'), sets({ ...settings, skipRecent: false }, 'first')]).toEqual([2, 3, 3]);
  });

  it('spreads the last tests over the chosen workouts and tells how long they take', () => {
    const count = (settings: KBogesSettings) => sessionsOf(settings).filter((session) => session.name.startsWith(`W${settings.weeks + 2} ·`)).length - 2;
    expect([count(base), count({ ...base, days: 4 }), count({ ...base, testDays: 3 })]).toEqual([1, 2, 3]);
    const metricOf = (id: string) => metrics.get(id);
    const one = testWorkouts(base, metricOf).end;
    const more = testWorkouts({ ...base, afterTest: { ...base.afterTest, end: newAfterTest(3, 4) } }, metricOf).end;
    expect([one.length, one[0].sets, more[0].sets]).toEqual([1, 10, 37]);
    expect(testWorkouts({ ...base, testDays: 3 }, metricOf)).toMatchObject({ easy: 2, end: [{}, {}, {}] });
    expect(more[0].minutes).toBeGreaterThan(one[0].minutes);
    expect(testWorkouts({ ...base, testWeek: false }, metricOf).start).toEqual([]);
  });

  it('leaves the exercises not tested that day out of the first week when they get no sets', () => {
    const first = sessionsOf({ ...base, startSets: 0 }).filter((session) => session.name.startsWith('W1 ·'));
    expect(first.flatMap((session) => session.exercises).every((item) => item.perSet?.some((plan) => plan.test) || (typeof item.fromMax === 'object' && item.fromMax?.kind === 'max'))).toBe(true);
  });

  it('opens older settings with the sets they had, and repairs damaged ones', () => {
    const { afterTest: _a, groupAfterTest: _g, skipRecent: _s, testDays: _t, startSets: _n, ...older } = base;
    const opened = kbogesMethod.parse({ ...older, startReserve: 3 });
    expect([opened.afterTest.start.sets, opened.afterTest.start.short[0], opened.afterTest.end.sets, opened.groupAfterTest.grip.start?.sets]).toEqual([2, 3, 0, 0]);
    const broken = kbogesMethod.parse({ ...base, afterTest: { start: { sets: 99, kind: 'x', short: [0, 'a'], rest: 5 }, end: 3 }, groupAfterTest: { push: { start: 'no' } }, testDays: 9, skipRecent: 'x' });
    expect(broken.afterTest.start).toMatchObject({ sets: 6, kind: 'short', rest: 15 });
    expect(broken.afterTest.start.short).toEqual([1, 4, 4, 4, 4, 4]);
    expect([broken.afterTest.end, broken.groupAfterTest.push, broken.testDays, broken.skipRecent]).toEqual([base.afterTest.end, { start: null, end: null }, 3, true]);
    expect(kbogesMethod.parse(JSON.parse(JSON.stringify(broken)))).toEqual(broken);
  });
});
