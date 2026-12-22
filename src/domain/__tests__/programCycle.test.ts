import type { EstablishedMax } from '../maxSizing';
import { CYCLE_PRESETS, cycleState, exercisesFromMax, goToWeek, newCycle, NO_STEPS, parseCycle, resolveSession, shareWeeklySets, stateAtWeek, type CycleState, type CycleWeek, type ProgramCycle, type ResolveContext } from '../programCycle';
import type { UserProgramExercise, UserProgramSession } from '../userProgram';

const cycle = (weeks: CycleWeek[], more: Partial<ProgramCycle> = {}): ProgramCycle => ({ weeks, steps: NO_STEPS, sizing: 'planned', pace: 'date', perWeek: 3, roundLoadKg: 0, roundLoadLegsKg: 0, anchor: null, ...more });
const max = (value: number, loadKg: number | null = null, at = '2026-01-01T10:00:00.000Z'): EstablishedMax => ({ value, loadKg, at });
const exercise = (more: Partial<UserProgramExercise> = {}): UserProgramExercise => ({ id: 'e', exerciseId: 'x', sets: 3, target: 8, ...more });
const context = (maxes: Record<string, EstablishedMax> = {}, metric = 'reps', legs = false): ResolveContext => ({ maxes: new Map(Object.entries(maxes)), metricOf: () => metric, isLegs: () => legs });
const resolve = (item: UserProgramExercise, plan: ProgramCycle | null, state: CycleState | null, ctx = context(), sessions = 1) => {
  const session: UserProgramSession = { id: 's', name: 'A', exercises: [item] };
  return resolveSession({ cycle: plan, sessions: Array.from({ length: sessions }, () => session) }, session, ctx, state).exercises[0];
};
const across = (item: UserProgramExercise, plan: ProgramCycle, pick: (r: ReturnType<typeof resolve>) => unknown, ctx = context()) => plan.weeks.map((_, week) => pick(resolve(item, plan, stateAtWeek(plan, week), ctx)));

describe('which week it is', () => {
  const at = new Date(2026, 9, 20, 18, 0);
  const train3: CycleWeek[] = [{ kind: 'train' }, { kind: 'train' }, { kind: 'easy' }];

  it('waits for the first workout', () => {
    expect(cycleState(cycle(train3), [], at)).toMatchObject({ week: 0, round: 0, doneThisWeek: 0, weekStart: null });
  });

  it('moves with the calendar, over the end of daylight saving time and into the next repeat', () => {
    const plan = cycle(train3, { anchor: { at: at.toISOString(), week: 0, round: 0 } });
    expect(cycleState(plan, [], new Date(2026, 9, 26, 23, 59))).toMatchObject({ week: 0, round: 0 });
    expect(cycleState(plan, [], new Date(2026, 9, 27, 0, 1))).toMatchObject({ week: 1, step: 1, nextWeekOn: new Date(2026, 10, 3) });
    expect(cycleState(plan, [], new Date(2026, 10, 10, 9))).toMatchObject({ week: 0, round: 1, step: 0 });
  });

  it('moves once the workouts of the week are done, whenever that is', () => {
    const plan = cycle(train3, { pace: 'workouts', perWeek: 2, anchor: { at: at.toISOString(), week: 0, round: 0 } });
    const days = [0, 9, 20].map((day) => new Date(2026, 9, 20 + day, 19));
    expect(cycleState(plan, days.slice(0, 1), new Date(2027, 0, 1))).toMatchObject({ week: 0, doneThisWeek: 1, nextWeekOn: null });
    expect(cycleState(plan, days, new Date(2027, 0, 1))).toMatchObject({ week: 1, doneThisWeek: 1 });
    // A workout from before the start does not count.
    expect(cycleState(plan, [new Date(2026, 9, 1)], at)).toMatchObject({ week: 0, doneThisWeek: 0 });
  });

  it('can be put at any week and goes on from there', () => {
    const plan = goToWeek(cycle(train3, { anchor: { at: '2026-01-01T00:00:00.000Z', week: 0, round: 0 } }), 2, 4, at);
    expect(cycleState(plan, [], at)).toMatchObject({ week: 2, round: 4 });
    expect(cycleState(plan, [], new Date(2026, 9, 27, 12))).toMatchObject({ week: 0, round: 5 });
  });
});

describe('weekly steps', () => {
  it('add up over training weeks; an easy week keeps the level and halves the sets', () => {
    const plan = { ...newCycle('reps', 3) };
    expect(across(exercise(), plan, (r) => `${r.sets}x${r.target}`)).toEqual(['3x8', '3x9', '3x10', '3x11', '3x12', '2x12']);
  });
  it('raise the load, and again at each repeat, legs by their own amount', () => {
    const plan = cycle([{ kind: 'train' }, { kind: 'train' }], { steps: { ...NO_STEPS, loadKg: 2.5 }, roundLoadKg: 2.5, roundLoadLegsKg: 5 });
    const load = (round: number, legs: boolean) => resolve(exercise({ loadKg: 20 }), plan, stateAtWeek(plan, 1, round), context({}, 'reps_load', legs)).loadKg;
    expect([load(0, false), load(2, false), load(2, true)]).toEqual([22.5, 27.5, 32.5]);
  });
  it('shorten the rest, but not to nothing', () => {
    const plan = cycle(Array.from({ length: 12 }, () => ({ kind: 'train' as const })), { steps: { ...NO_STEPS, restSec: 10 } });
    expect(across(exercise({ restSeconds: 90 }), plan, (r) => r.restSeconds).slice(0, 4)).toEqual([90, 80, 70, 60]);
    expect(across(exercise({ restSeconds: 90 }), plan, (r) => r.restSeconds)[11]).toBe(15);
  });
  it('leave warm-up and mobility alone', () => {
    const plan = newCycle('reps', 3);
    expect(resolve(exercise({ block: 'warmup' }), plan, stateAtWeek(plan, 3)).target).toBe(8);
  });
  it('add one rep to one set, workout after workout', () => {
    const plan = cycle([{ kind: 'train' }, { kind: 'train' }], { steps: { ...NO_STEPS, dripReps: 1 }, perWeek: 3 });
    const item = exercise({ sets: 10, fromMax: { kind: 'percent', percent: 30 } });
    const reps = (week: number, ordinal: number) => { const r = resolve(item, plan, stateAtWeek(plan, week, 0, ordinal), context({ x: max(10) })); return r.setTargets ?? Array(r.sets).fill(r.target); };
    expect(reps(0, 0)).toEqual(Array(10).fill(3));
    expect(reps(0, 1)).toEqual([4, ...Array(9).fill(3)]);
    expect(reps(1, 0)).toEqual([4, 4, 4, ...Array(7).fill(3)]);
  });
  it('move only the top set of a ramp', () => {
    const plan = cycle(Array.from({ length: 6 }, () => ({ kind: 'train' as const })), { steps: { ...NO_STEPS, reps: 1 } });
    const ramp = exercise({ loadKg: 60, perSet: [{ value: 10, loadPct: 50 }, { value: 10, loadPct: 75 }, { value: 5, loadPct: 100 }] });
    const last = resolve(ramp, plan, stateAtWeek(plan, 5), context({}, 'reps_load'));
    expect(last).toMatchObject({ sets: 3, setLoads: [30, 45, 60] });
    expect(resolve(ramp, plan, stateAtWeek(plan, 2), context({}, 'reps_load')).setTargets).toEqual([10, 10, 7]);
    // Week 6: 10 reps in every set, so one number says it all.
    expect(last.target).toBe(10);
    expect(last.setTargets).toBeUndefined();
  });
});

describe('sizing from the max', () => {
  const rotation = newCycle('rotation', 6);

  it('takes turns over the workouts of the week, then tests again', () => {
    const at = (week: number, ordinal: number) => resolve(exercise(), rotation, stateAtWeek(rotation, week, 0, ordinal), context({ x: max(20) }));
    expect([at(0, 0).target, at(0, 1).target, at(0, 2).target, at(3, 0).target, at(3, 1).target]).toEqual([17, 16, 17, 19, 16]);
    expect(at(5, 0)).toMatchObject({ test: true, sets: 1, target: 20 });
  });
  it('gives the manual’s linear cycle', () => {
    const plan = newCycle('linear', 3);
    expect(across(exercise(), plan, (r) => r.target, context({ x: max(20) })).slice(0, 5)).toEqual([15, 16, 17, 18, 19]);
  });
  it('starts with a max test when there is no max', () => {
    expect(resolve(exercise({ sets: 5, fromMax: { kind: 'percent', percent: 70 } }), null, null)).toMatchObject({ test: true, sets: 1, target: null });
  });
  it('does not test twice in the same week', () => {
    const state = { ...stateAtWeek(rotation, 5), weekStart: new Date('2026-02-01T00:00:00Z') };
    expect(resolve(exercise(), rotation, state, context({ x: max(20, null, '2026-02-02T00:00:00Z') }))).toMatchObject({ target: 17 });
    expect(resolve(exercise(), rotation, state, context({ x: max(20, null, '2026-02-02T00:00:00Z') })).test).toBeUndefined();
    expect(resolve(exercise(), rotation, state, context({ x: max(20) })).test).toBe(true);
  });
  it('retests at the start of a training week only what comes from the max', () => {
    const plan = cycle([{ kind: 'train', retest: true }]);
    expect(resolve(exercise({ fromMax: { kind: 'percent', percent: 90 } }), plan, stateAtWeek(plan, 0), context({ x: max(20) })).test).toBe(true);
    expect(resolve(exercise(), plan, stateAtWeek(plan, 0), context({ x: max(20) })).test).toBeUndefined();
  });
  it('uses the load of the max', () => {
    expect(resolve(exercise({ fromMax: { kind: 'short', by: 3 }, target: null }), null, null, context({ x: max(11, 12.5) }, 'reps_load'))).toMatchObject({ target: 8, loadKg: 12.5 });
  });
  it('shares a weekly number of sets over the workouts', () => {
    expect([0, 1, 2, 3, 4].map((ordinal) => shareWeeklySets(12, 5, ordinal))).toEqual([3, 3, 2, 2, 2]);
    const plan = cycle([{ kind: 'train', weeklySets: 15 }], { perWeek: 7 });
    expect(Array.from({ length: 7 }, (_, ordinal) => resolve(exercise(), plan, stateAtWeek(plan, 0, 0, ordinal)).sets)).toEqual([3, 2, 2, 2, 2, 2, 2]);
  });
  it('lists what needs a max', () => {
    const session = { id: 's', name: 'A', exercises: [exercise({ exerciseId: 'a' }), exercise({ exerciseId: 'b', totalTarget: 50 }), exercise({ exerciseId: 'c', block: 'warmup' }), exercise({ exerciseId: 'd', cluster: { ladder: 'max' } })] };
    expect(exercisesFromMax({ cycle: rotation, sessions: [session] }, () => 'reps')).toEqual(['a', 'd']);
    expect(exercisesFromMax({ cycle: null, sessions: [session] }, () => 'reps')).toEqual(['d']);
  });
});

describe('reading a stored progression', () => {
  it('keeps every preset as it is', () => {
    for (const { id } of CYCLE_PRESETS) expect(parseCycle(JSON.parse(JSON.stringify(newCycle(id, 4))))).toEqual(newCycle(id, 4));
  });
  it('drops damaged parts and refuses one without weeks', () => {
    expect(parseCycle({ weeks: [] })).toBeNull();
    expect(parseCycle('x')).toBeNull();
    expect(parseCycle({ weeks: [{ kind: 'train', short: [2, 'a', 99] }, { kind: 'nope' }], perWeek: 99, anchor: { at: 'never' }, steps: { reps: -3 } }))
      .toMatchObject({ weeks: [{ kind: 'train', short: [2, 10] }], perWeek: 14, anchor: null, steps: { reps: 0 } });
  });
});
