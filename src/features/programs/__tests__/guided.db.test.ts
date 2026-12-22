import { migrateDatabase } from '../../../db/migrations';
import { seedCatalogIfEmpty } from '../../../db/seed/import';
import { orderedSessions } from '../../../domain/programStructure';
import { applyImport, planImport } from '../../data/importJson';
import { listExercises } from '../../exercises/repository';
import { completeSet, finishWorkout, getActiveWorkout, updateSet } from '../../session/repository';
import { dueSession, dueState } from '../dueNow';
import { loadDueContext } from '../loadDue';
import { guidedPrograms } from '../guided';
import { listMaxes, recentBests, recordMaxTests, saveMaxes } from '../maxes';
import { startUserProgramSession } from '../startUserSession';
import { getUserProgram } from '../userPrograms';

jest.mock('../../../db/client', () => {
  const { createRealDatabase } = jest.requireActual('../../../test/realDatabase');
  const real = createRealDatabase();
  return { db: real.db, initializeDatabase: jest.fn(async () => undefined), mockReal: real };
});
jest.mock('expo-crypto', () => ({ randomUUID: jest.requireActual('node:crypto').randomUUID }));
const { mockReal: real } = jest.requireMock('../../../db/client');

beforeAll(async () => {
  await migrateDatabase(real.expo);
  await seedCatalogIfEmpty(real.db);
});
afterEach(() => { real.sqlite.prepare('DELETE FROM workout').run(); });

const add = async (id: string, lang: 'en' | 'it' = 'en') => {
  const guide = guidedPrograms.find((item) => item.id === id)!;
  const result = await applyImport(planImport(JSON.stringify(guide.file(lang)), await listExercises()));
  return (await getUserProgram(result.programIds![0]))!;
};
const shape = (workout: NonNullable<Awaited<ReturnType<typeof getActiveWorkout>>>) => workout.exercises.map((exercise) => exercise.sets.map((set) => set.reps ?? set.durationSec));

/** Does every open set as planned (or with `reps`), finishes the workout and records its max tests. */
async function train(workoutId: string, reps?: number) {
  const workout = (await getActiveWorkout(workoutId))!;
  for (const set of workout.exercises.flatMap((exercise) => exercise.sets)) {
    if (reps !== undefined) await updateSet(set.id, 'reps', reps);
    await completeSet(set.id);
  }
  await finishWorkout(workoutId);
  return recordMaxTests(workoutId);
}

describe('ready-made programs', () => {
  it.each(guidedPrograms.map((program) => [program.id, program] as const))('%s imports in both languages, and says how many workouts it has', async (id, guide) => {
    for (const lang of ['en', 'it'] as const) {
      const program = await add(id, lang);
      expect(program.sessions).toHaveLength(guide.workouts);
      expect(orderedSessions(program)).toHaveLength(guide.workouts);
      expect(program.author).toBe('K Boges');
      const input = guide.file(lang).programs![0].cycle;
      if (input) expect(program.cycle!.weeks).toHaveLength(input.weeks.reduce((sum, week) => sum + (week.repeat ?? 1), 0));
      const context = await loadDueContext([program]);
      for (const session of program.sessions) for (const exercise of dueSession(program, session, context).exercises) expect(context.metricOf(exercise.exerciseId)).toBeDefined();
    }
  });

  it('finds the max in the first workout and sizes the next ones from it', async () => {
    let program = await add('foundation');
    const testing = await startUserProgramSession(program, program.sessions[0]);
    expect((await getActiveWorkout(testing))!.exercises[0].sets).toHaveLength(1);
    expect((await train(testing, 12)).sort()).toEqual(['incline-push-up', 'ring-row']);
    expect((await listMaxes()).get('ring-row')).toMatchObject({ value: 12, previous: null, workoutId: testing });

    program = (await getUserProgram(program.id))!;
    const second = (await getActiveWorkout(await startUserProgramSession(program, program.sessions[1])))!;
    // Two sets, four reps short of twelve; the squats are a total of thirty.
    expect(shape(second).slice(0, 2)).toEqual([[8, 8], [8, 8]]);
    expect(second.exercises[2].totalTarget).toBe(30);
    expect(second.exercises[0].notes).toContain('12');
  });

  it('starts an all-out set empty, and one done without a number sets no max', async () => {
    const program = await add('grip');
    const id = await startUserProgramSession(program, program.sessions[0]);
    expect((await getActiveWorkout(id))!.exercises[0].sets.map((set) => set.durationSec)).toEqual([null]);
    expect(await train(id)).toEqual([]);
    expect((await listMaxes()).has('dead-hang')).toBe(false);
    // Known but due again: still empty, so the timer counts up past the old max, which the note names.
    await saveMaxes(new Map([['dead-hang', { value: 60 }]]));
    const retest = { ...program, cycle: { ...program.cycle!, anchor: { at: new Date(Date.now() + 1000).toISOString(), week: 4, round: 0 } } };
    const again = (await getActiveWorkout(await startUserProgramSession(retest, program.sessions[0])))!.exercises[0];
    expect(again.sets.map((set) => set.durationSec)).toEqual([null]);
    expect(again.notes).toContain('60');
  });

  it('adds weighted reps one set at a time, at the load of the test', async () => {
    const program = await add('weighted-pull-up');
    await saveMaxes(new Map([['weighted-pull-up', { value: 12, loadKg: 10 }]]));
    const day = async (index: number) => { const id = await startUserProgramSession(program, program.sessions[index]); const workout = (await getActiveWorkout(id))!; real.sqlite.prepare('DELETE FROM workout').run(); return workout; };
    expect(shape(await day(1))).toEqual([[9, 9, 9, 9, 9]]);
    expect(shape(await day(3))).toEqual([[10, 10, 9, 9, 9]]);
    const last = await day(14);
    expect(shape(last)).toEqual([[12, 12, 11, 11, 10]]);
    expect(last.exercises[0].sets.map((set) => set.addedLoadKg)).toEqual([10, 10, 10, 10, 10]);
  });

  it('runs the barbell cycle: ramp loads, one more rep a week, then more weight', async () => {
    const added = await add('barbell-calisthenics');
    const squat = added.sessions[0].exercises[0];
    const program = { ...added, sessions: added.sessions.map((session) => ({ ...session, exercises: session.exercises.map((item) => (item.id === squat.id ? { ...item, loadKg: 80 } : item)) })) };
    await saveMaxes(new Map([['push-up', { value: 30 }], ['pull-up', { value: 10 }]]), new Date('2026-01-10T10:00:00'));
    const at = async (days: number) => {
      const anchored = { ...program, cycle: { ...program.cycle!, anchor: { at: new Date(2026, 0, 5, 18).toISOString(), week: 0, round: 0 } } };
      return dueSession(anchored, program.sessions[0], await loadDueContext([anchored], undefined, new Date(2026, 0, 5 + days, 19)));
    };
    const first = await at(0);
    expect(first.exercises[0]).toMatchObject({ setTargets: [10, 10, 5], setLoads: [40, 60, 80] });
    // The maxes are from after the start of week 1, so nothing is tested again.
    expect(first.exercises[1]).toMatchObject({ sets: 3, target: 27 });
    expect((await at(14)).exercises[0].setTargets).toEqual([10, 10, 7]);
    const again = await at(42);
    expect(again.exercises[0]).toMatchObject({ setTargets: [10, 10, 5], setLoads: [42.5, 64, 85] });
    expect(again.exercises[1].test).toBe(true);
  });

  it('starts the weeks with the first workout and counts the ones done', async () => {
    let program = await add('paused-pull-up');
    await saveMaxes(new Map(['pull-up', 'chin-up', 'neutral-grip-pull-up'].map((id) => [id, { value: 14 }])));
    expect(program.cycle!.anchor).toBeNull();
    for (let index = 0; index < 5; index += 1) {
      const id = await startUserProgramSession(program, program.sessions[index % 3]);
      expect(shape((await getActiveWorkout(id))!)).toEqual([[10, 10]]);
      await train(id);
      program = (await getUserProgram(program.id))!;
    }
    const context = await loadDueContext([program]);
    expect(dueState(program, context)).toMatchObject({ week: 1, doneThisWeek: 0 });
    // Week 2 has eleven sets: three in its first workout, two in the others.
    expect(dueSession(program, program.sessions[2], context).exercises[0]).toMatchObject({ sets: 3, target: 10 });
  });

  it('builds ladders to half the max', async () => {
    const program = await add('pull-up-mastery');
    await saveMaxes(new Map([['pull-up', { value: 10 }]]));
    const workout = (await getActiveWorkout(await startUserProgramSession(program, program.sessions[2])))!;
    expect(workout.exercises[0].sets).toHaveLength(5);
    expect(workout.exercises[0].sets[0].cluster!.miniSets.map((item) => item.targetReps)).toEqual([1, 2, 3, 4, 5]);
  });

  it('offers the best recent set as a first max', async () => {
    const program = await add('first-pull-up');
    await train(await startUserProgramSession(program, program.sessions[0]), 11);
    expect(await recentBests(['ring-row', 'push-up'])).toEqual(new Map([['ring-row', 11]]));
  });
});
