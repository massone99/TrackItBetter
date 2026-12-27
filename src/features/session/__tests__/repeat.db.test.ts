import { migrateDatabase } from '../../../db/migrations';
import { seedCatalogIfEmpty } from '../../../db/seed/import';
import { addExerciseToWorkout, addSet, addWarmupsFromLastTime, addWorkingSetsFromLastTime, copyValuesToSet, getActiveWorkout, getPreviousPerformance, repeatWorkout, repeatWorkoutIfIdle, setEntryAverages, setEntryCompareWorkout, listComparableWorkouts, setSetKind, setSetRomRating, startWorkout, updateEntryNote, updateSet, updateSetNote, updateSetRpe } from '../repository';

jest.mock('../../../db/client', () => {
  const { createRealDatabase } = jest.requireActual('../../../test/realDatabase');
  const real = createRealDatabase();
  return { db: real.db, initializeDatabase: jest.fn(async () => undefined), mockReal: real };
});
jest.mock('expo-crypto', () => ({ randomUUID: jest.requireActual('node:crypto').randomUUID }));
const { mockReal: real } = jest.requireMock('../../../db/client');

let finishedId = '';

beforeAll(async () => {
  await migrateDatabase(real.expo);
  await seedCatalogIfEmpty(real.db);
  finishedId = await startWorkout('Upper A');
  const pull = await addExerciseToWorkout(finishedId, 'pull-up');
  const { id: warm } = real.sqlite.prepare('SELECT id FROM training_set WHERE entry_id = ?').get(pull) as { id: string };
  await setSetKind(warm, 'warmup');
  await updateSet(warm, 'reps', 3);
  const work = await addSet(pull);
  await setSetKind(work, 'working');
  await updateSet(work, 'reps', 6);
  await updateSet(work, 'addedLoadKg', 15);
  await updateSetRpe(work, 8.5);
  await updateSetNote(work, 'Presa stretta');
  await updateSet(work, 'restSec', 150);
  const skipped = await addSet(pull); // never completed: not repeated
  await updateEntryNote(pull, 'Scapole attive');
  await addExerciseToWorkout(finishedId, 'push-up'); // no completed set: not repeated
  real.sqlite.prepare('UPDATE training_set SET completed_at = 5 WHERE id IN (?, ?)').run(warm, work);
  real.sqlite.prepare('UPDATE workout SET ended_at = started_at + 1 WHERE id = ?').run(finishedId);
  expect(skipped).toBeTruthy();
});

describe('a new exercise in a workout', () => {
  it('starts from last time: warm-up first, then working sets, without RPE', async () => {
    const workoutId = await startWorkout('Free');
    const entryId = await addExerciseToWorkout(workoutId, 'pull-up');
    const sets = real.sqlite.prepare('SELECT kind, reps, added_load_kg AS load, rest_sec AS rest, rpe, completed_at AS done FROM training_set WHERE entry_id = ? ORDER BY set_index').all(entryId);
    expect(sets).toEqual([
      { kind: 'warmup', reps: 3, load: 0, rest: null, rpe: null, done: null },
      { kind: 'working', reps: 6, load: 15, rest: 150, rpe: null, done: null },
    ]);
    const bare = await addExerciseToWorkout(workoutId, 'pull-up', false);
    expect(real.sqlite.prepare('SELECT COUNT(*) AS n FROM training_set WHERE entry_id = ?').get(bare)).toEqual({ n: 1 });
  });
});

describe('ROM and averages in a workout in progress', () => {
  it('rates ROM per set and sets the averages on the done working sets only', async () => {
    const workoutId = await startWorkout('Live');
    const entryId = await addExerciseToWorkout(workoutId, 'push-up', false);
    const [first] = real.sqlite.prepare('SELECT id FROM training_set WHERE entry_id = ?').all(entryId) as { id: string }[];
    const second = await addSet(entryId);
    real.sqlite.prepare('UPDATE training_set SET completed_at = 5 WHERE id = ?').run(first.id);
    await setSetRomRating(second, 3.5);
    await expect(setSetRomRating(second, 3.2)).rejects.toThrow(RangeError);
    await setEntryAverages(entryId, { rpe: 8, formRating: 4, romRating: 4.5 });
    const rows = real.sqlite.prepare('SELECT id, rpe, form_rating AS form, rom_rating AS rom FROM training_set WHERE entry_id = ?').all(entryId) as { id: string; rpe: number | null; form: number | null; rom: number | null }[];
    expect(rows.find((row) => row.id === first.id)).toMatchObject({ rpe: 8, form: 4, rom: 4.5 });
    expect(rows.find((row) => row.id === second)).toMatchObject({ rpe: null, form: null, rom: 3.5 });
  });
});

describe('what an exercise is compared with', () => {
  const finish = async (name: string, startedAt: number, reps: number) => {
    const workoutId = await startWorkout(name);
    const entryId = await addExerciseToWorkout(workoutId, 'push-up', false);
    const set = real.sqlite.prepare('SELECT id FROM training_set WHERE entry_id = ?').get(entryId) as { id: string };
    await updateSet(set.id, 'reps', reps);
    real.sqlite.prepare('UPDATE training_set SET completed_at = 5 WHERE id = ?').run(set.id);
    real.sqlite.prepare('UPDATE workout SET started_at = ?, ended_at = ? WHERE id = ?').run(startedAt, startedAt + 1, workoutId);
    return workoutId;
  };

  it('defaults to the same session, can be pinned by hand, and falls back to any workout', async () => {
    const dayA = await finish('Day A', 1000, 5);
    await finish('Day B', 2000, 9);
    const current = await startWorkout('Day A');
    const entryId = await addExerciseToWorkout(current, 'push-up', false);
    const repsOf = async () => (await getPreviousPerformance(['push-up'], current)).get('push-up')?.sets[0].reps;
    expect(await repsOf()).toBe(5);
    const other = await startWorkout('Day C');
    await addExerciseToWorkout(other, 'push-up', false);
    const unnamed = await startWorkout('Day D');
    expect((await getPreviousPerformance(['push-up'], unnamed)).get('push-up')?.sets[0].reps).toBe(9);
    await setEntryCompareWorkout(entryId, (await listComparableWorkouts('push-up', current)).find((item) => item.name === 'Day B')!.workoutId);
    expect(await repsOf()).toBe(9);
    await setEntryCompareWorkout(entryId, null);
    expect(await repsOf()).toBe(5);
    expect(dayA).toBeTruthy();
  });
});

describe('previous values', () => {
  it('include the set note', async () => {
    const previous = await getPreviousPerformance(['pull-up'], 'none');
    expect(previous.get('pull-up')?.warmups).toHaveLength(1);
    expect(previous.get('pull-up')?.sets).toEqual([{ pairId: null, side: 'both', reps: 6, durationSec: null, distanceM: null, addedLoadKg: 15, rpe: 8.5, note: 'Presa stretta', restSec: 150, formRating: null, romRating: null, bands: [], assistKg: null, cluster: null, tempo: null }]);
  });

  it('are copied onto a set, note included, RPE not', async () => {
    const workoutId = await startWorkout('Copy');
    const entryId = await addExerciseToWorkout(workoutId, 'pull-up');
    const { id } = real.sqlite.prepare('SELECT id FROM training_set WHERE entry_id = ?').get(entryId) as { id: string };
    await copyValuesToSet(id, { reps: 6, durationSec: null, distanceM: null, addedLoadKg: 15, rpe: 8.5, note: 'Presa stretta' });
    const [set] = (await getActiveWorkout(workoutId))!.exercises[0].sets;
    expect(set).toMatchObject({ reps: 6, addedLoadKg: 15, rpe: null, note: 'Presa stretta', completedAt: null });
    real.sqlite.prepare('DELETE FROM workout WHERE id = ?').run(workoutId);
  });
});

describe('warm-ups from last time', () => {
  it('adds the warm-ups the exercise lacks, in front, with last time values, and no duplicate on a second call', async () => {
    const workoutId = await startWorkout('Warm');
    const entryId = await addExerciseToWorkout(workoutId, 'pull-up', false); // no prefill: the exercise starts without last time's warm-ups
    const previous = (await getPreviousPerformance(['pull-up'], 'none')).get('pull-up')!;
    expect(previous.warmups).toHaveLength(1);
    expect(await addWarmupsFromLastTime(entryId, previous.warmups)).toBe(1);
    const sets = (await getActiveWorkout(workoutId))!.exercises[0].sets;
    expect(sets.map((set) => set.kind)).toEqual(['warmup', 'working']);
    expect(sets[0].reps).toBe(3);
    expect(await addWarmupsFromLastTime(entryId, previous.warmups)).toBe(0);
    real.sqlite.prepare('DELETE FROM workout WHERE id = ?').run(workoutId);
  });
});

describe('working sets from last time', () => {
  it('adds missing working sets with previous values, and adds nothing when current count matches', async () => {
    const workoutId = await startWorkout('Match structure');
    const entryId = await addExerciseToWorkout(workoutId, 'pull-up', false);
    const prevSets = [
      { reps: 6, durationSec: null, distanceM: null, addedLoadKg: 15, rpe: 8.5, note: 'Presa stretta' },
      { reps: 5, durationSec: null, distanceM: null, addedLoadKg: 20, rpe: 9, note: 'Ultima' },
    ];
    expect(await addWorkingSetsFromLastTime(entryId, prevSets)).toBe(1);
    const sets = (await getActiveWorkout(workoutId))!.exercises[0].sets;
    expect(sets).toHaveLength(2);
    expect(sets[1]).toMatchObject({ kind: 'working', reps: 5, addedLoadKg: 20, note: 'Ultima', rpe: null, completedAt: null });
    expect(await addWorkingSetsFromLastTime(entryId, prevSets)).toBe(0);
    real.sqlite.prepare('DELETE FROM workout WHERE id = ?').run(workoutId);
  });

  it('adds working sets (not warmups) even when the exercise currently only has warm-up sets', async () => {
    const workoutId = await startWorkout('Warmup only');
    const entryId = await addExerciseToWorkout(workoutId, 'pull-up', false);
    const { id } = real.sqlite.prepare('SELECT id FROM training_set WHERE entry_id = ?').get(entryId) as { id: string };
    await setSetKind(id, 'warmup');
    const prevSets = [
      { reps: 6, durationSec: null, distanceM: null, addedLoadKg: 15, rpe: 8, note: null },
    ];
    expect(await addWorkingSetsFromLastTime(entryId, prevSets)).toBe(1);
    const sets = (await getActiveWorkout(workoutId))!.exercises[0].sets;
    expect(sets.map((s) => s.kind)).toEqual(['warmup', 'working']);
    expect(sets[1]).toMatchObject({ reps: 6, addedLoadKg: 15 });
    real.sqlite.prepare('DELETE FROM workout WHERE id = ?').run(workoutId);
  });
});

describe('repeatWorkout', () => {
  it('starts a new workout with the completed sets, kinds, rest and notes, nothing completed or rated', async () => {
    const newId = await repeatWorkout(finishedId);
    const workout = await getActiveWorkout(newId);
    expect(workout?.name).toBe('Upper A');
    expect(workout?.exercises.map((exercise) => [exercise.exerciseId, exercise.notes])).toEqual([['pull-up', 'Scapole attive']]);
    expect(workout?.exercises[0].sets.map(({ index, kind, reps, addedLoadKg, rpe, note, restSec, completedAt }) => ({ index, kind, reps, addedLoadKg, rpe, note, restSec, completedAt }))).toEqual([
      { index: 1, kind: 'warmup', reps: 3, addedLoadKg: 0, rpe: null, note: null, restSec: null, completedAt: null },
      { index: 2, kind: 'working', reps: 6, addedLoadKg: 15, rpe: null, note: 'Presa stretta', restSec: 150, completedAt: null },
    ]);
  });
});

describe('repeatWorkoutIfIdle', () => {
  it('does not start a second workout while one is open, and says which one', async () => {
    const open = await startWorkout('Still going');
    const result = await repeatWorkoutIfIdle(finishedId);
    expect(result).toEqual({ active: { id: open, name: 'Still going' } });
    real.sqlite.prepare('DELETE FROM workout WHERE id = ?').run(open);
  });
});

describe('repeatWorkout in one transaction', () => {
  it('leaves no workout behind when copying the sets fails', async () => {
    const count = () => (real.sqlite.prepare('SELECT COUNT(*) AS n FROM workout').get() as { n: number }).n;
    const before = count();
    real.sqlite.exec("CREATE TEMP TRIGGER fail_set_copy BEFORE INSERT ON training_set BEGIN SELECT RAISE(ABORT, 'disk full'); END");
    try {
      await expect(repeatWorkout(finishedId)).rejects.toThrow();
    } finally {
      real.sqlite.exec('DROP TRIGGER fail_set_copy');
    }
    expect(count()).toBe(before);
  });
});
