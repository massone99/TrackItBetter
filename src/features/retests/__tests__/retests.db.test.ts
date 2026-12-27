import { migrateDatabase } from '../../../db/migrations';
import { seedCatalogIfEmpty } from '../../../db/seed/import';
import { DEFAULT_RETEST, editedRule, type RetestRule } from '../../../domain/retest';
import type { UserProgram } from '../../../domain/userProgram';
import { deleteExerciseWithHistory, hideExercise, transferExerciseHistory } from '../../exercises/lifecycle';
import { dueSession } from '../../programs/dueNow';
import { loadDueContext } from '../../programs/loadDue';
import { listMaxes, recordMaxTests, saveMaxes } from '../../programs/maxes';
import { kbogesMethod } from '../../programs/methods/kboges';
import { createFromMethod, tuneProgram } from '../../programs/methods/save';
import { deleteUserProgram, saveUserProgram, updateUserProgram } from '../../programs/userPrograms';
import { completeSet, finishWorkout } from '../../session/repository';
import { onRetestInputsChange } from '../changed';
import { withStoredRetest } from '../methodRetest';
import { dueRetests, listRetestRules, loadRetests, passProgramRetests, postponeRetest, putRetestRule, removeRetestRule, replacedIn, RETEST_RULES_KEY, skipRetest } from '../repository';
import { startRetest } from '../startRetest';

jest.mock('../../../db/client', () => {
  const { createRealDatabase } = jest.requireActual('../../../test/realDatabase');
  const real = createRealDatabase();
  return { db: real.db, initializeDatabase: jest.fn(async () => undefined), mockReal: real };
});
jest.mock('expo-crypto', () => ({ randomUUID: jest.requireActual('node:crypto').randomUUID }));
const { mockReal: real } = jest.requireMock('../../../db/client');

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const plan = (exerciseId: string, patch: Partial<RetestRule> = {}): RetestRule => ({
  ...editedRule(null, { exerciseId, when: { kind: 'every', weeks: 3 }, hour: DEFAULT_RETEST.hour, minute: DEFAULT_RETEST.minute, notify: true, programId: null }, new Date(Date.now() - 60 * DAY)), ...patch,
});
const program = (exerciseIds: string[]): Promise<UserProgram> => saveUserProgram({ name: 'Handmade', sessions: [{ id: 's1', name: 'A', exercises: exerciseIds.map((exerciseId, index) => ({ id: `e${index}`, exerciseId, sets: 3, target: 5 })) }] });
const ruleOf = async (exerciseId: string) => (await listRetestRules()).find((rule) => rule.exerciseId === exerciseId);
const dueIds = async () => dueRetests(await loadRetests()).map(({ rule }) => rule.exerciseId);

/** Does the open test with this result and ends the workout. */
async function finishTest(workoutId: string, column: 'reps' | 'duration_sec', value: number) {
  const { id } = real.sqlite.prepare('SELECT s.id FROM training_set s JOIN exercise_entry e ON e.id = s.entry_id WHERE e.workout_id = ?').get(workoutId) as { id: string };
  real.sqlite.prepare(`UPDATE training_set SET ${column} = ? WHERE id = ?`).run(value, id);
  await completeSet(id);
  await finishWorkout(workoutId);
  await recordMaxTests(workoutId);
}

beforeAll(async () => {
  await migrateDatabase(real.expo);
  await seedCatalogIfEmpty(real.db);
});
beforeEach(() => {
  real.sqlite.exec('DELETE FROM training_set; DELETE FROM exercise_entry; DELETE FROM workout; DELETE FROM settings;');
});

describe('a planned max test', () => {
  it('works for an exercise in no program, in reps or in seconds, and its workout sets the new max', async () => {
    await saveMaxes(new Map([['pull-up', { value: 8, at: ago(30) }], ['plank', { value: 60, at: ago(30) }]]));
    await putRetestRule(plan('pull-up'));
    await putRetestRule(plan('plank'));
    expect((await dueIds()).sort()).toEqual(['plank', 'pull-up']);
    for (const [id, column, value] of [['pull-up', 'reps', 10], ['plank', 'duration_sec', 75]] as const) {
      const item = (await loadRetests()).find(({ rule }) => rule.exerciseId === id)!;
      const workoutId = await startRetest(item, `Max test · ${item.name}`);
      const sets = real.sqlite.prepare('SELECT s.reps, s.duration_sec FROM training_set s JOIN exercise_entry e ON e.id = s.entry_id WHERE e.workout_id = ?').all(workoutId);
      // Reps start from the number to beat; a hold runs without a target.
      expect(sets).toEqual([id === 'pull-up' ? { reps: 8, duration_sec: null } : { reps: null, duration_sec: null }]);
      await finishTest(workoutId, column, value);
      expect((await listMaxes()).get(id)).toMatchObject({ value });
    }
    expect(await dueIds()).toEqual([]);
  });

  it('is done by a max entered by hand too, even the same number', async () => {
    await saveMaxes(new Map([['pull-up', { value: 8, at: ago(30) }]]));
    await putRetestRule(plan('pull-up'));
    expect(await dueIds()).toEqual(['pull-up']);
    await saveMaxes(new Map([['pull-up', { value: 8 }]]));
    expect(await dueIds()).toEqual([]);
  });

  it('can be put off, skipped or removed, and each can be undone', async () => {
    await putRetestRule(plan('plank'));
    for (const action of [() => postponeRetest('plank', 1), () => skipRetest('plank'), () => removeRetestRule('plank')]) {
      const before = await action();
      expect(await dueIds()).toEqual([]);
      await putRetestRule(before!);
      expect(await dueIds()).toEqual(['plank']);
    }
  });

  it('keeps every change when several come at once', async () => {
    await Promise.all(['plank', 'pull-up', 'dead-hang'].map((id) => putRetestRule(plan(id))));
    expect(await listRetestRules()).toHaveLength(3);
  });

  it('says when a rule, a max or a program changes', async () => {
    const heard = jest.fn();
    const stop = onRetestInputsChange(heard);
    await putRetestRule(plan('plank'));
    await saveMaxes(new Map([['plank', { value: 40 }]]));
    const { id } = await program(['plank']);
    await deleteUserProgram(id);
    expect(heard).toHaveBeenCalledTimes(4);
    stop();
  });
});

describe('a test linked to a handmade program', () => {
  it('rests while the program is not in use, has no such exercise, or is gone', async () => {
    const made = await program(['pull-up', 'push-up']);
    await putRetestRule(plan('pull-up', { programId: made.id }));
    const paused = async () => (await loadRetests())[0].paused;
    expect(await paused()).toBeNull();
    await updateUserProgram(made.id, () => ({ status: 'archived' }));
    expect(await paused()).toBe('program');
    await updateUserProgram(made.id, (current) => ({ status: 'active', sessions: [{ ...current.sessions[0], exercises: current.sessions[0].exercises.slice(1) }] }));
    expect(await paused()).toBe('program');
    expect(await dueIds()).toEqual([]);
    await deleteUserProgram(made.id);
    expect(await paused()).toBe('program');
  });

  it('goes to the exercise that takes the place of the old one', async () => {
    const before = await program(['pull-up', 'push-up']);
    await putRetestRule(plan('pull-up', { programId: before.id }));
    const after = (await updateUserProgram(before.id, (current) => ({ sessions: [{ ...current.sessions[0], exercises: current.sessions[0].exercises.map((item) => (item.exerciseId === 'pull-up' ? { ...item, exerciseId: 'chin-up' } : item)) }] })))!;
    expect(replacedIn(before, after)).toEqual([{ from: 'pull-up', to: 'chin-up' }]);
    await passProgramRetests(after, replacedIn(before, after));
    expect((await listRetestRules()).map(({ exerciseId }) => exerciseId)).toEqual(['chin-up']);
  });
});

describe('changes to the exercise', () => {
  it('follow a transfer, a removal and a hidden exercise', async () => {
    await putRetestRule(plan('inverted-row'));
    await transferExerciseHistory('inverted-row', 'pull-up', { deleteSource: false });
    expect(await ruleOf('inverted-row')).toBeDefined();
    await transferExerciseHistory('inverted-row', 'pull-up', { deleteSource: true });
    expect((await listRetestRules()).map(({ exerciseId }) => exerciseId)).toEqual(['pull-up']);
    await putRetestRule(plan('hollow-body-hold'));
    await deleteExerciseWithHistory('hollow-body-hold');
    expect(await ruleOf('hollow-body-hold')).toBeUndefined();
    await hideExercise('pull-up');
    expect((await loadRetests())[0].paused).toBe('exercise');
    real.sqlite.exec("UPDATE exercise SET archived = 0 WHERE id = 'pull-up'");
  });
});

describe('the hang of a K Boges block', () => {
  const settings = () => kbogesMethod.parse(null);

  it('is planned with the block, every 3 weeks, and a new max changes the seconds of the next hangs', async () => {
    const block = await createFromMethod(kbogesMethod, settings(), 'en');
    expect(await ruleOf('dead-hang')).toMatchObject({ when: { kind: 'every', weeks: 3 }, programId: block.id });
    await saveMaxes(new Map([['dead-hang', { value: 40, at: ago(22) }]]));
    // The block was made three weeks ago as well.
    await putRetestRule({ ...(await ruleOf('dead-hang'))!, since: ago(22) });
    expect(await dueIds()).toEqual(['dead-hang']);
    const work = block.sessions.find((session) => session.exercises.some(({ exerciseId, fromMax }) => exerciseId === 'dead-hang' && fromMax?.kind === 'percent'))!;
    const seconds = async () => dueSession(block, work, await loadDueContext([block])).exercises.find(({ exerciseId }) => exerciseId === 'dead-hang')!.target!;
    const before = await seconds();
    const [item] = dueRetests(await loadRetests());
    await finishTest(await startRetest(item, 'Max test · Dead Hang'), 'duration_sec', 60);
    expect(before).toBe(28);
    expect(await seconds()).toBe(42);
    expect(await dueIds()).toEqual([]);
  });

  it('is not planned when it is off, nor over a rule that always counts', async () => {
    await createFromMethod(kbogesMethod, { ...settings(), gripRetestWeeks: 0 }, 'en');
    expect(await listRetestRules()).toEqual([]);
    await putRetestRule(plan('dead-hang', { when: { kind: 'every', weeks: 6 } }));
    await createFromMethod(kbogesMethod, settings(), 'en');
    expect(await ruleOf('dead-hang')).toMatchObject({ when: { weeks: 6 }, programId: null });
  });

  it('passes from the block before to the new one', async () => {
    const first = await createFromMethod(kbogesMethod, settings(), 'en');
    await deleteUserProgram(first.id);
    const second = await createFromMethod(kbogesMethod, settings(), 'en');
    expect(await ruleOf('dead-hang')).toMatchObject({ programId: second.id });
  });

  it('is never switched on by tuning a block made before this', async () => {
    const block = await createFromMethod(kbogesMethod, { ...settings(), gripRetestWeeks: 0 }, 'en');
    const { gripRetestWeeks: _, ...old } = block.recipe!.settings as Record<string, unknown>;
    await updateUserProgram(block.id, (current) => ({ recipe: { ...current.recipe!, settings: old } }));
    const opened = await withStoredRetest(kbogesMethod, kbogesMethod.parse(old)) as ReturnType<typeof settings>;
    expect(opened.gripRetestWeeks).toBeNull();
    await tuneProgram(block.id, kbogesMethod, { ...opened, days: 4 });
    expect(await listRetestRules()).toEqual([]);
  });

  it('follows the tuning: another interval, another exercise, off', async () => {
    const block = await createFromMethod(kbogesMethod, settings(), 'en');
    await putRetestRule({ ...(await ruleOf('dead-hang'))!, hour: 7, when: { kind: 'every', weeks: 4 } });
    // The page opens on the rule as it is now, not as it was when the block was made.
    const opened = await withStoredRetest(kbogesMethod, kbogesMethod.parse(block.recipe!.settings)) as ReturnType<typeof settings>;
    expect(opened.gripRetestWeeks).toBe(4);
    await tuneProgram(block.id, kbogesMethod, { ...opened, days: 4 });
    expect(await ruleOf('dead-hang')).toMatchObject({ hour: 7, when: { weeks: 4 } });
    await tuneProgram(block.id, kbogesMethod, { ...opened, grip: 'plank', gripRetestWeeks: 5 });
    expect(await ruleOf('dead-hang')).toBeUndefined();
    expect(await ruleOf('plank')).toMatchObject({ hour: 7, when: { weeks: 5 }, programId: block.id });
    await tuneProgram(block.id, kbogesMethod, { ...opened, grip: 'plank', gripRetestWeeks: 0 });
    expect(await listRetestRules()).toEqual([]);
  });
});

it('is one row of the settings, so a backup has it', async () => {
  await putRetestRule(plan('plank'));
  expect(real.sqlite.prepare('SELECT key FROM settings').all()).toEqual([{ key: RETEST_RULES_KEY }]);
});
