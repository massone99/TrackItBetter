import { migrateDatabase } from '../../../db/migrations';
import { seedCatalogIfEmpty } from '../../../db/seed/import';
import type { UserProgram, UserProgramExercise } from '../../../domain/userProgram';
import { listExercises } from '../../exercises/repository';
import { exchangeChoices, exchangeExercises, loadAhead, reorderedBy, saveProgramWorkout, undoExchange } from '../arrangeAhead';
import { kbogesMethod, type KBogesSettings } from '../methods/kboges';
import { createFromMethod, editedByHand, tuneProgram } from '../methods/save';
import { duplicateUserProgram, getUserProgram, saveUserProgram, updateUserProgram } from '../userPrograms';

jest.mock('../../../db/client', () => {
  const { createRealDatabase } = jest.requireActual('../../../test/realDatabase');
  const real = createRealDatabase();
  return { db: real.db, initializeDatabase: jest.fn(async () => undefined), mockReal: real };
});
jest.mock('expo-crypto', () => ({ randomUUID: jest.requireActual('node:crypto').randomUUID }));
const { mockReal: real } = jest.requireMock('../../../db/client');

const PIKE = 'pike-push-up';
let V = '';
beforeAll(async () => {
  await migrateDatabase(real.expo);
  await seedCatalogIfEmpty(real.db);
  await createFromMethod(kbogesMethod, kbogesMethod.parse(null), 'en');
  V = (await listExercises()).find((exercise) => exercise.name === 'V Push-up')!.id;
});
beforeEach(() => { real.sqlite.exec("DELETE FROM workout; DELETE FROM settings;"); });

const create = () => createFromMethod(kbogesMethod, kbogesMethod.parse(null), 'en');
const settingsOf = (program: UserProgram): KBogesSettings => kbogesMethod.parse(program.recipe!.settings);
const day = (program: UserProgram, name: string) => program.sessions.find((session) => session.name === name)!;
const ids = (program: UserProgram, name: string) => day(program, name).exercises.map((exercise) => exercise.exerciseId);
const numbers = (program: UserProgram, name: string) => day(program, name).exercises.map(({ sets, fromMax, superset, restSeconds }) => ({ sets, fromMax, superset, restSeconds }));
const traded = (list: string[]) => list.map((id) => (id === PIKE ? V : id === V ? PIKE : id));

describe('two exercises of a K Boges block trade places', () => {
  it('from the workout on, also on other days, with the sets of the place', async () => {
    const before = await create();
    // They are never trained on the same day.
    expect(ids(before, 'W2 · Day 1')).toContain(PIKE);
    expect(ids(before, 'W2 · Day 1')).not.toContain(V);
    const from = day(before, 'W2 · Day 1').id;
    const ahead = await loadAhead(before, from);
    expect(exchangeChoices(before, ahead, PIKE)).toContain(V);
    const { after, workouts } = await exchangeExercises(before.id, from, PIKE, V, ahead);
    const [first, ...rest] = before.sessions.map((session) => session.name).filter((name) => !name.startsWith('W1'));
    for (const name of [first, ...rest]) {
      expect(ids(after, name)).toEqual(traded(ids(before, name)));
      expect(numbers(after, name)).toEqual(numbers(before, name));
    }
    // The week before stays as it was.
    for (const name of ['W1 · Day 1', 'W1 · Day 2', 'W1 · Day 3']) expect(day(after, name).exercises).toEqual(day(before, name).exercises);
    expect(workouts).toBe(before.sessions.filter((session) => !session.name.startsWith('W1') && session.exercises.some(({ exerciseId }) => exerciseId === PIKE || exerciseId === V)).length);
    expect(editedByHand(after, kbogesMethod, await listExercises())).toBe(false);
  });

  it('stays after tuning, and can be undone', async () => {
    const before = await create();
    const from = day(before, 'W2 · Day 1').id;
    const { before: was, after } = await exchangeExercises(before.id, from, PIKE, V, await loadAhead(before, from));
    const tuned = (await tuneProgram(before.id, kbogesMethod, { ...settingsOf(after), maxSets: 5 }))!;
    expect(ids(tuned, 'W3 · Day 1')).toEqual(ids(after, 'W3 · Day 1'));
    await undoExchange(was);
    const back = (await getUserProgram(before.id))!;
    expect(back.sessions).toEqual(before.sessions);
    expect(back.recipe).toEqual(before.recipe);
  });

  it('brings the load and the note of each', async () => {
    const base = kbogesMethod.parse(null);
    const [a, b, c] = base.exercises.push;
    const before = await createFromMethod(kbogesMethod, { ...base, exercises: { ...base.exercises, push: [a, { ...b, note: 'Hips high' }, { ...c, loadKg: 5 }] } }, 'en');
    const from = day(before, 'W2 · Day 1').id;
    const { after } = await exchangeExercises(before.id, from, 'ring-dip', V, await loadAhead(before, from));
    expect(settingsOf(after).exercises.push.map(({ exercise, note, loadKg }) => [exercise, note, loadKg])).toEqual([[V, 'Hips high', null], ['ring-dip', '1 s pause at the bottom.', null], [PIKE, null, 5]]);
  });

  it('also in a workout changed by hand, keeping its changes', async () => {
    const before = await create();
    const own = day(before, 'W3 · Day 1');
    await saveProgramWorkout(before.id, { ...own, exercises: own.exercises.map((exercise) => ({ ...exercise, sets: 9 })) });
    const from = day(before, 'W2 · Day 1').id;
    const { after } = await exchangeExercises(before.id, from, PIKE, V, await loadAhead(before, from));
    expect(ids(after, 'W3 · Day 1')).toEqual(traded(ids(before, 'W3 · Day 1')));
    expect(day(after, 'W3 · Day 1').exercises.every((exercise) => exercise.sets === 9)).toBe(true);
  });
});

describe('a new order', () => {
  const legsFirst = (list: UserProgramExercise[]) => { const legs = list[4]; return [legs, ...list.filter((item) => item !== legs)]; };
  it('goes to the same day of the weeks after, and stays when the block is tuned', async () => {
    const before = await create();
    const own = day(before, 'W3 · Day 1');
    const exercises = legsFirst(own.exercises);
    const { sameDay } = await loadAhead(before, own.id);
    const reach = reorderedBy(before, sameDay, exercises);
    expect(before.sessions.filter((session) => reach.includes(session.id)).map((session) => session.name)).toEqual(['W4 · Day 1', 'W5 · Day 1', 'W6 · Day 1', 'W7 · Day 1']);
    const after = (await saveProgramWorkout(before.id, { ...own, exercises }, reach))!;
    expect(ids(after, 'W5 · Day 1')).toEqual(exercises.map((exercise) => exercise.exerciseId));
    for (const name of ['W2 · Day 1', 'W3 · Day 2', 'W5 · Day 2']) expect(ids(after, name)).toEqual(ids(before, name));
    expect(editedByHand((await getUserProgram(before.id))!, kbogesMethod, await listExercises())).toBe(false);

    const tuned = (await tuneProgram(before.id, kbogesMethod, { ...settingsOf(after), maxSets: 5 }))!;
    expect(ids(tuned, 'W5 · Day 1')).toEqual(ids(after, 'W5 · Day 1'));
    // An exercise that takes a place takes its turn too.
    const { after: exchanged } = await exchangeExercises(before.id, day(after, 'W3 · Day 1').id, PIKE, V, await loadAhead(tuned, own.id));
    expect(ids(exchanged, 'W5 · Day 1')).toEqual(traded(ids(tuned, 'W5 · Day 1')));
  });

  it('can stay in one workout, and going back forgets it', async () => {
    const before = await create();
    const own = day(before, 'W3 · Day 1');
    const after = (await saveProgramWorkout(before.id, { ...own, exercises: legsFirst(own.exercises) }))!;
    expect(ids(after, 'W4 · Day 1')).toEqual(ids(before, 'W4 · Day 1'));
    expect(Object.keys(after.recipe!.orders!)).toEqual(['W3 · Day 1']);
    expect((await saveProgramWorkout(before.id, own))!.recipe).toEqual(before.recipe);
  });
});

describe('programs made by hand', () => {
  const exercise = (id: string, exerciseId: string, target: number, extra: Partial<UserProgramExercise> = {}): UserProgramExercise => ({ id, exerciseId, sets: 3, target, restSeconds: null, ...extra });
  it('written by weeks: the numbers go along with the exercise, from the same week', async () => {
    const program = await saveUserProgram({
      name: 'Weeks', layout: 'weeks', groups: [{ id: 'g1', name: 'Week 1', kind: 'ordered' }, { id: 'g2', name: 'Week 2', kind: 'ordered' }],
      sessions: [
        { id: 'a1', name: 'A1', groupId: 'g1', exercises: [exercise('1', PIKE, 10), exercise('2', 'pull-up', 5)] }, { id: 'b1', name: 'B1', groupId: 'g1', exercises: [exercise('3', 'push-up', 20, { loadKg: null, note: 'slow' })] },
        { id: 'a2', name: 'A2', groupId: 'g2', exercises: [exercise('4', PIKE, 11), exercise('5', 'pull-up', 6)] }, { id: 'b2', name: 'B2', groupId: 'g2', exercises: [exercise('6', 'push-up', 22)] },
      ],
    });
    const { after, workouts } = await exchangeExercises(program.id, 'a1', PIKE, 'push-up', await loadAhead(program, 'a1'));
    expect(workouts).toBe(4);
    expect(after.sessions.map((session) => session.exercises.map((item) => [item.id, item.exerciseId, item.target]))).toEqual([
      [['1', 'push-up', 20], ['2', 'pull-up', 5]], [['3', PIKE, 10]], [['4', 'push-up', 22], ['5', 'pull-up', 6]], [['6', PIKE, 11]],
    ]);
    const { sameDay } = await loadAhead(after, 'a1');
    expect(sameDay).toEqual(['a2']);
    expect(reorderedBy(after, sameDay, [...after.sessions[0].exercises].reverse())).toEqual(['a2']);
  });

  it('repeated every week: all the workouts change', async () => {
    const program = await saveUserProgram({ name: 'Plain', sessions: [{ id: 'a', name: 'A', exercises: [exercise('1', PIKE, 10)] }, { id: 'b', name: 'B', exercises: [exercise('2', 'push-up', 20)] }] });
    const ahead = await loadAhead(program, 'b');
    expect(ahead).toEqual({ sameDay: [], all: ['a', 'b'] });
    const { after } = await exchangeExercises(program.id, 'b', PIKE, 'push-up', ahead);
    expect(after.sessions.map((session) => session.exercises[0].exerciseId)).toEqual(['push-up', PIKE]);
  });
});

describe('progression suggestions off', () => {
  it('is kept for a program and a workout when it is read, tuned, renamed and copied', async () => {
    const made = await create();
    await updateUserProgram(made.id, () => ({ suggestions: false }));
    await saveProgramWorkout(made.id, { ...day(made, 'W2 · Day 1'), suggestions: true });
    const tuned = (await tuneProgram(made.id, kbogesMethod, { ...settingsOf(made), maxSets: 5 }))!;
    await saveUserProgram({ id: made.id, name: 'Other name', sessions: tuned.sessions });
    const stored = (await getUserProgram(made.id))!;
    for (const program of [stored, (await duplicateUserProgram(made.id, 'Copy'))!]) {
      expect(program.suggestions).toBe(false);
      expect(program.sessions.filter((session) => typeof session.suggestions === 'boolean').map((session) => [session.name, session.suggestions])).toEqual([['W2 · Day 1', true]]);
    }
    expect(editedByHand(stored, kbogesMethod, await listExercises())).toBe(false);
    expect((await updateUserProgram(made.id, () => ({ suggestions: undefined })))!.suggestions).toBeUndefined();
    expect((await getUserProgram(made.id))!.suggestions).toBeUndefined();
  });

  it('goes to the same day of the next weeks when asked, without touching their exercises', async () => {
    const made = await create();
    const own = day(made, 'W3 · Day 1');
    const { sameDay } = await loadAhead(made, own.id);
    const after = (await saveProgramWorkout(made.id, { ...own, suggestions: false }, [], sameDay))!;
    expect(after.sessions.filter((session) => session.suggestions === false).map((session) => session.name)).toEqual(['W3 · Day 1', 'W4 · Day 1', 'W5 · Day 1', 'W6 · Day 1', 'W7 · Day 1']);
    expect(after.sessions.map((session) => session.exercises)).toEqual(made.sessions.map((session) => session.exercises));
  });
});
