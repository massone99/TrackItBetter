import { migrateDatabase } from '../../../db/migrations';
import { seedCatalogIfEmpty } from '../../../db/seed/import';
import { comparableExercises, exerciseSwaps, findPrescribedWorkout, prescriptionChanges, type PrescribedMatch } from '../../../domain/prescriptionSync';
import type { UserProgram } from '../../../domain/userProgram';
import { listExercises } from '../../exercises/repository';
import { addExerciseToCompletedWorkout, canHoldSets, completeSet, finishWorkout, getActiveWorkout, getCompletedWorkout, removeExerciseEntry, replaceCompletedExercise, switchEntryExercise, undoSwitch, updateSet } from '../../session/repository';
import { listMaxes, recordMaxTests, saveMaxes, sizeFromTest } from '../maxes';
import { kbogesMethod, type KBogesSettings } from '../methods/kboges';
import { createFromMethod, editedByHand, tuneProgram } from '../methods/save';
import { startUserProgramSession } from '../startUserSession';
import { findSwapsAhead, replaceAhead } from '../swapAhead';
import { duplicateUserProgram, getUserProgram, listUserPrograms, saveUserProgram } from '../userPrograms';

jest.mock('../../../db/client', () => {
  const { createRealDatabase } = jest.requireActual('../../../test/realDatabase');
  const real = createRealDatabase();
  return { db: real.db, initializeDatabase: jest.fn(async () => undefined), mockReal: real };
});
jest.mock('expo-crypto', () => ({ randomUUID: jest.requireActual('node:crypto').randomUUID }));
const { mockReal: real } = jest.requireMock('../../../db/client');

beforeAll(async () => { await migrateDatabase(real.expo); await seedCatalogIfEmpty(real.db); });
afterEach(() => {
  real.sqlite.prepare('DELETE FROM workout').run();
  real.sqlite.prepare("DELETE FROM settings WHERE key LIKE '%max%' OR key LIKE 'user_weekly%'").run();
});

const OLD = 'ring-dip';
const NEW = 'push-up';
const create = () => createFromMethod(kbogesMethod, kbogesMethod.parse(null), 'en');
const settingsOf = (program: UserProgram): KBogesSettings => kbogesMethod.parse(program.recipe!.settings);
const holding = (program: UserProgram, id: string) => program.sessions.filter((session) => session.exercises.some((exercise) => exercise.exerciseId === id)).map((session) => session.name);
const session = (program: UserProgram, name: string) => program.sessions.find((item) => item.name === name)!;

/** Trains a workout of the program, every set at ten, with some exercises changed before starting. */
async function train(program: UserProgram, name: string, swaps: Record<string, string> = {}, at = new Date()): Promise<string> {
  const id = await startUserProgramSession(program, session(program, name));
  for (const [from, to] of Object.entries(swaps)) await switchEntryExercise((await getActiveWorkout(id))!.exercises.find((item) => item.exerciseId === from)!.entryId, to);
  for (const exercise of (await getActiveWorkout(id))!.exercises) for (const set of exercise.sets) {
    await updateSet(set.id, exercise.metric === 'time' ? 'durationSec' : 'reps', 10);
    await completeSet(set.id);
  }
  await finishWorkout(id);
  await recordMaxTests(id);
  real.sqlite.prepare('UPDATE workout SET started_at = ? WHERE id = ?').run(at.getTime(), id);
  return id;
}
async function offer(workoutId: string) {
  const workout = (await getCompletedWorkout(workoutId))!;
  const match = findPrescribedWorkout(await listUserPrograms(), workout.name) as PrescribedMatch;
  const library = new Map((await listExercises()).map((item) => [item.id, item]));
  const swaps = exerciseSwaps(match.session, comparableExercises(match.session, workout.exercises), (id) => library.get(id));
  return { match, workout, swaps, ahead: await findSwapsAhead(match, swaps, workout) };
}

describe('replacing an exercise in the weeks to come', () => {
  it('swapped in the first workout: the new one takes its place everywhere, with the same programming', async () => {
    const program = await create();
    const places = holding(program, OLD);
    const { match, workout, swaps, ahead } = await offer(await train(program, 'W1 · Day 1', { [OLD]: NEW }));
    expect(swaps).toEqual([{ from: OLD, to: NEW }]);
    expect(ahead).toEqual([{ from: OLD, to: NEW, workouts: places.length - 1, needsMax: false, twice: false }]);
    const after = await replaceAhead(match, ahead, workout);
    expect(holding(after, OLD)).toEqual([]);
    expect(holding(after, NEW)).toEqual(places);
    for (const name of places) {
      const [was, now] = [session(program, name).exercises, session(after, name).exercises];
      expect(now).toHaveLength(was.length);
      now.forEach((exercise, index) => {
        const { sets, fromMax, perSet, restSeconds, superset } = was[index];
        expect({ sets: exercise.sets, fromMax: exercise.fromMax, perSet: exercise.perSet, restSeconds: exercise.restSeconds, superset: exercise.superset }).toEqual({ sets, fromMax, perSet, restSeconds, superset });
      });
    }
    // The words about how to do ring dips do not follow.
    expect(session(after, 'W1 · Day 1').exercises[0].note ?? null).toBeNull();
    expect(settingsOf(after).exercises.push[0].exercise).toBe(NEW);
    expect(after.sessions.map((item) => item.id)).toEqual(program.sessions.map((item) => item.id));
    expect(editedByHand(after, kbogesMethod, await listExercises())).toBe(false);
    // Nothing more to offer once done.
    expect((await offer(workout.id)).swaps).toEqual([]);
  });

  it('later in the block: workouts before it keep the old exercise, also after tuning', async () => {
    const program = await create();
    const places = holding(program, OLD);
    await train(program, 'W1 · Day 1', {}, new Date(Date.now() - 86_400_000 * 9));
    const { match, workout, ahead } = await offer(await train(program, 'W2 · Day 1', { [OLD]: NEW }));
    const after = await replaceAhead(match, ahead, workout);
    const past = places.filter((name) => name.startsWith('W1'));
    expect(holding(after, OLD)).toEqual(past);
    expect(holding(after, NEW)).toEqual(places.filter((name) => !past.includes(name)));
    expect(session(after, 'W1 · Day 1')).toEqual(session(program, 'W1 · Day 1'));
    const library = await listExercises();
    expect(editedByHand(after, kbogesMethod, library)).toBe(false);
    const tuned = (await tuneProgram(after.id, kbogesMethod, { ...settingsOf(after), maxSets: 5, rest: { ...settingsOf(after).rest, push: 100 } }))!;
    expect(holding(tuned, OLD)).toEqual(past);
    expect(session(tuned, 'W2 · Day 1').exercises.find((item) => item.exerciseId === NEW)!.restSeconds).toBe(100);
    expect(editedByHand(tuned, kbogesMethod, library)).toBe(false);
    // Training days added later are new workouts: they have the new exercise.
    const more = (await tuneProgram(after.id, kbogesMethod, { ...settingsOf(after), days: 6 }))!;
    expect(more.sessions.length).toBeGreaterThan(after.sessions.length);
    expect(holding(more, OLD)).toEqual(past);
  });

  it('correcting an old workout leaves those trained since alone', async () => {
    const program = await create();
    const first = await train(program, 'W1 · Day 1', {}, new Date(Date.now() - 86_400_000 * 5));
    await train(program, 'W1 · Day 2', {}, new Date(Date.now() - 86_400_000 * 3));
    await replaceCompletedExercise((await getCompletedWorkout(first))!.exercises[0].entryId, NEW);
    const { match, workout, ahead } = await offer(first);
    const after = await replaceAhead(match, ahead, workout);
    expect(holding(after, OLD)).toEqual(['W1 · Day 2']);
    expect(holding(after, NEW)[0]).toBe('W1 · Day 1');
    expect(editedByHand(after, kbogesMethod, await listExercises())).toBe(false);
  });

  it('two changes of mind: each workout keeps what it had', async () => {
    const program = await create();
    const one = await offer(await train(program, 'W2 · Day 1', { [OLD]: NEW }, new Date(Date.now() - 86_400_000 * 5)));
    const second = await replaceAhead(one.match, one.ahead, one.workout);
    const two = await offer(await train(second, holding(second, NEW)[1], { [NEW]: OLD }));
    expect(two.swaps).toEqual([{ from: NEW, to: OLD }]);
    const after = await replaceAhead(two.match, two.ahead, two.workout);
    expect(holding(after, NEW)).toEqual(['W2 · Day 1']);
    expect(editedByHand(after, kbogesMethod, await listExercises())).toBe(false);
  });

  /** Accepts whatever is offered after a workout. */
  const accept = async (workoutId: string) => { const { match, workout, ahead } = await offer(workoutId); return { ahead, after: await replaceAhead(match, ahead, workout) }; };
  const DAY = 86_400_000;
  const ago = (days: number) => new Date(Date.now() - DAY * days);

  it('the block done again: the exercise kept for the past weeks is replaced too, also with a third one', async () => {
    const program = await create();
    const places = holding(program, OLD);
    await train(program, 'W1 · Day 1', {}, ago(60));
    const { after } = await accept(await train(program, 'W2 · Day 1', { [OLD]: NEW }, ago(50)));
    expect(holding(after, OLD)).toEqual(['W1 · Day 1', 'W1 · Day 2']);
    const again = await accept(await train(after, 'W1 · Day 1', { [OLD]: 'diamond-push-up' }));
    expect(again.ahead).toEqual([expect.objectContaining({ from: OLD, to: 'diamond-push-up', workouts: 1 })]);
    expect(holding(again.after, OLD)).toEqual([]);
    expect(holding(again.after, 'diamond-push-up')).toEqual(['W1 · Day 1', 'W1 · Day 2']);
    expect(holding(again.after, NEW)).toEqual(places.slice(2));
    expect(editedByHand(again.after, kbogesMethod, await listExercises())).toBe(false);
  });

  it('an exercise already elsewhere in the block, then back: the other place keeps it', async () => {
    const program = await create();
    const pike = settingsOf(program).exercises.push[2].exercise;
    const pikePlaces = holding(program, pike);
    const first = await accept(await train(program, 'W2 · Day 1', { [OLD]: pike }, ago(5)));
    expect(settingsOf(first.after).exercises.push.map((slot) => slot.exercise)).toEqual([pike, expect.any(String), pike]);
    // The next workout where only the first place has it.
    const name = first.after.sessions.find((item) => item.name > 'W2 · Day 1' && holding(program, OLD).includes(item.name) && !pikePlaces.includes(item.name))!.name;
    const back = await accept(await train(first.after, name, { [pike]: OLD }));
    expect(settingsOf(back.after).exercises.push.map((slot) => slot.exercise)).toEqual([OLD, expect.any(String), pike]);
    expect(holding(back.after, pike)).toEqual([...new Set([...pikePlaces, ...holding(program, OLD).filter((item) => item >= 'W2 · Day 1' && item < name)])].sort());
  });

  it('workouts done out of order are not to do again', async () => {
    const program = await create();
    await train(program, 'W1 · Day 2', {}, ago(2));
    const { ahead, after } = await accept(await train(program, 'W1 · Day 1', { [OLD]: NEW }));
    expect(ahead[0].workouts).toBe(holding(program, OLD).length - 2);
    expect(holding(after, OLD)).toEqual(['W1 · Day 2']);
  });

  it('a skipped exercise and an extra one are not a replacement', async () => {
    const program = await create();
    const id = await train(program, 'W1 · Day 2');
    const hang = (await getCompletedWorkout(id))!.exercises.find((exercise) => exercise.exerciseId === 'dead-hang')!;
    await removeExerciseEntry(hang.entryId);
    await addExerciseToCompletedWorkout(id, 'archer-pull-up');
    expect((await offer(id)).swaps).toEqual([]);
  });

  it('a workout left halfway for another exercise asks once', async () => {
    const program = await create();
    const id = await startUserProgramSession(program, session(program, 'W2 · Day 1'));
    const [first] = (await getActiveWorkout(id))!.exercises;
    await updateSet(first.sets[0].id, 'reps', 8);
    await completeSet(first.sets[0].id);
    await switchEntryExercise(first.entryId, NEW);
    for (const exercise of (await getActiveWorkout(id))!.exercises) for (const set of exercise.sets) if (!set.completedAt) await completeSet(set.id);
    await finishWorkout(id);
    const { after } = await accept(id);
    expect(holding(after, NEW)[0]).toBe('W2 · Day 1');
    const { match, workout } = await offer(id);
    expect(prescriptionChanges(match.session, comparableExercises(match.session, workout.exercises))).toMatchObject({ added: [], removed: [] });
  });

  it('a copy of the block starts without the exercises of the past weeks once it is tuned', async () => {
    const program = await create();
    await train(program, 'W1 · Day 1', {}, ago(9));
    const { after } = await accept(await train(program, 'W2 · Day 1', { [OLD]: NEW }));
    expect(settingsOf(after).earlier).toHaveLength(1);
    const copy = (await duplicateUserProgram(after.id, 'Copy'))!;
    const tuned = (await tuneProgram(copy.id, kbogesMethod, kbogesMethod.untrained(settingsOf(copy))))!;
    expect(holding(tuned, OLD)).toEqual([]);
  });

  it('a workout changed by hand only gets the new exercise', async () => {
    const program = await create();
    const name = holding(program, OLD)[2];
    await saveUserProgram({ ...program, sessions: program.sessions.map((item) => (item.name === name ? { ...item, notes: 'Mine', exercises: item.exercises.map((exercise) => ({ ...exercise, restSeconds: 45 })) } : item)) });
    const { match, workout, ahead } = await offer(await train((await getUserProgram(program.id))!, 'W1 · Day 1', { [OLD]: NEW }));
    const after = await replaceAhead(match, ahead, workout);
    expect(session(after, name).notes).toBe('Mine');
    expect(session(after, name).exercises.find((exercise) => exercise.exerciseId === NEW)).toMatchObject({ restSeconds: 45 });
    expect(holding(after, OLD)).toEqual([]);
  });

  it('a program in weeks written by hand works too; one that repeats the same workouts is not asked about', async () => {
    const day = (id: string, exerciseId: string) => ({ id, name: id, exercises: [{ id: `${id}-1`, exerciseId, sets: 3, target: 8 }] });
    const weeks = await saveUserProgram({ name: 'Weeks', layout: 'weeks', sessions: [day('A', OLD), day('B', OLD), day('C', 'pull-up')] });
    const { match, workout, ahead } = await offer(await train(weeks, 'A', { [OLD]: NEW }));
    expect(ahead[0]).toMatchObject({ workouts: 1, needsMax: false });
    expect(holding(await replaceAhead(match, ahead, workout), NEW)).toEqual(['A', 'B']);
    const loop = await saveUserProgram({ name: 'Loop', sessions: [day('A', OLD), day('B', OLD)] });
    expect((await offer(await train(loop, 'A', { [OLD]: NEW }))).ahead).toEqual([]);
  });
});

describe('the max follows the exercise', () => {
  it('a test not done yet passes to the new exercise, with the sets sized from it, and undo gives it back', async () => {
    await saveMaxes(new Map([[OLD, { value: 14, at: '2026-01-01T00:00:00.000Z' }]]));
    const program = await create();
    const id = await startUserProgramSession(program, program.sessions[0]);
    const dip = (await getActiveWorkout(id))!.exercises[0];
    expect(dip.sets[0].reps).toBe(14);
    await undoSwitch(await switchEntryExercise(dip.entryId, NEW));
    expect((await getActiveWorkout(id))!.exercises[0].sets.map((set) => set.reps)).toEqual(dip.sets.map((set) => set.reps));
    await switchEntryExercise(dip.entryId, NEW);
    // The max of another exercise is no number to start from.
    const sets = (await getActiveWorkout(id))!.exercises[0].sets;
    expect(sets.map((set) => set.reps)).toEqual([null, null, null]);
    await updateSet(sets[0].id, 'reps', 20);
    await completeSet(sets[0].id);
    expect(await sizeFromTest(id, sets[0].id)).toBe(true);
    expect((await getActiveWorkout(id))!.exercises[0].sets.map((set) => set.reps)).toEqual([20, 16, 16]);
    await finishWorkout(id);
    expect(await recordMaxTests(id)).toEqual([NEW]);
    const maxes = await listMaxes();
    expect([maxes.get(NEW)?.value, maxes.get(OLD)?.value]).toEqual([20, 14]);
  });

  it('a max already done stays with the exercise it was done on', async () => {
    const program = await create();
    const id = await startUserProgramSession(program, program.sessions[0]);
    const [first] = (await getActiveWorkout(id))!.exercises;
    await updateSet(first.sets[0].id, 'reps', 12);
    await completeSet(first.sets[0].id);
    await sizeFromTest(id, first.sets[0].id);
    await switchEntryExercise(first.entryId, NEW);
    const [, next] = (await getActiveWorkout(id))!.exercises;
    expect(next.sets.map((set) => set.reps)).toEqual([8, 8]);
    for (const set of next.sets) await completeSet(set.id);
    await finishWorkout(id);
    expect(await recordMaxTests(id)).toEqual([OLD]);
  });

  it('correcting a finished workout moves the max it set, and undo puts it back', async () => {
    await saveMaxes(new Map([[OLD, { value: 7, at: '2026-01-01T00:00:00.000Z' }]]));
    const program = await create();
    const id = await train(program, 'W1 · Day 1');
    const before = await listMaxes();
    expect(before.get(OLD)).toMatchObject({ value: 10, workoutId: id });
    const entry = (await getCompletedWorkout(id))!.exercises[0];
    const snapshot = await replaceCompletedExercise(entry.entryId, NEW);
    let maxes = await listMaxes();
    expect(maxes.get(NEW)).toMatchObject({ value: 10, workoutId: id });
    expect(maxes.get(OLD)).toMatchObject({ value: 7, workoutId: null });
    expect((await getCompletedWorkout(id))!.exercises[0].sets.map((set) => set.reps)).toEqual(entry.sets.map((set) => set.reps));
    await undoSwitch(snapshot);
    maxes = await listMaxes();
    expect(maxes).toEqual(before);
    await expect(replaceCompletedExercise(entry.entryId, 'dead-hang')).rejects.toThrow();
  });

  it('a max put back keeps its date and load, so an old one is still tested again', async () => {
    await saveMaxes(new Map([[OLD, { value: 7, loadKg: 5, at: '2026-01-01T00:00:00.000Z' }]]));
    const id = await train(await create(), 'W1 · Day 1');
    await replaceCompletedExercise((await getCompletedWorkout(id))!.exercises[0].entryId, NEW);
    expect((await listMaxes()).get(OLD)).toMatchObject({ value: 7, loadKg: 5, at: '2026-01-01T00:00:00.000Z' });
  });

  it('correcting a finished workout loses nothing logged: note, load and clips', async () => {
    const id = await train(await create(), 'W1 · Day 1');
    const entry = (await getCompletedWorkout(id))!.exercises[1];
    const [set] = entry.sets;
    real.sqlite.prepare('UPDATE exercise_entry SET notes = ? WHERE id = ?').run('My note', entry.entryId);
    real.sqlite.prepare('INSERT INTO form_check_video (id, file_name, workout_id, exercise_id, set_id, duration_ms, recorded_at) VALUES (?, ?, ?, ?, ?, 1, 1)').run('clip', 'clip.mp4', id, entry.exerciseId, set.id);
    const clipOn = () => (real.sqlite.prepare("SELECT exercise_id AS id FROM form_check_video WHERE id = 'clip'").get() as { id: string }).id;
    const snapshot = await replaceCompletedExercise(entry.entryId, 'chin-up');
    expect((await getCompletedWorkout(id))!.exercises[1]).toMatchObject({ exerciseId: 'chin-up', notes: 'My note', switchedFrom: entry.exerciseId });
    expect(clipOn()).toBe('chin-up');
    await undoSwitch(snapshot);
    expect((await getCompletedWorkout(id))!.exercises[1].switchedFrom ?? null).toBeNull();
    expect(clipOn()).toBe(entry.exerciseId);
    // Sets with a load need an exercise that can hold it.
    expect([canHoldSets('reps', 'reps_load', [{ addedLoadKg: 20 }]), canHoldSets('reps', 'reps_load', [{ addedLoadKg: 0 }]), canHoldSets('reps_load', 'reps', []), canHoldSets('time', 'reps', [])]).toEqual([false, true, true, false]);
  });
});
