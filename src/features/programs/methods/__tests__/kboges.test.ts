import { draftProgram } from '../save';
import catalog from '../../../../db/seed/exercises.json';
import { resolveSession } from '../../../../domain/programCycle';
import { GROUPS, kbogesMethod, planWeek, volumeAdvice, weekTotals, type KBogesSettings } from '../kboges';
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
    item.expected.forEach((days, week) => {
      const planned = planWeek(settings, week).map(({ places, hangs }) => [...places.map(({ letter, sets, reserve }) => [letter, sets, reserve]), hangs]);
      expect(planned).toEqual(days.map((rows) => [...rows.slice(0, 5).map((row) => row.slice(0, 3)), rows[5][0]]));
    });
    expect(GROUPS.map((group) => [0, 1, 2, 3, 4].map((week) => weekTotals(settings, week).groups[group]))).toEqual(item.totals);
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
    expect(repaired).toMatchObject({ days: 3, style: 'balanced', weeklySets: { push: [24, 0, 18, 18, 18] }, exercises: settings.exercises });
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
});
