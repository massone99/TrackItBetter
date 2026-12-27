import { migrateDatabase } from '../../../../db/migrations';
import { seedCatalogIfEmpty } from '../../../../db/seed/import';
import { programSessionWorkoutName, type UserProgram } from '../../../../domain/userProgram';
import type { ResolvedPrescription } from '../../../../domain/programCycle';
import { withFirstTestsOnly } from '../../../../domain/newTest';
import { listExercises } from '../../../exercises/repository';
import { listRetestRules, putRetestRule } from '../../../retests/repository';
import { completeSet, finishWorkout, getActiveWorkout } from '../../../session/repository';
import { dueSession } from '../../dueNow';
import { loadDueContext } from '../../loadDue';
import { listMaxes, recordMaxTests, saveMaxes, sizeFromTest } from '../../maxes';
import { kbogesMethod, type KBogesSettings } from '../../methods/kboges';
import { createFromMethod, editedByHand, tuneProgram } from '../../methods/save';
import { loadReplacement, planReplacement, replaceFromHere, testIsOptional, type ReplaceChoice, type ReplaceTarget } from '../replaceFromHere';
import { startUserProgramSession } from '../../startUserSession';
import { duplicateUserProgram, getUserProgram, parsePrograms, saveUserProgram, updateUserProgram } from '../../userPrograms';

jest.mock('../../../../db/client', () => {
  const { createRealDatabase } = jest.requireActual('../../../../test/realDatabase');
  const real = createRealDatabase();
  return { db: real.db, initializeDatabase: jest.fn(async () => undefined), mockReal: real };
});
jest.mock('expo-crypto', () => ({ randomUUID: jest.requireActual('node:crypto').randomUUID }));
const { mockReal: real } = jest.requireMock('../../../../db/client');

const PIKE = 'pike-push-up';
const HARDER = 'elevated-pike-push-up';
const TEST = { to: HARDER, once: false, test: true } satisfies ReplaceChoice;
beforeAll(async () => {
  await migrateDatabase(real.expo);
  await seedCatalogIfEmpty(real.db);
  await createFromMethod(kbogesMethod, kbogesMethod.parse(null), 'en');
});
beforeEach(() => { real.sqlite.exec('DELETE FROM workout; DELETE FROM settings;'); });

const create = (lang: 'en' | 'it' = 'en') => createFromMethod(kbogesMethod, kbogesMethod.parse(null), lang);
const day = (program: UserProgram, name: string) => program.sessions.find((session) => session.name === name)!;
const find = (program: UserProgram, name: string, id = HARDER) => day(program, name).exercises.find((exercise) => exercise.exerciseId === id);
const context = async (program: UserProgram, name: string | null, more: Partial<ReplaceTarget> = {}) => (await loadReplacement({ programId: program.id, exerciseId: PIKE, sessionId: name ? day(program, name).id : null, ...more }))!;
const dueOf = async (program: UserProgram, name: string, id = HARDER): Promise<ResolvedPrescription> => dueSession(program, day(program, name), await loadDueContext([program])).exercises.find((exercise) => exercise.exerciseId === id)!;
const later = () => new Date(Date.now() + 60_000).toISOString();
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
/** Trains a workout: every set of `id` gets `reps`. */
const train = async (program: UserProgram, name: string, id: string | null = null, reps = 0) => {
  await startUserProgramSession(program, day(program, name));
  const active = (await getActiveWorkout())!;
  for (const exercise of active.exercises.filter((item) => item.exerciseId === id)) {
    await completeSet(exercise.sets[0].id, new Date(), { reps });
    await sizeFromTest(active.id, exercise.sets[0].id);
  }
  const during = (await getActiveWorkout())!;
  await finishWorkout(active.id);
  await recordMaxTests(active.id);
  return during;
};

describe('an exercise too easy in a K Boges block', () => {
  it('gives its place to a harder one, tested the first time, then sized from the new max', async () => {
    const before = await create();
    const from = await context(before, 'W2 · Day 1');
    expect(from.startsHere).toBe(true);
    const plan = planReplacement(from, TEST);
    const { program, workouts } = await replaceFromHere(from, TEST);
    const holding = before.sessions.filter((session) => !session.name.startsWith('W1') && session.exercises.some((exercise) => exercise.exerciseId === PIKE));
    expect(plan.workouts).toBe(holding.length);
    expect(workouts).toBe(holding.length);
    expect(plan.first?.session.name).toBe('W2 · Day 1');
    expect(program.sessions.filter((session) => session.exercises.some((exercise) => exercise.exerciseId === HARDER)).map((session) => session.name)).toEqual(holding.map((session) => session.name));
    // The week already trained keeps the old one.
    expect(day(program, 'W1 · Day 3')).toEqual(day(before, 'W1 · Day 3'));
    expect(editedByHand(program, kbogesMethod, await listExercises())).toBe(false);

    // An all-out set, then the two that follow a max test in this block.
    expect(await dueOf(program, 'W2 · Day 1')).toMatchObject({ test: true, sets: 3 });
    const during = await train(program, 'W2 · Day 1', HARDER, 12);
    expect(during.exercises.find((exercise) => exercise.exerciseId === HARDER)!.sets.map((set) => set.reps)).toEqual([12, 8, 8]);
    expect((await listMaxes()).get(HARDER)?.value).toBe(12);
    const next = holding[1].name;
    const was = find(before, next, PIKE)!;
    expect(was.fromMax?.kind).toBe('short');
    expect(await dueOf(program, next)).toMatchObject({ sets: was.sets, target: 12 - (was.fromMax as { by: number }).by, restSeconds: was.restSeconds });
    expect((await dueOf(program, next)).test).toBeUndefined();
  });

  it('tests also with a recent max, unless told not to', async () => {
    await saveMaxes(new Map([[HARDER, { value: 9, at: daysAgo(3) }]]));
    const program = await create();
    const from = await context(program, 'W2 · Day 1');
    expect(testIsOptional(from, HARDER)).toBe(true);
    expect(testIsOptional(from, 'pull-up')).toBe(false);
    const without = planReplacement(from, { ...TEST, test: false });
    expect(without.first?.exercise.fromMax).toBeTruthy();
    expect(without.first?.exercise.target).toBeLessThan(9);
    // The preview does not size the sets after the test from the old max.
    expect(planReplacement(from, TEST).first?.exercise).toMatchObject({ test: true, target: null });
    const { program: tested, undo } = await replaceFromHere(from, TEST);
    expect(await dueOf(tested, 'W2 · Day 1')).toMatchObject({ test: true });
    await undo();
    const { program: plain } = await replaceFromHere(from, { ...TEST, test: false });
    expect(await dueOf(plain, 'W2 · Day 1')).toMatchObject({ target: without.first!.exercise.target });
    expect((await dueOf(plain, 'W2 · Day 1')).test).toBeUndefined();
    expect(plain.recipe?.tests).toBeUndefined();
  });

  it('starts after the workout in progress or finished, whose log stays', async () => {
    const program = await create();
    await startUserProgramSession(program, day(program, 'W2 · Day 1'));
    const active = (await getActiveWorkout())!;
    const from = await context(program, 'W2 · Day 1', { workout: { id: active.id, startedAt: active.startedAt } });
    expect(from.startsHere).toBe(false);
    const { program: after } = await replaceFromHere(from, TEST);
    expect(day(after, 'W2 · Day 1')).toEqual(day(program, 'W2 · Day 1'));
    expect(planReplacement(from, TEST).first?.session.name).not.toBe('W2 · Day 1');
    expect((await getActiveWorkout())!.exercises.map((exercise) => exercise.exerciseId)).toEqual(active.exercises.map((exercise) => exercise.exerciseId));
  });

  it('leaves out workouts already trained, from the editor and from the maxes', async () => {
    const program = await create();
    for (const name of ['W1 · Day 1', 'W1 · Day 2', 'W1 · Day 3', 'W2 · Day 1']) await train(program, name);
    expect((await context(program, 'W2 · Day 1')).startsHere).toBe(false);
    const holding = (await context(program, null)).holding.map((session) => session.name);
    expect(holding).toEqual((await context(program, 'W1 · Day 1')).holding.map((session) => session.name));
    expect(holding.some((name) => name.startsWith('W1') || name === 'W2 · Day 1')).toBe(false);
  });

  it('moves the test to the next workout when the first is skipped', async () => {
    const program = await create();
    const { program: after } = await replaceFromHere(await context(program, 'W2 · Day 1'), TEST);
    const [first, second, third] = after.sessions.filter((session) => session.exercises.some((exercise) => exercise.exerciseId === HARDER)).map((session) => session.name);
    expect(first).toBe('W2 · Day 1');
    // Trained without doing the exercise: nothing was found.
    await train(after, first);
    await train(after, second, HARDER, 10);
    expect((await listMaxes()).get(HARDER)?.value).toBe(10);
    expect((await dueOf(after, third)).test).toBeUndefined();
  });

  it('shows the test only where the exercise comes up first', async () => {
    const program = await create();
    const { program: after } = await replaceFromHere(await context(program, 'W2 · Day 1'), TEST);
    const shown = withFirstTestsOnly(after, day(after, 'W2 · Day 1').id);
    expect(shown.sessions.filter((session) => session.exercises.some((exercise) => exercise.newTest)).map((session) => session.name)).toEqual(['W2 · Day 1']);
    expect(withFirstTestsOnly(program, null)).toBe(program);
  });

  it('has one test where a max test was planned already', async () => {
    const program = await create();
    const planned = program.sessions.find((session) => session.name.startsWith('W1') && session.exercises.some((exercise) => exercise.exerciseId === PIKE && exercise.perSet?.some((plan) => plan.test)))!;
    await saveMaxes(new Map([[HARDER, { value: 9, at: daysAgo(3) }]]));
    const { program: after } = await replaceFromHere(await context(program, planned.name), TEST);
    const due = await dueOf(after, planned.name);
    expect(due.perSet?.filter((plan) => plan.test)).toHaveLength(1);
    expect(due.test).toBe(true);
    expect(due.sets).toBe(find(program, planned.name, PIKE)!.perSet!.length);
  });

  it('from the first week: one test, where the exercise comes up first, with no effort target', async () => {
    const program = await create();
    const from = await context(program, null);
    expect(from.holding[0].name).toBe('W1 · Day 1');
    expect(find(program, 'W1 · Day 1', PIKE)?.rpe).toBeTruthy();
    const plan = planReplacement(from, TEST);
    expect(plan.first?.exercise).toMatchObject({ test: true, rpe: null, note: null });
    expect(plan.then?.exercise.perSet?.some((item) => item.test)).toBe(false);
    const { program: after } = await replaceFromHere(from, TEST);
    await train(after, 'W1 · Day 1', HARDER, 11);
    expect((await dueOf(after, 'W1 · Day 3')).test).toBeUndefined();
    // The last week tests every max again.
    const last = after.sessions.filter((session) => session.exercises.some((exercise) => exercise.exerciseId === HARDER)).pop()!;
    expect((await dueOf(after, last.name)).test).toBe(true);
  });

  it('changes only one workout when asked, also after tuning', async () => {
    const program = await create();
    const from = await context(program, 'W2 · Day 1');
    const { program: after, workouts } = await replaceFromHere(from, { ...TEST, once: true });
    expect(workouts).toBe(1);
    const settings = kbogesMethod.parse(after.recipe!.settings);
    expect(settings.exercises.push.map((slot) => slot.exercise)).toContain(PIKE);
    const tuned = (await tuneProgram(program.id, kbogesMethod, { ...settings, weeks: 6 }))!;
    expect(tuned.sessions.filter((session) => session.exercises.some((exercise) => exercise.exerciseId === HARDER)).map((session) => session.name)).toEqual(['W2 · Day 1']);
    expect(find(tuned, 'W2 · Day 1')?.newTest).toBeTruthy();
  });

  it('keeps the test when tuned, duplicated, and stored', async () => {
    const program = await create();
    const { program: after } = await replaceFromHere(await context(program, 'W2 · Day 1'), TEST);
    const settings = kbogesMethod.parse(after.recipe!.settings) as KBogesSettings;
    const tuned = (await tuneProgram(program.id, kbogesMethod, { ...settings, maxSets: 5 }))!;
    expect(await dueOf(tuned, 'W2 · Day 1')).toMatchObject({ test: true, sets: 3 });
    const copy = (await duplicateUserProgram(program.id, 'Copy'))!;
    expect(await dueOf(copy, 'W2 · Day 1')).toMatchObject({ test: true, sets: 3 });
    expect(editedByHand(copy, kbogesMethod, await listExercises())).toBe(false);
    // As a backup carries it.
    const [read] = parsePrograms(JSON.parse(JSON.stringify([tuned])) as unknown[]);
    expect(read.recipe).toEqual(tuned.recipe);
    expect(find(read, 'W2 · Day 1')).toEqual(find(tuned, 'W2 · Day 1'));
  });

  it('changes only the exercise in a workout edited by hand, with the test', async () => {
    const program = await create();
    const edited = (await updateUserProgram(program.id, (current) => ({ sessions: current.sessions.map((session) => (session.name === 'W2 · Day 1'
      ? { ...session, exercises: session.exercises.map((exercise) => (exercise.exerciseId === PIKE ? { ...exercise, sets: 6, note: 'feet up', tempo: '30X0' } : exercise)) } : session)) })))!;
    const { program: after } = await replaceFromHere(await context(edited, 'W2 · Day 1'), TEST);
    expect(find(after, 'W2 · Day 1')).toMatchObject({ sets: 6, note: null });
    expect(find(after, 'W2 · Day 1')?.tempo).toBeUndefined();
    expect(await dueOf(after, 'W2 · Day 1')).toMatchObject({ test: true, sets: 3 });
  });

  it('is undone whole, with the reminder', async () => {
    const program = await create();
    const rule = { exerciseId: PIKE, when: { kind: 'every' as const, weeks: 3 }, hour: 18, minute: 0, notify: true, programId: program.id, since: daysAgo(1), postponed: null, skippedAt: null };
    await putRetestRule(rule);
    const { undo } = await replaceFromHere(await context(program, 'W2 · Day 1'), TEST);
    expect((await listRetestRules()).filter((item) => [PIKE, HARDER].includes(item.exerciseId)).map((item) => item.exerciseId)).toEqual([HARDER]);
    await undo();
    expect((await listRetestRules()).filter((item) => [PIKE, HARDER].includes(item.exerciseId))).toEqual([rule]);
    const back = (await getUserProgram(program.id))!;
    expect(back.sessions).toEqual(program.sessions);
    expect(back.recipe).toEqual(program.recipe);
  });

  it('works in Italian, with a hold, and says when it is there twice', async () => {
    const program = await create('it');
    const name = program.sessions.find((session) => !/^\S+1 /.test(session.name) && session.exercises.some((exercise) => exercise.exerciseId === PIKE))!.name;
    const from = await context(program, name);
    const { program: after, undo } = await replaceFromHere(from, { ...TEST, to: 'plank' });
    await saveMaxes(new Map([['plank', { value: 60, at: later() }]]));
    const second = after.sessions.filter((session) => session.exercises.some((exercise) => exercise.exerciseId === 'plank'))[1].name;
    expect((await dueOf(after, second, 'plank')).target).toBeLessThan(60);
    await undo();
    expect(planReplacement(from, { ...TEST, to: 'ring-dip' }).twice).toBe(true);
  });
});

describe('other programs', () => {
  const plain = (layout: 'weeks' | 'sequence') => saveUserProgram({
    name: 'Mine', layout,
    ...(layout === 'weeks' ? { groups: [{ id: 'g', name: 'Week 1', kind: 'ordered' as const }] } : {}),
    sessions: ['A', 'B', 'C'].map((name) => ({ id: name, name, ...(layout === 'weeks' ? { groupId: 'g' } : {}), exercises: [{ id: `${name}1`, exerciseId: PIKE, sets: 3, target: 10 }] })),
  });

  it('by weeks: from here on, one all-out set in place of the first', async () => {
    const program = await plain('weeks');
    const { program: after, workouts } = await replaceFromHere(await context(program, 'B'), TEST);
    expect(workouts).toBe(2);
    expect(await dueOf(after, 'B')).toMatchObject({ test: true, sets: 3, setTargets: [null, 10, 10] });
    const during = await train(after, 'B', HARDER, 7);
    expect(during.exercises[0].sets).toHaveLength(3);
    expect((await listMaxes()).get(HARDER)?.value).toBe(7);
    expect(await dueOf(after, 'C')).toMatchObject({ sets: 3, target: 10 });
    expect(find(after, 'A', PIKE)).toBeTruthy();
  });

  it('without weeks: in every workout, the test in the first to come', async () => {
    const program = await plain('sequence');
    await train(program, 'A');
    const from = await context(program, null);
    expect(from.holding.map((session) => session.name)).toEqual(['B', 'C', 'A']);
    expect((await context(program, 'A', { workout: { id: 'x', startedAt: new Date() } })).holding.map((session) => session.name)).toEqual(['B', 'C', 'A']);
    const { workouts, program: after } = await replaceFromHere(from, TEST);
    expect(workouts).toBe(3);
    expect(programSessionWorkoutName(after, after.sessions[0])).toBe('Mine · A');
  });
});
