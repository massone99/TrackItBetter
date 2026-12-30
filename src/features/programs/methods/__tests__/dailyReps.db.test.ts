import { migrateDatabase } from '../../../../db/migrations';
import { seedCatalogIfEmpty } from '../../../../db/seed/import';
import { programSessionWorkoutName, type UserProgram } from '../../../../domain/userProgram';
import { listExercises } from '../../../exercises/repository';
import { addDailySet, dailyRepsProgress, fitLastDailySet, readDailyReps } from '../../../session/dailyReps';
import { completeSet, getActiveWorkout, updateSet } from '../../../session/repository';
import { dueSession } from '../../dueNow';
import { loadDueContext } from '../../loadDue';
import { saveMaxes } from '../../maxes';
import { startUserProgramSession } from '../../startUserSession';
import { getUserProgram, updateUserProgram } from '../../userPrograms';
import { dailyRaise, dailyWeeks, GROUPS, kbogesMethod, type KBogesSettings } from '../kboges';
import { createFromMethod, editedByHand, tuneProgram, writesOver } from '../save';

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
  real.sqlite.prepare("DELETE FROM settings WHERE key LIKE '%max%' OR key LIKE 'user_weekly%' OR key LIKE 'daily_reps%'").run();
});

const settingsOf = (program: UserProgram) => kbogesMethod.parse(program.recipe!.settings) as KBogesSettings;
const on = (settings: KBogesSettings, targets: Partial<Record<(typeof GROUPS)[number], number | null>>): KBogesSettings => ({
  ...settings, dailyReps: Object.fromEntries(GROUPS.map((group) => [group, group in targets ? { on: true, target: targets[group]! } : { on: false, target: null }])) as KBogesSettings['dailyReps'],
});
const block = async () => (await getUserProgram((await createFromMethod(kbogesMethod, kbogesMethod.parse(null), 'en')).id))!;
const MAXES = { push: [20, 16, 12], pull: [10, 16, 25], legs: [20, 24, 30] };
const giveMaxes = (settings: KBogesSettings) => saveMaxes(new Map(GROUPS.flatMap((group) => settings.exercises[group].map((slot, index) => [slot.exercise, { value: MAXES[group][index] }] as const))));
const total = (exercises: ReturnType<typeof dueSession>['exercises'], mark: string) => exercises.filter((exercise) => exercise.dailyReps?.mark === mark)
  .flatMap((exercise) => (exercise as { setTargets?: number[] }).setTargets ?? Array.from({ length: exercise.sets }, () => exercise.target)).reduce<number>((sum, value) => sum + (value ?? 0), 0);
const trainingWeeks = (program: UserProgram) => (program.groups ?? []).slice(1, -1).map((group) => group.id);

describe('daily rep targets on a block already going', () => {
  it('changes only the training weeks, keeps ids and hand-made changes, and goes back off', async () => {
    const program = await block();
    // Changed by hand: a note, and one more set.
    const edited = (await updateUserProgram(program.id, (current) => ({ sessions: current.sessions.map((session, index) => (index === 4 ? { ...session, exercises: session.exercises.map((exercise, place) => (place === 0 ? { ...exercise, sets: 5, note: 'mine' } : exercise)) } : session)) })))!;
    const library = await listExercises();
    expect(editedByHand(edited, kbogesMethod, library)).toBe(true);
    const next = on(settingsOf(edited), { pull: 40, push: null });
    expect(writesOver(edited, kbogesMethod, next, library)).toBe(false);
    expect(writesOver(edited, kbogesMethod, { ...next, days: 4 }, library)).toBe(true);
    const saved = (await tuneProgram(edited.id, kbogesMethod, next))!;
    const strip = (item: UserProgram) => item.sessions.map((session) => ({ ...session, exercises: session.exercises.map(({ dailyReps: _, ...exercise }) => exercise) }));
    expect(strip(saved)).toEqual(strip(edited));
    const weeks = new Set(trainingWeeks(saved));
    for (const session of saved.sessions) {
      const marks = new Set(session.exercises.flatMap((exercise) => (exercise.dailyReps ? [exercise.dailyReps.mark] : [])));
      expect([...marks].sort()).toEqual(weeks.has(session.groupId!) ? ['pull', 'push'] : []);
    }
    expect((await getUserProgram(saved.id))!.sessions).toEqual(saved.sessions);
    const off = (await tuneProgram(saved.id, kbogesMethod, on(settingsOf(saved), {})))!;
    expect(off.sessions).toEqual(edited.sessions);
  });

  it('follows an exercise replaced by hand, and leaves alone what was turned off by hand', async () => {
    const program = await block();
    const [first, second] = program.sessions.filter((session) => session.groupId === trainingWeeks(program)[0]);
    const on40 = (await tuneProgram(program.id, kbogesMethod, on(settingsOf(program), { pull: 40 })))!;
    const pulls = (item: UserProgram, id: string) => item.sessions.find((session) => session.id === id)!.exercises.filter((exercise) => exercise.dailyReps?.mark === 'pull');
    const [old] = pulls(on40, first.id);
    await updateUserProgram(program.id, (current) => ({ sessions: current.sessions.map((session) => (session.id === first.id
      ? { ...session, exercises: session.exercises.map((exercise) => (exercise.id === old.id ? { ...exercise, exerciseId: 'inverted-row' } : exercise)) }
      : session.id === second.id ? { ...session, exercises: session.exercises.map((exercise) => ({ ...exercise, dailyReps: null })) } : session)) }));
    const withPush = (await tuneProgram(program.id, kbogesMethod, on(settingsOf(program), { pull: 40, push: 50 })))!;
    expect(pulls(withPush, second.id)).toEqual([]);
    const higher = (await tuneProgram(program.id, kbogesMethod, on(settingsOf(program), { pull: 45, push: 50 })))!;
    expect(pulls(higher, first.id).map((exercise) => [exercise.exerciseId === 'inverted-row', exercise.dailyReps!.target])).toEqual([[true, 45], [false, 45]]);
  });

  it('reaches the target in every workout of the training weeks, the same as its settings show', async () => {
    const program = await block();
    await giveMaxes(settingsOf(program));
    const settings = on(settingsOf(program), { push: null, pull: 40, legs: null });
    const saved = (await tuneProgram(program.id, kbogesMethod, settings))!;
    const due = await loadDueContext([saved]);
    const maxOf = (id: string) => due.maxes.get(id)?.value;
    for (const group of GROUPS) {
      const { weeks, missing } = dailyWeeks(settings, group, maxOf, due.metricOf);
      expect(missing).toEqual([]);
      trainingWeeks(saved).forEach((id, week) => {
        const totals = saved.sessions.filter((session) => session.groupId === id).map((session) => total(dueSession(saved, session, due).exercises, group)).filter((value) => value > 0);
        expect(totals.length).toBe(weeks[week]!.days.length);
        for (const value of totals) expect(value).toBe(weeks[week]!.target);
        if (group === 'pull') expect(weeks[week]!.target).toBe(40);
      });
    }
  });

  it('says when it is time to add reps, and not before', async () => {
    const settings = on(kbogesMethod.parse(null) as KBogesSettings, { pull: 40 });
    const maxOf = (values: number[]) => (id: string) => values[settings.exercises.pull.findIndex((slot) => slot.exercise === id)];
    const metricOf = () => 'reps';
    const own = dailyWeeks(on(settings, { pull: null }), 'pull', maxOf([10, 16, 25]), metricOf).weeks[0]!.target;
    expect(dailyRaise(on(settings, { pull: null }), 'pull', maxOf([30, 30, 30]), metricOf)).toBeNull();
    expect(dailyRaise(on(settings, { pull: own + 60 }), 'pull', maxOf([10, 16, 25]), metricOf)).toBeNull();
    expect(dailyRaise(settings, 'pull', maxOf([30, 32, 40]), metricOf)).toBeGreaterThan(40);
    // The number just worked out is not asked to change at once.
    expect(dailyRaise(on(settings, { pull: own }), 'pull', maxOf([10, 16, 25]), metricOf)).toBeNull();
    const low = on(settings, { pull: 15 });
    const raise = dailyRaise(low, 'pull', maxOf([5, 6, 8]), metricOf)!;
    expect(raise).toBeGreaterThan(15);
    expect(dailyRaise(on(settings, { pull: raise }), 'pull', maxOf([5, 6, 8]), metricOf)).toBeNull();
  });
});

describe('a workout with a daily target', () => {
  const start = async (targets: Parameters<typeof on>[1]) => {
    const program = await block();
    await giveMaxes(settingsOf(program));
    const saved = (await tuneProgram(program.id, kbogesMethod, on(settingsOf(program), targets)))!;
    const session = saved.sessions.find((item) => item.groupId === trainingWeeks(saved)[0])!;
    const id = await startUserProgramSession(saved, session);
    expect((await getActiveWorkout(id))!.name).toBe(programSessionWorkoutName(saved, session));
    const [group] = await readDailyReps(id);
    const load = async () => (await getActiveWorkout(id))!.exercises;
    const mine = async () => (await load()).filter((exercise) => group.entries.some((entry) => entry.id === exercise.entryId));
    return { id, group, load, mine };
  };
  const done = async (id: string, setId: string, reps?: number) => {
    if (reps !== undefined) await updateSet(setId, 'reps', reps);
    await completeSet(setId);
    return fitLastDailySet(id, setId);
  };

  it('gives the last set what is missing, up to a full set, and one more when that is not enough', async () => {
    const { id, group, load, mine } = await start({ pull: 40 });
    const sets = (await mine()).flatMap((exercise) => exercise.sets);
    expect(sets.reduce((sum, set) => sum + set.reps!, 0)).toBe(40);
    // Every set two reps short but the last.
    for (const set of sets.slice(0, -1)) await done(id, set.id, Math.max(1, set.reps! - 2));
    const progress = dailyRepsProgress(group, await load());
    const last = (await mine()).flatMap((exercise) => exercise.sets).at(-1)!;
    const full = group.entries.at(-1)!.reps;
    expect(progress.open).toBe(1);
    expect(last.reps).toBe(Math.min(progress.left, full));
    await done(id, last.id);
    const after = dailyRepsProgress(group, await load());
    expect(after.reached).toBe(false);
    const reps = await addDailySet(id, group, group.entries.at(-1)!.id);
    expect(reps).toBe(Math.min(after.left, full));
    expect((await mine()).flatMap((exercise) => exercise.sets).at(-1)).toMatchObject({ reps, completedAt: null });
  });

  it('leaves a number typed in the last set, and follows a correction of a done one', async () => {
    const { id, mine } = await start({ pull: 40 });
    const sets = (await mine()).flatMap((exercise) => exercise.sets);
    const last = sets.at(-1)!;
    const lastReps = async () => (await mine()).flatMap((exercise) => exercise.sets).at(-1)!.reps;
    for (const set of sets.slice(0, -1)) await done(id, set.id);
    await updateSet(sets[0].id, 'reps', sets[0].reps! + 1);
    await fitLastDailySet(id, sets[0].id);
    expect(await lastReps()).toBe(last.reps! - 1);
    await updateSet(last.id, 'reps', 50);
    await updateSet(sets[0].id, 'reps', sets[0].reps!);
    expect(await fitLastDailySet(id, sets[0].id)).toBe(false);
    expect(await lastReps()).toBe(50);
  });

  it('is only of its own workout', async () => {
    const { group } = await start({ pull: 40 });
    expect(group.mark).toBe('pull');
    expect(await readDailyReps('another')).toEqual([]);
  });
});
