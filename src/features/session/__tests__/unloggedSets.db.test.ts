import { migrateDatabase } from '../../../db/migrations';
import { seedCatalogIfEmpty } from '../../../db/seed/import';
import {
  addExerciseToWorkout,
  addSet,
  completeSet,
  deleteWorkoutIfEmpty,
  findResumableWorkout,
  finishWorkout,
  removeOpenSetsWithUndo,
  restoreRemoved,
  startWorkout,
  updateWorkoutNote,
  updateWorkoutReadiness,
  workoutHasContent,
} from '../repository';

jest.mock('../../../db/client', () => {
  const { createRealDatabase } = jest.requireActual('../../../test/realDatabase');
  const real = createRealDatabase();
  return { db: real.db, initializeDatabase: jest.fn(async () => undefined), mockReal: real };
});
jest.mock('expo-crypto', () => ({ randomUUID: jest.requireActual('node:crypto').randomUUID }));
const { mockReal: real } = jest.requireMock('../../../db/client');

const HOUR = 3_600_000;
const rows = (entryId: string) => real.sqlite.prepare(
  'SELECT id, set_index AS idx, side, completed_at AS done FROM training_set WHERE entry_id = ? ORDER BY set_index, side',
).all(entryId) as { id: string; idx: number; side: string; done: number | null }[];
const workoutCount = () => (real.sqlite.prepare('SELECT COUNT(*) AS n FROM workout').get() as { n: number }).n;

beforeAll(async () => {
  await migrateDatabase(real.expo);
  await seedCatalogIfEmpty(real.db);
});
beforeEach(() => { real.sqlite.prepare('DELETE FROM workout').run(); });

describe('removeOpenSetsWithUndo', () => {
  const build = async (exerciseId: string, sets: number) => {
    const workoutId = await startWorkout('W');
    const entryId = await addExerciseToWorkout(workoutId, exerciseId);
    for (let index = 1; index < sets; index += 1) await addSet(entryId);
    return entryId;
  };

  it('removes only the unlogged sets, renumbers the rest and puts everything back', async () => {
    const entryId = await build('pull-up', 4);
    const before = rows(entryId);
    await completeSet(before[0].id);
    await completeSet(before[2].id);
    const removed = await removeOpenSetsWithUndo(entryId);
    expect(removed?.sets.map((set) => set.id)).toEqual([before[1].id, before[3].id]);
    expect(rows(entryId).map((row) => [row.id, row.idx])).toEqual([[before[0].id, 1], [before[2].id, 2]]);
    await restoreRemoved(removed!);
    expect(rows(entryId).map((row) => [row.id, row.idx])).toEqual(before.map((row) => [row.id, row.idx]));
  });

  it('keeps a left / right pair whole when one side is logged', async () => {
    const entryId = await build('reverse-lunge', 2);
    const [left, right] = rows(entryId);
    await completeSet(left.id);
    const removed = await removeOpenSetsWithUndo(entryId);
    expect(removed?.sets).toHaveLength(2);
    expect(rows(entryId).map((row) => row.id).sort()).toEqual([left.id, right.id].sort());
  });

  it('does nothing when every set is logged', async () => {
    const entryId = await build('pull-up', 1);
    await completeSet(rows(entryId)[0].id);
    expect(await removeOpenSetsWithUndo(entryId)).toBeNull();
    expect(rows(entryId)).toHaveLength(1);
  });
});

describe('workoutHasContent and deleteWorkoutIfEmpty', () => {
  it('removes a workout nobody touched', async () => {
    const workoutId = await startWorkout();
    expect(await deleteWorkoutIfEmpty(workoutId)).toBe(true);
    expect(workoutCount()).toBe(0);
  });

  it('keeps one with an exercise, although nothing is logged in it', async () => {
    const workoutId = await startWorkout();
    await addExerciseToWorkout(workoutId, 'pull-up');
    expect(await workoutHasContent(workoutId)).toBe(false);
    expect(await deleteWorkoutIfEmpty(workoutId)).toBe(false);
  });

  it('keeps one with a note or a check-in', async () => {
    const noted = await startWorkout();
    await updateWorkoutNote(noted, 'Shoulder feels better');
    expect(await workoutHasContent(noted)).toBe(true);
    expect(await deleteWorkoutIfEmpty(noted)).toBe(false);
    real.sqlite.prepare('DELETE FROM workout').run();
    const rated = await startWorkout();
    await updateWorkoutReadiness(rated, 'energy', 4);
    expect(await workoutHasContent(rated)).toBe(true);
    expect(await deleteWorkoutIfEmpty(rated)).toBe(false);
  });

  it('counts a logged set as content and never touches a finished workout', async () => {
    const workoutId = await startWorkout();
    const entryId = await addExerciseToWorkout(workoutId, 'pull-up');
    await completeSet(rows(entryId)[0].id);
    expect(await workoutHasContent(workoutId)).toBe(true);
    await finishWorkout(workoutId);
    expect(await deleteWorkoutIfEmpty(workoutId)).toBe(false);
  });
});

describe('findResumableWorkout', () => {
  const startedAgo = (workoutId: string, ms: number) => real.sqlite.prepare('UPDATE workout SET started_at = ? WHERE id = ?').run(Date.now() - ms, workoutId);

  it('is null without a workout in progress', async () => {
    expect(await findResumableWorkout(Date.now())).toBeNull();
  });

  it('returns the workout in progress when it is recent, not when it was left yesterday', async () => {
    const workoutId = await startWorkout();
    expect(await findResumableWorkout(Date.now())).toBe(workoutId);
    startedAgo(workoutId, 20 * HOUR);
    expect(await findResumableWorkout(Date.now())).toBeNull();
  });

  it('counts the last logged set, so a long workout still reopens', async () => {
    const workoutId = await startWorkout();
    const entryId = await addExerciseToWorkout(workoutId, 'pull-up');
    startedAgo(workoutId, 4 * HOUR);
    expect(await findResumableWorkout(Date.now())).toBeNull();
    await completeSet(rows(entryId)[0].id);
    expect(await findResumableWorkout(Date.now())).toBe(workoutId);
  });
});
