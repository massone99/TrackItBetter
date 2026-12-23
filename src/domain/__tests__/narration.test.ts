import { buildNarrationPlan, buildTimedSideNarration, scopeNarrationToEntry, type NarrationExercise, type NarrationSet } from '../narration';

const set = (id: string, overrides: Partial<NarrationSet> = {}): NarrationSet => ({ id, durationSec: 30, reps: null, restSec: 20, done: false, ...overrides });
const exercise = (entryId: string, sets: NarrationSet[], overrides: Partial<NarrationExercise> = {}): NarrationExercise => ({ entryId, groupId: null, groupType: null, sets, ...overrides });
const kinds = (plan: ReturnType<typeof buildNarrationPlan>) => plan.map((s) => s.kind === 'work' ? `work${s.stepIndex}:${s.round}${s.side ? s.side[0] : ''}` : `${s.kind}${s.stepIndex}:${s.durationSec}`);

describe('buildNarrationPlan', () => {
  it('puts a preparation before every set and keeps the rest separate', () => {
    const plan = buildNarrationPlan([exercise('a', [set('1'), set('2')]), exercise('b', [set('3')])], 5);
    expect(kinds(plan)).toEqual(['prep0:5', 'work0:1', 'rest0:20', 'prep0:5', 'work0:2', 'rest1:20', 'prep1:5', 'work1:1']);
  });

  it('goes round by round in a superset, resting only after the round', () => {
    const group = { groupId: 'g', groupType: 'superset' };
    const plan = buildNarrationPlan([exercise('a', [set('1'), set('2')], group), exercise('b', [set('3'), set('4')], group)], 3);
    expect(kinds(plan)).toEqual([
      'prep0:3', 'work0:1', 'prep1:3', 'work1:1', 'rest0:20', 'prep0:3', 'work0:2', 'prep1:3', 'work1:2',
    ]);
  });

  it('rests between the exercises of a superset when asked', () => {
    const group = { groupId: 'g', groupType: 'superset:between:10' };
    const plan = buildNarrationPlan([exercise('a', [set('1')], group), exercise('b', [set('2')], group)], 0);
    expect(kinds(plan)).toEqual(['work0:1', 'rest1:10', 'work1:1']);
  });

  it('gives the first round of a superset its own rest', () => {
    const group = { groupId: 'g', groupType: 'superset:between:10:first:40' };
    const plan = buildNarrationPlan([exercise('a', [set('1', { first: true, restSec: 0 }), set('2', { restSec: 0 })], group), exercise('b', [set('3', { restSec: 0 }), set('4', { restSec: 0 })], group)], 0);
    expect(kinds(plan)).toEqual(['work0:1', 'rest1:40', 'work1:1', 'work0:2', 'rest1:10', 'work1:2']);
  });

  it('does both sides of a unilateral pair with a switch at least as long as the preparation', () => {
    const left = set('1', { pairId: 'p', side: 'left' });
    const right = set('2', { pairId: 'p', side: 'right' });
    expect(kinds(buildNarrationPlan([exercise('a', [right, left])], 8))).toEqual(['prep0:8', 'work0:1l', 'switch0:8', 'work0:1r']);
    const side = buildNarrationPlan([exercise('a', [left, right], { unilateralRestMode: 'side' })], 2);
    expect(kinds(side)).toEqual(['prep0:2', 'work0:1l', 'rest0:20', 'switch0:5', 'work0:1r']);
  });

  it('skips completed sets and uses reps when a set has no duration', () => {
    const plan = buildNarrationPlan([exercise('a', [set('1', { done: true }), set('2', { durationSec: null, reps: 8 })])], 0);
    expect(plan).toEqual([{ kind: 'work', stepIndex: 0, round: 2, side: null, mode: 'reps', durationSec: null, reps: 8, setIds: ['2'] }]);
  });

  it('uses a separate prepare countdown before the first set when configured', () => {
    const workout = [exercise('a', [set('1'), set('2')])];
    expect(kinds(buildNarrationPlan(workout, 5, 15))).toEqual(['prep0:15', 'work0:1', 'rest0:20', 'prep0:5', 'work0:2']);
    expect(kinds(buildNarrationPlan(workout, 5, 0))).toEqual(['work0:1', 'rest0:20', 'prep0:5', 'work0:2']);
    expect(kinds(buildNarrationPlan(workout, 0, 10))).toEqual(['prep0:10', 'work0:1', 'rest0:20', 'work0:2']);
  });

  it('applies firstPrepSec before the next uncompleted set when an earlier set is already done', () => {
    const workout = [exercise('a', [set('1', { done: true }), set('2'), set('3')])];
    expect(kinds(buildNarrationPlan(workout, 0, 3))).toEqual(['prep0:3', 'work0:2', 'rest0:20', 'work0:3']);
    expect(kinds(buildNarrationPlan(workout, 5, 3))).toEqual(['prep0:3', 'work0:2', 'rest0:20', 'prep0:5', 'work0:3']);
  });

  it('keeps the regular prep duration for side switches when first-set prep is longer', () => {
    const left = set('1', { pairId: 'p', side: 'left' });
    const right = set('2', { pairId: 'p', side: 'right' });
    expect(kinds(buildNarrationPlan([exercise('a', [left, right])], 4, 12))).toEqual(['prep0:12', 'work0:1l', 'switch0:5', 'work0:1r']);
  });
});

describe('buildNarrationPlan with a half-done pair', () => {
  it('narrates only the side still open', () => {
    const left = set('1', { pairId: 'p', side: 'left', done: true });
    const right = set('2', { pairId: 'p', side: 'right' });
    expect(kinds(buildNarrationPlan([exercise('a', [left, right])], 0))).toEqual(['work0:1r']);
  });
});

describe('a timed block of reps', () => {
  it('resumes the next side with the remaining rest and retains interval numbers', () => {
    const first = { ...set('1', { side: 'left', done: true, restSec: 15 }), completedAt: new Date(1000) };
    const second = set('2', { side: 'right', reps: 3, restSec: 0, chained: true });
    const third = set('3', { side: 'left', reps: 3, chained: true });
    expect(kinds(buildTimedSideNarration([first, second, third], 0, 5, 6000))).toEqual(['rest0:10', 'work0:2r', 'work0:3l']);
  });

  it('prepares once, then chains the intervals with silent rests and short announcements', () => {
    const reps = (id: string, chained: boolean, restSec = 10) => set(id, { durationSec: null, reps: 1, restSec, chained });
    const plan = buildNarrationPlan([exercise('a', [reps('1', false), reps('2', true), reps('3', true, 240), set('4', { durationSec: null, reps: 8 })])], 5);
    expect(kinds(plan)).toEqual(['prep0:5', 'work0:1', 'rest0:10', 'work0:2', 'rest0:10', 'work0:3', 'rest0:240', 'prep0:5', 'work0:4']);
    expect(plan.map((segment) => segment.brief ?? false)).toEqual([false, false, true, true, true, true, false, false, false]);
  });
});

describe('scopeNarrationToEntry', () => {
  it('narrates only the chosen exercise while keeping its drill stepIndex', () => {
    const workout = [
      exercise('a', [set('1'), set('2')]),
      exercise('b', [set('3', { done: true }), set('4', { durationSec: null, reps: 8, restSec: 45 }), set('5', { durationSec: null, reps: 8, restSec: 45 })]),
      exercise('c', [set('6')]),
    ];
    const plan = buildNarrationPlan(scopeNarrationToEntry(workout, 'b'), 5);
    expect(kinds(plan)).toEqual(['prep1:5', 'work1:2', 'rest1:45', 'prep1:5', 'work1:3']);
  });

  it('detaches a superset exercise so it runs alone with its own rest', () => {
    const group = { groupId: 'g', groupType: 'superset:between:10' };
    const workout = [
      exercise('a', [set('1', { restSec: 60 }), set('2', { restSec: 60 })], group),
      exercise('b', [set('3', { restSec: 60 }), set('4', { restSec: 60 })], group),
    ];
    const plan = buildNarrationPlan(scopeNarrationToEntry(workout, 'a'), 0);
    expect(kinds(plan)).toEqual(['work0:1', 'rest0:60', 'work0:2']);
  });

  it('returns an empty plan when the entry id is not in the workout', () => {
    const plan = buildNarrationPlan(scopeNarrationToEntry([exercise('a', [set('1')])], 'missing'), 5);
    expect(plan).toEqual([]);
  });
});
