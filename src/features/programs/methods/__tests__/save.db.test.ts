import { migrateDatabase } from '../../../../db/migrations';
import { seedCatalogIfEmpty } from '../../../../db/seed/import';
import { newCycle } from '../../../../domain/programCycle';
import { nextSessionInRotation } from '../../../../domain/userProgram';
import { listExercises } from '../../../exercises/repository';
import { completeSet, finishWorkout, getActiveWorkout, listRecentWorkoutNames, updateSet } from '../../../session/repository';
import { listMaxes, recordMaxTests, saveMaxes, sizeFromTest } from '../../maxes';
import { startUserProgramSession } from '../../startUserSession';
import { duplicateUserProgram, getUserProgram, saveUserProgram, updateUserProgram } from '../../userPrograms';
import { kbogesMethod, type KBogesSettings } from '../kboges';
import { readDraft, writeDraft } from '../drafts';
import { createFromMethod, editedByHand, openSettings, tuneProgram } from '../save';

jest.mock('../../../../db/client', () => {
  const { createRealDatabase } = jest.requireActual('../../../../test/realDatabase');
  const real = createRealDatabase();
  return { db: real.db, initializeDatabase: jest.fn(async () => undefined), mockReal: real };
});
jest.mock('expo-crypto', () => ({ randomUUID: jest.requireActual('node:crypto').randomUUID }));
const { mockReal: real } = jest.requireMock('../../../../db/client');

beforeAll(async () => {
  await migrateDatabase(real.expo);
  await seedCatalogIfEmpty(real.db);
});
afterEach(() => {
  real.sqlite.prepare('DELETE FROM workout').run();
  real.sqlite.prepare("DELETE FROM settings WHERE key LIKE '%max%' OR key LIKE 'user_weekly%'").run();
});

const settingsOf = (program: { recipe?: { settings: unknown } | null }) => kbogesMethod.parse(program.recipe!.settings);

describe('programs made from a method', () => {
  it('adds the missing movements once, and never takes a name already used', async () => {
    const before = (await listExercises()).length;
    const first = await createFromMethod(kbogesMethod, kbogesMethod.parse(null), 'en');
    expect((await listExercises()).length).toBe(before + 4);
    const second = await createFromMethod(kbogesMethod, kbogesMethod.parse(null), 'en');
    expect((await listExercises()).length).toBe(before + 4);
    expect([first.name, second.name]).toEqual(['K Boges block', 'K Boges block (2)']);
    const known = new Set((await listExercises()).map((exercise) => exercise.id));
    const stored = (await getUserProgram(first.id))!;
    expect(stored.sessions.flatMap((session) => session.exercises).every((exercise) => known.has(exercise.exerciseId))).toBe(true);
    expect(settingsOf(stored).exercises.push.every((slot) => known.has(slot.exercise))).toBe(true);
    expect((await duplicateUserProgram(first.id, 'Copy'))!.recipe).toEqual(stored.recipe);
  });

  it('works the sets out as soon as the max is done, in turns with the other exercise', async () => {
    const program = await createFromMethod(kbogesMethod, kbogesMethod.parse(null), 'en');
    const workoutId = await startUserProgramSession(program, program.sessions[0]);
    let workout = (await getActiveWorkout(workoutId))!;
    const [dip, pull, pike, , squat] = workout.exercises;
    expect(dip.sets.map((set) => set.reps)).toEqual([null, null, null]);
    expect(dip.groupId).not.toBeNull();
    expect(pull.groupId).toBe(dip.groupId);
    expect(pike.groupId).not.toBe(dip.groupId);
    expect(squat.groupId).toBeNull();
    // The second pair goes by feel: no test, two sets.
    expect(pike.sets).toHaveLength(2);

    await updateSet(dip.sets[0].id, 'reps', 12);
    await completeSet(dip.sets[0].id);
    expect(await sizeFromTest(workoutId, dip.sets[0].id)).toBe(true);
    workout = (await getActiveWorkout(workoutId))!;
    expect(workout.exercises[0].sets.map((set) => set.reps)).toEqual([12, 8, 8]);
    expect(workout.exercises[1].sets.map((set) => set.reps)).toEqual([null, null, null]);
    // Later sets change nothing.
    await updateSet(dip.sets[1].id, 'reps', 7);
    await completeSet(dip.sets[1].id);
    expect(await sizeFromTest(workoutId, dip.sets[1].id)).toBe(false);

    // One leg at a time: both sides first, then the weaker one decides.
    const [left, right] = squat.sets;
    await updateSet(left.id, 'reps', 15); await completeSet(left.id);
    expect(await sizeFromTest(workoutId, left.id)).toBe(false);
    await updateSet(right.id, 'reps', 13); await completeSet(right.id);
    expect(await sizeFromTest(workoutId, right.id)).toBe(true);
    workout = (await getActiveWorkout(workoutId))!;
    expect(workout.exercises[4].sets.slice(2).map((set) => set.reps)).toEqual([9, 9, 9, 9]);

    await finishWorkout(workoutId);
    await recordMaxTests(workoutId);
    expect((await listMaxes()).get(dip.exerciseId)?.value).toBe(12);

    // A max found days ago is not tested again: the same workout goes straight to its sets.
    const again = (await getActiveWorkout(await startUserProgramSession(program, program.sessions[0])))!;
    expect(again.exercises[0].sets.map((set) => set.reps)).toEqual([8, 8]);
  });

  it('keeps each plan apart when an exercise comes up twice, and the long rest after the first round of a pair', async () => {
    const settings = kbogesMethod.parse(null);
    const own = (sets: number, short: number) => ({ start: null, end: { ...settings.afterTest.end, sets, short: Array(6).fill(short) } });
    const [first, , third] = settings.exercises.push;
    const program = await createFromMethod(kbogesMethod, {
      ...settings, afterTest: { ...settings.afterTest, start: { ...settings.afterTest.start, rest: 90 } },
      exercises: { ...settings.exercises, push: [{ ...first, exercise: 'push-up', afterTest: own(1, 2) }, { ...first, exercise: 'push-up', afterTest: own(3, 5) }, third] },
    }, 'en');
    const paired = (await getActiveWorkout(await startUserProgramSession(program, program.sessions[0])))!;
    expect(paired.exercises[0].groupType).toBe('superset:between:90:first:180');
    real.sqlite.prepare('DELETE FROM workout').run();
    const workoutId = await startUserProgramSession(program, program.sessions[program.sessions.length - 1]);
    const twice = async () => (await getActiveWorkout(workoutId))!.exercises.filter((exercise) => exercise.exerciseId === 'push-up');
    for (const [index, reps] of [[0, 12], [1, 11]]) {
      const [test] = (await twice())[index].sets;
      await updateSet(test.id, 'reps', reps); await completeSet(test.id);
      expect(await sizeFromTest(workoutId, test.id)).toBe(true);
    }
    expect((await twice()).map((exercise) => exercise.sets.map((set) => set.reps))).toEqual([[12, 10], [11, 6, 6, 6]]);
  });

  it('sizes different sets, with a shorter rest, from the test that closes the block', async () => {
    const settings = kbogesMethod.parse(null);
    const end = { sets: 3, kind: 'percent' as const, short: [4, 4, 4, 4, 4, 4], each: true, percent: [80, 70, 60, 60, 60, 60], rest: 90 };
    const program = await createFromMethod(kbogesMethod, { ...settings, afterTest: { ...settings.afterTest, end } }, 'en');
    const pull = settingsOf(program).exercises.pull[0].exercise;
    // Measured yesterday: the last test is done all the same.
    await saveMaxes(new Map([[pull, { value: 9 }]]), new Date(Date.now() - 86_400_000));
    const last = program.sessions[program.sessions.length - 1];
    const workoutId = await startUserProgramSession(program, last);
    const entry = async () => (await getActiveWorkout(workoutId))!.exercises.find((exercise) => exercise.exerciseId === pull)!;
    const before = await entry();
    expect(before.sets).toHaveLength(4);
    expect(before.sets.map((set) => set.restSec)).toEqual([180, 90, 90, 90]);
    await updateSet(before.sets[0].id, 'reps', 10);
    await updateSet(before.sets[0].id, 'addedLoadKg', 5);
    await completeSet(before.sets[0].id);
    expect(await sizeFromTest(workoutId, before.sets[0].id)).toBe(true);
    expect((await entry()).sets.map((set) => [set.reps, set.addedLoadKg])).toEqual([[10, 5], [8, 5], [7, 5], [6, 5]]);
    await finishWorkout(workoutId);
    await recordMaxTests(workoutId);
    expect((await listMaxes()).get(pull)?.value).toBe(10);
  });

  it('is tuned again without losing the place, the name or what was added by hand', async () => {
    const made = await createFromMethod(kbogesMethod, kbogesMethod.parse(null), 'it');
    await updateUserProgram(made.id, (program) => ({ name: 'Il mio blocco', sessions: [...program.sessions, { id: 'mine', name: 'Extra', exercises: [{ ...program.sessions[0].exercises[0], id: 'x' }], groupId: null }] }));
    let program = (await getUserProgram(made.id))!;
    for (const session of program.sessions.slice(0, 4)) {
      const workoutId = await startUserProgramSession(program, session);
      const [set] = (await getActiveWorkout(workoutId))!.exercises[0].sets;
      await updateSet(set.id, 'reps', 10); await completeSet(set.id); await finishWorkout(workoutId);
    }
    const settings = settingsOf(program);
    const next: KBogesSettings = { ...settings, days: 4, style: 'linear', weeklySets: { ...settings.weeklySets, push: [16, 16, 16, 16, 16] } };
    program = (await tuneProgram(made.id, kbogesMethod, next))!;
    expect(program.name).toBe('Il mio blocco');
    expect(program.sessions).toHaveLength(27 + 1);
    expect(program.sessions.find((session) => session.name === 'S2 · Giorno 1')!.id).toBe(made.sessions[3].id);
    expect(program.groups!.map((group) => group.id)).toEqual(made.groups!.map((group) => group.id));
    expect(settingsOf(program)).toMatchObject({ days: 4, style: 'linear' });
    expect(nextSessionInRotation(program, await listRecentWorkoutNames())!.name).toBe('S2 · Giorno 2');
    // Back to three: the fourth workouts go, the person's own stays.
    program = (await tuneProgram(made.id, kbogesMethod, settings))!;
    expect(program.sessions.map((session) => session.name)).toEqual([...made.sessions.map((session) => session.name), 'Extra']);
  });

  it('keeps its settings, weeks and groups when a page saves only some fields', async () => {
    const made = await createFromMethod(kbogesMethod, kbogesMethod.parse(null), 'en');
    const cycle = newCycle('linear', 3);
    await updateUserProgram(made.id, () => ({ cycle }));
    await saveUserProgram({ id: made.id, name: 'Renamed', sessions: made.sessions });
    const stored = (await getUserProgram(made.id))!;
    expect(stored).toMatchObject({ name: 'Renamed', layout: 'weeks', author: made.author, recipe: { method: 'kboges-block' } });
    expect(stored.groups).toEqual(made.groups);
    expect(stored.cycle?.weeks).toEqual(cycle.weeks);
    await saveUserProgram({ ...stored, cycle: undefined });
    expect((await getUserProgram(made.id))!.cycle).toBeUndefined();
  });

  it('notices workouts changed by hand, and an exercise that is gone', async () => {
    const made = await createFromMethod(kbogesMethod, kbogesMethod.parse(null), 'en');
    const library = await listExercises();
    const program = (await getUserProgram(made.id))!;
    expect(editedByHand(program, kbogesMethod, library)).toBe(false);
    const changed = { ...program, sessions: program.sessions.map((session, index) => (index === 5 ? { ...session, exercises: session.exercises.map((exercise) => ({ ...exercise, sets: 1 })) } : session)) };
    expect(editedByHand(changed, kbogesMethod, library)).toBe(true);
    const without = library.filter((exercise) => exercise.id !== 'pull-up');
    expect(editedByHand(program, kbogesMethod, without)).toBe(true);
    expect(openSettings(kbogesMethod, program.recipe!.settings, 'en', without)).toMatchObject({ days: 3 });
  });

  it('keeps the newer max when a movement has one under its key and one under its id', async () => {
    const program = await createFromMethod(kbogesMethod, kbogesMethod.parse(null), 'en');
    const id = settingsOf(program).exercises.push[1].exercise;
    await saveMaxes(new Map([[id, { value: 10 }]]), new Date('2026-12-01T10:00:00Z'));
    await saveMaxes(new Map([['v-push-up', { value: 15 }]]), new Date('2026-12-02T10:00:00Z'));
    await createFromMethod(kbogesMethod, kbogesMethod.parse(null), 'en');
    expect([(await listMaxes()).get(id)?.value, (await listMaxes()).has('v-push-up')]).toEqual([15, false]);
    // Moving it does not make it fresh: an old max is still tested again.
    expect((await listMaxes()).get(id)?.at).toBe('2026-12-02T10:00:00.000Z');
    await saveMaxes(new Map([['v-push-up', { value: 9 }]]), new Date('2026-12-01T10:00:00Z'));
    await createFromMethod(kbogesMethod, kbogesMethod.parse(null), 'en');
    expect((await listMaxes()).get(id)?.value).toBe(15);
  });

  it('keeps one unfinished program, and forgives a damaged one', async () => {
    const draft = { method: kbogesMethod.id, settings: kbogesMethod.parse({ days: 5 }), step: 3 };
    expect(await readDraft(kbogesMethod.id)).toBeNull();
    await writeDraft(draft);
    expect(await readDraft(kbogesMethod.id)).toEqual(draft);
    expect(await readDraft('another-method')).toBeNull();
    real.sqlite.prepare("UPDATE settings SET value = '{broken' WHERE key = 'program_method_draft_v1'").run();
    expect(await readDraft(kbogesMethod.id)).toBeNull();
    await writeDraft(draft);
    await writeDraft(null);
    expect(await readDraft(kbogesMethod.id)).toBeNull();
  });

  it('trains from maxes entered by hand, also for a movement not in the library yet', async () => {
    // As on a phone where the movement was never added.
    real.sqlite.prepare("UPDATE exercise SET name = 'Something else ' || id WHERE name = 'Tuck Front Pull-up'").run();
    const settings = kbogesMethod.parse(null);
    await saveMaxes(new Map([['ring-dip', { value: 12 }], ['tuck-front-pull-up', { value: 9 }]]));
    const program = await createFromMethod(kbogesMethod, { ...settings, testWeek: false }, 'it');
    const tuck = settingsOf(program).exercises.pull[1].exercise;
    const maxes = await listMaxes();
    expect(tuck).not.toBe('tuck-front-pull-up');
    expect([maxes.get('ring-dip')?.value, maxes.get(tuck)?.value, maxes.has('tuck-front-pull-up')]).toEqual([12, 9, false]);
    const workout = (await getActiveWorkout(await startUserProgramSession(program, program.sessions[0])))!;
    expect(workout.exercises[0].sets.map((set) => set.reps)).toEqual([9, 9, 9]);
    expect(workout.exercises[1].sets.map((set) => set.reps)).toEqual([6, 6, 6]);
    // No max for this one: it opens with an all-out set.
    expect(workout.exercises[2].sets.map((set) => set.reps)).toEqual([null]);
  });
});
