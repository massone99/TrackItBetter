import { migrateDatabase } from '../../../db/migrations';
import { seedCatalogIfEmpty } from '../../../db/seed/import';
import { goalToChange } from '../../../domain/tagGoals';
import { dateKey } from '../../../shared/utils/date';
import { transferExerciseHistory } from '../../exercises/lifecycle';
import { addWeeklyGoalsFromDaily, getExerciseGoals, goalsOf } from '../repository';

jest.mock('../../../db/client', () => {
  const { createRealDatabase } = jest.requireActual('../../../test/realDatabase');
  const real = createRealDatabase();
  return { db: real.db, initializeDatabase: jest.fn(async () => undefined), mockReal: real };
});
jest.mock('expo-crypto', () => ({ randomUUID: jest.requireActual('node:crypto').randomUUID }));
const { mockReal: real } = jest.requireMock('../../../db/client');

const day = goalsOf('day');
const week = goalsOf('week');
const now = new Date();
const today = dateKey(now);
const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12);
const pullUp = { scope: 'exercise', key: 'pull-up', measure: 'reps', target: 30 } as const;

beforeAll(async () => {
  await migrateDatabase(real.expo);
  await seedCatalogIfEmpty(real.db);
});
beforeEach(async () => {
  for (const store of [day, week]) for (const goal of await store.list()) await store.remove(goal.id);
});

describe('daily goals for today only', () => {
  it('replace the every-day goal today and are gone tomorrow, on the pages and in a workout', async () => {
    const every = await day.put(pullUp);
    await day.apply(goalToChange({ ...pullUp, target: 50 }, today, [every], every));
    const snapshot = await day.snapshot(now);
    expect(snapshot.progress.map((item) => [item.goal.target, item.goal.onDate, item.goal.label])).toEqual([[50, today, 'Pull-up']]);
    expect(snapshot.goals.map((goal) => goal.target)).toEqual([30, 50]);
    expect((await getExerciseGoals(['pull-up'], now)).get('pull-up')!.day!.goal.target).toBe(50);
    expect((await day.snapshot(tomorrow)).progress.map((item) => item.goal.id)).toEqual([every.id]);
    expect((await getExerciseGoals(['pull-up'], tomorrow)).get('pull-up')!.day!.goal.target).toBe(30);
  });

  it('become every-day goals when edited so', async () => {
    const every = await day.put(pullUp);
    const once = await day.put({ ...pullUp, target: 50, onDate: today });
    await day.apply(goalToChange({ ...pullUp, target: 45 }, undefined, await day.list(), once));
    expect(await day.list()).toEqual([{ ...every, target: 45 }]);
  });

  it('keep their day when deleted and undone, or duplicated', async () => {
    const once = await day.put({ ...pullUp, onDate: today });
    const removed = (await day.remove(once.id))!;
    expect(await day.list()).toEqual([]);
    await day.restore(removed.goal, removed.index);
    expect(await day.list()).toEqual([once]);
    expect(await day.duplicate(once.id)).toMatchObject({ onDate: today });
  });

  it('do not move or lose the goals that are not on screen when the list is reordered', async () => {
    const every = await day.put(pullUp);
    const past = await day.put({ ...pullUp, onDate: '2026-01-05' });
    const a = await day.put({ scope: 'category', key: 'push', measure: 'reps', target: 10 });
    const once = await day.put({ ...pullUp, target: 50, onDate: today });
    await day.reorder([once.id, a.id]);
    expect((await day.list()).map((goal) => goal.id)).toEqual([every.id, past.id, once.id, a.id]);
  });

  it('follow an exercise merged into another, unless it has a goal for the same days', async () => {
    await day.put({ ...pullUp, key: 'dead-hang', measure: 'minutes', target: 30 });
    await day.put({ ...pullUp, key: 'dead-hang', measure: 'minutes', target: 60, onDate: today });
    await day.put({ ...pullUp, key: 'plank', measure: 'minutes', target: 90 });
    await transferExerciseHistory('dead-hang', 'plank', { deleteSource: true });
    expect((await day.list()).map((goal) => [goal.key, goal.target, goal.onDate])).toEqual([['plank', 60, today], ['plank', 90, undefined]]);
  });

  it('are not turned into weekly goals', async () => {
    await day.put({ ...pullUp, onDate: today });
    expect((await addWeeklyGoalsFromDaily(7)).add).toEqual([]);
    expect(await week.list()).toEqual([]);
    await expect(week.put({ ...pullUp, onDate: today })).rejects.toThrow(RangeError);
  });
});
