import { draftProgram } from '../save';
import catalog from '../../../../db/seed/exercises.json';
import { resolveSession } from '../../../../domain/programCycle';
import { GROUPS, kbogesMethod, levelOf, maxWeeklySets, planWeeks, volumeAdvice, weekTotals, type KBogesSettings, weekAdvice, writtenNumbers } from '../kboges';
import sheetCases from './sheetCases.json';

jest.mock('../../../../db/client', () => ({ db: {}, initializeDatabase: jest.fn(async () => undefined) }));
jest.mock('expo-crypto', () => ({ randomUUID: jest.requireActual('node:crypto').randomUUID }));

const library = (Array.isArray(catalog) ? catalog : (catalog as { exercises: unknown[] }).exercises) as { id: string; name: string; metric: string }[];
const metrics = new Map(library.map((exercise) => [exercise.id, exercise.metric]));

type Case = (typeof sheetCases)[number];
const settingsOf = (item: Case): KBogesSettings => {
  const base = kbogesMethod.parse(null);
  return kbogesMethod.parse({
    ...base, days: item.days, weeklySets: item.weeklySets, style: item.style, custom: item.custom, rotation: item.rotation,
    exercises: Object.fromEntries(GROUPS.map((group) => [group, base.exercises[group].map((slot, index) => ({ ...slot, reserve: item.tweaks[group][index][0], sets: item.tweaks[group][index][1] }))])),
  });
};

// The author's spreadsheet the method was modelled on, recalculated with ten sets of settings: same sets, reserve and reps.
describe.each(sheetCases.map((item, index) => [index, item] as const))('spreadsheet case %i', (_, item) => {
  const settings = settingsOf(item);

  it('plans the same sets, exercises and reserve in every training week', () => {
    const plan = planWeeks(settings);
    item.expected.forEach((days, week) => {
      const planned = plan[week].map(({ places, hangs }) => [...places.map(({ letter, sets, reserve }) => [letter, sets, reserve]), hangs]);
      expect(planned).toEqual(days.map((rows) => [...rows.slice(0, 5).map((row) => row.slice(0, 3)), rows[5][0]]));
    });
    expect(GROUPS.map((group) => plan.map((week) => weekTotals(week).groups[group]))).toEqual(item.totals);
    expect(`about ${kbogesMethod.size(settings).minutes} min`).toBe(item.minutes);
  });

  it('gives the same reps once the maxes are known', () => {
    const program = draftProgram(kbogesMethod, settings, 'en', library)!;
    const maxes = new Map([
      ...GROUPS.flatMap((group) => settings.exercises[group].map((slot, index) => [slot.exercise, item.maxes[group][index]] as const)),
      [settings.grip, item.maxes.grip] as const,
    ].map(([id, value]) => [id, { value, loadKg: null, at: '2026-12-22T10:00:00.000Z' }]));
    const metricOf = (id: string) => metrics.get(id) ?? 'reps';
    item.expected.forEach((days, week) => days.forEach((rows, day) => {
      const session = program.sessions.find((candidate) => candidate.name === `W${week + 2} · Day ${day + 1}`);
      const done = session ? resolveSession(program, session, { maxes, metricOf }, null).exercises.map((exercise) => [exercise.sets, exercise.target]) : [];
      const reps = rows.slice(0, 5).filter((row) => row[1]! > 0).map((row) => [row[1], row[3]]);
      expect(done.slice(0, reps.length)).toEqual(reps);
      // The app rounds a share of a hold up, the sheet to the nearest second.
      const [hangs, seconds] = rows[5];
      if (hangs) { expect(done[reps.length][0]).toBe(hangs); expect(Math.abs(done[reps.length][1]! - seconds!)).toBeLessThanOrEqual(1); }
    }));
  });
});

it.each(sheetCases.map((item, index) => [index, item] as const))('spreadsheet case %i: the easy week', (_, item) => {
  const settings = settingsOf(item);
  const program = draftProgram(kbogesMethod, settings, 'en', library)!;
  const maxes = new Map(GROUPS.flatMap((group) => settings.exercises[group].map((slot, index) => [slot.exercise, { value: item.maxes[group][index], loadKg: null, at: '2026-12-22T10:00:00.000Z' }] as const)));
  const done = program.sessions.filter((session) => /^W7 · Day [12]$/.test(session.name)).flatMap((session) => resolveSession(program, session, { maxes, metricOf: () => 'reps' }, null).exercises);
  expect(done.map((exercise) => `${exercise.sets} x ${exercise.target}`)).toEqual(item.easy.filter(Boolean));
});

describe('K Boges block', () => {
  const settings = kbogesMethod.parse(null);
  const draft = (change: Partial<KBogesSettings> = {}) => draftProgram(kbogesMethod, { ...settings, ...change }, 'en', library);

  it('keeps every setting through storage and repairs damaged ones', () => {
    expect(kbogesMethod.parse(JSON.parse(JSON.stringify(settings)))).toEqual(settings);
    const repaired = kbogesMethod.parse({ days: 9, style: 'x', weeklySets: { push: [99, -4, 'a'] }, exercises: { push: 'no' }, rotation: { legs: [7] }, custom: null });
    expect(repaired).toMatchObject({ days: 6, style: 'balanced', weeklySets: { push: [48, 0, ...Array(10).fill(18)] }, exercises: settings.exercises });
    expect(repaired.rotation.legs[0]).toBe(2);
  });

  it('opens with a max test, closes with an easy week and new maxes', () => {
    const program = draft()!;
    expect(program.groups).toHaveLength(7);
    expect(program.sessions).toHaveLength(21);
    const [first] = program.sessions;
    expect(first.exercises[0]).toMatchObject({ exerciseId: 'ring-dip', sets: 3, superset: 'a', note: '1 s pause at the bottom.' });
    expect(first.exercises[0].perSet).toEqual([{ value: null, test: true }, { value: 4 }, { value: 4 }]);
    const [easy, , retest] = program.sessions.slice(-3);
    expect(easy.exercises.map((exercise) => [exercise.exerciseId, exercise.sets, exercise.fromMax])).toEqual([
      ['ring-dip', 3, { kind: 'short', by: 5 }], ['tuck-front-pull-up', 3, { kind: 'short', by: 5 }], ['bulgarian-split-squat', 2, { kind: 'short', by: 5 }],
    ]);
    expect(retest.exercises).toHaveLength(10);
    expect(retest.exercises.every((exercise) => exercise.fromMax?.kind === 'max' && exercise.sets === 1)).toBe(true);
  });

  it('spreads four workouts a week, and the new maxes over two of them', () => {
    const program = draft({ days: 4 })!;
    expect(program.sessions).toHaveLength(3 + 5 * 4 + 4);
    expect(program.sessions.slice(-2).map((session) => session.exercises.length)).toEqual([5, 5]);
  });

  it('leaves a group without sets out of every week, and has nothing to give without any', () => {
    const none = [0, 0, 0, 0, 0];
    const ids = new Set(draft({ weeklySets: { ...settings.weeklySets, legs: none, grip: none } })!.sessions.flatMap((session) => session.exercises.map((exercise) => exercise.exerciseId)));
    expect([...ids].sort()).toEqual(['chin-up', 'pike-push-up', 'pull-up', 'ring-dip', 'tuck-front-pull-up', 'v-push-up']);
    expect(draft({ weeklySets: { push: none, pull: none, legs: none, grip: none } })).toBeNull();
  });

  it('writes a load as weight where the exercise takes one, as a note elsewhere', () => {
    const push = settings.exercises.push;
    const program = draft({ exercises: { ...settings.exercises, push: [{ ...push[0], loadKg: 5 }, { ...push[1], exercise: 'weighted-dip', loadKg: 10 }, push[2]] } })!;
    const find = (id: string) => program.sessions.flatMap((session) => session.exercises).find((exercise) => exercise.exerciseId === id)!;
    expect(find('ring-dip').note).toBe('+5 kg · 1 s pause at the bottom.');
    expect(find('weighted-dip')).toMatchObject({ loadKg: 10, note: null });
  });

  it('judges the weekly sets by the range the method aims for', () => {
    expect(volumeAdvice(settings, 'push')).toBe('inside');
    expect(volumeAdvice(settings, 'legs')).toBe('low');
    expect(volumeAdvice({ ...settings, weeklySets: { ...settings.weeklySets, pull: [18, 18, 21, 18, 18] } }, 'pull')).toBe('high');
  });

  const reservesOf = (change: Partial<KBogesSettings>, group: 'push' | 'pull' | 'legs', letter: number) => planWeeks({ ...settings, ...change })
    .map((week) => week.flatMap(({ places }) => places.filter((place) => place.place.startsWith(group) && place.letter === letter).map((place) => place.reserve)));
  const push = settings.exercises.push;

  it('lets a group win over the block, and an exercise over its group', () => {
    const groupEffort = { ...settings.groupEffort, push: { style: 'linear', custom: settings.custom } as const };
    expect(reservesOf({ groupEffort }, 'push', 0)).toEqual([[5, 5, 5], [4, 4, 4], [3, 3, 3], [2, 2, 2], [1, 1, 1]]);
    expect(reservesOf({ groupEffort }, 'legs', 0)).toEqual([[3], [3], [2], [2], [1]]);
    const own = { ...settings.exercises, push: [{ ...push[0], effort: { style: 'hard', custom: settings.custom } as const }, push[1], push[2]] as typeof push };
    expect(reservesOf({ groupEffort, exercises: own }, 'push', 0)[0]).toEqual([2, 3, 2]);
    expect(reservesOf({ groupEffort, exercises: own }, 'push', 1)[0]).toEqual([5]);
  });

  it('takes turns with the values of a rotation each time the exercise comes up, across the weeks', () => {
    expect(reservesOf({ style: 'waves' }, 'push', 0)).toEqual([[3, 4, 3], [4, 2, 4], [2, 3, 2], [4, 1, 4], [1, 3, 1]]);
    // Once a week: the turn goes on from the week before.
    expect(reservesOf({ style: 'waves' }, 'push', 1)).toEqual([[3], [4], [2], [4], [1]]);
  });

  it('stretches a ready rotation over a shorter or longer block', () => {
    expect(reservesOf({ style: 'linear', weeks: 8 }, 'legs', 0).flat()).toEqual([5, 4, 4, 3, 3, 2, 2, 1]);
    expect(reservesOf({ style: 'linear', weeks: 12 }, 'legs', 0).flat()).toEqual([5, 5, 4, 4, 4, 3, 3, 2, 2, 2, 1, 1]);
    const program = draft({ weeks: 8, days: 6 })!;
    expect(program.groups).toHaveLength(10);
    expect(program.sessions).toHaveLength(3 + 8 * 6 + 4);
    expect(draft({ weeks: 2 })!.sessions).toHaveLength(3 + 2 * 3 + 3);
  });

  it('keeps a short cycle further from the max, as the method does for beginners', () => {
    expect(reservesOf({ style: 'linear', weeks: 3 }, 'legs', 0).flat()).toEqual([4, 3, 2]);
    expect(reservesOf({ style: 'linear', weeks: 2 }, 'legs', 0).flat()).toEqual([4, 2]);
    expect(reservesOf({ style: 'linear', weeks: 4 }, 'legs', 0).flat()).toEqual([5, 4, 2, 1]);
    expect(reservesOf({ style: 'balanced', weeks: 3 }, 'legs', 0).flat()).toEqual([3, 3, 2]);
    expect(reservesOf({ style: 'waves', weeks: 2 }, 'push', 0)).toEqual([[3, 4, 5], [2, 3, 4]]);
    expect([2, 3, 4, 6, 7, 12].map(levelOf)).toEqual(['beginner', 'beginner', 'intermediate', 'intermediate', 'advanced', 'advanced']);
  });

  it('adds sets and rest to one exercise only, up to the most allowed', () => {
    const exercises = { ...settings.exercises, push: [{ ...push[0], sets: 3, rest: 240 }, push[1], push[2]] as typeof push };
    const first = (change: Partial<KBogesSettings>) => draft({ exercises, ...change })!.sessions.find((session) => session.name === 'W2 · Day 1')!.exercises;
    expect(first({ maxSets: 6 }).slice(0, 3).map((exercise) => [exercise.exerciseId, exercise.sets, exercise.restSeconds])).toEqual([['ring-dip', 6, 240], ['tuck-front-pull-up', 3, 90], ['pike-push-up', 3, 90]]);
    expect(first({})[0].sets).toBe(4);
    expect(planWeeks({ ...settings, exercises })[0][0].places.map((place) => place.capped)).toEqual([true, false, false, false, false]);
  });

  it('shares the weekly sets among the places in use', () => {
    const rotation = { ...settings.rotation, push2: [null, null, null, null, null, null], legs: [0, null, 1, 0, 1, 2] as (0 | 1 | 2 | null)[] };
    const week = planWeeks({ ...settings, rotation, weeklySets: { ...settings.weeklySets, push: settings.weeklySets.push.map(() => 9), legs: settings.weeklySets.legs.map(() => 7) } })[0];
    expect(week.map(({ places }) => places.filter(({ place }) => place !== 'pull1' && place !== 'pull2').map(({ place, sets }) => [place, sets]))).toEqual([[['push1', 3], ['legs', 4]], [['push1', 3]], [['push1', 3], ['legs', 3]]]);
    expect(maxWeeklySets({ ...settings, rotation }, 'push')).toBe(12);
    // A group with no place left is not tested either.
    const none = { ...settings.rotation, legs: [null, null, null, null, null, null] };
    expect(draft({ rotation: none })!.sessions.flatMap((session) => session.exercises).some((exercise) => exercise.exerciseId === 'heels-raised-squat')).toBe(false);
  });

  it('does push and pull one after the other when they do not alternate', () => {
    const program = draft({ pairs: false })!;
    expect(program.sessions.flatMap((session) => session.exercises).some((exercise) => exercise.superset)).toBe(false);
    expect(program.sessions[3].notes).toBe('If you miss a target, keep the plan and write what you did.');
    expect(draft()!.sessions[3].notes).toBe('Push and pull take turns, 90 s apart. If you miss a target, keep the plan and write what you did.');
  });

  it('opens the settings saved by 0.92.0: one number a week, five weeks', () => {
    const old = { days: 4, weeklySets: { push: [10, 11, 12, 13, 14] }, style: 'custom', custom: { first: [3, 3, 2, 2, 1], second: [4, 4, 4, 3, 2] }, gripPercent: [60, 65, 70, 75, 80], rotation: { push1: [2, 1, 0, 0] }, exercises: { push: [{ exercise: 'ring-dip', reserve: 1, sets: 1, loadKg: null, note: null }] } };
    const opened = kbogesMethod.parse(old);
    expect(opened).toMatchObject({ days: 4, weeks: 5, maxSets: 4, pairs: true, groupEffort: { push: null }, custom: { second: [[4], [4], [4], ...[3, 2, 2, 2, 2, 2, 2, 2, 2].map((value) => [value])] } });
    expect(opened.weeklySets.push).toEqual([10, 11, 12, 13, ...Array(8).fill(14)]);
    expect(opened.rotation.push1.slice(0, 4)).toEqual([2, 1, 0, 0]);
    expect(opened.exercises.push[0]).toMatchObject({ reserve: 1, sets: 1, effort: null, rest: null });
  });

  it('repairs a damaged rotation', () => {
    expect(kbogesMethod.parse({ style: 'custom', custom: { first: [[4, 2, 2], [], 'x', [99]], second: null } }).custom).toEqual({
      first: [[2, 4], [3], [2], ...Array(9).fill([6])], second: settings.custom.second,
    });
  });

  it('starts training at once without the test week, the weeks counted from one', () => {
    const program = draft({ testWeek: false })!;
    expect(program.sessions).toHaveLength(5 * 3 + 3);
    expect(program.groups!.map((group) => group.name)).toEqual(['Week 1', 'Week 2', 'Week 3', 'Week 4', 'Week 5', 'Week 6 · easy']);
    const numbers = (list: typeof program.sessions) => list.map((session) => session.exercises.map(({ exerciseId, sets, fromMax }) => [exerciseId, sets, fromMax]));
    expect(numbers(program.sessions)).toEqual(numbers(draft()!.sessions.slice(3)));
    expect(program.sessions[0].name).toBe('W1 · Day 1');
    expect(kbogesMethod.size({ ...settings, testWeek: false }).weeks).toBe(6);
    expect(program.sessions.at(-1)!.notes).not.toContain('week 1');
  });

  it('remembers the numbers of a rotation of one\'s own while another is in use', () => {
    const mine = { first: Array(12).fill([3, 4, 5]), second: Array(12).fill([3, 4, 5]) };
    expect(writtenNumbers(null)).toBeNull();
    // A copy of the block's numbers is not a choice made here, whatever the block does later.
    expect(writtenNumbers({ style: 'linear', custom: mine })).toBeNull();
    expect(writtenNumbers({ style: 'linear', custom: mine, written: true })).toBe(mine);
    expect(writtenNumbers({ style: 'custom', custom: mine })).toBe(mine);
    expect([writtenNumbers(settings, true), writtenNumbers({ style: 'hard', custom: mine }, true)]).toEqual([null, mine]);
    const legs = { style: 'linear', custom: mine, written: true } as const;
    expect(kbogesMethod.parse(JSON.parse(JSON.stringify({ ...settings, groupEffort: { ...settings.groupEffort, legs } }))).groupEffort.legs).toEqual(legs);
    expect([0, 9, 10, 20, 21].map(weekAdvice)).toEqual(['none', 'low', 'inside', 'inside', 'high']);
  });
});
