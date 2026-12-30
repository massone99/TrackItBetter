import { dailyRepsProgress, repsToAdd, type DailyRepsGroup } from '../dailyReps';
import type { SessionSet } from '../repository';

jest.mock('../../../db/client', () => ({ db: {}, initializeDatabase: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));

const group: DailyRepsGroup = { mark: 'legs', target: 40, entries: [{ id: 'a', exerciseId: 'pistol', reps: 10 }], given: [10] };
const set = (id: string, change: Partial<SessionSet>) => ({ id, index: 1, kind: 'working', reps: 10, side: 'both', pairId: null, completedAt: null, addedLoadKg: 0, ...change }) as SessionSet;
const done = new Date();

it('counts working sets done, a pair once, and leaves warm-ups and other exercises out', () => {
  const sets = [set('w', { kind: 'warmup', completedAt: done }), set('l', { side: 'left', pairId: 'p', completedAt: done }), set('r', { side: 'right', pairId: 'p', completedAt: done }), set('l2', { index: 2, side: 'left', pairId: 'q' }), set('r2', { index: 2, side: 'right', pairId: 'q' })];
  const progress = dailyRepsProgress(group, [{ entryId: 'a', exerciseId: 'pistol', metric: 'reps', sets }, { entryId: 'b', exerciseId: 'squat', metric: 'reps', sets: [set('x', { completedAt: done })] }]);
  expect(progress).toEqual({ done: 10, target: 40, left: 30, reached: false, open: 1 });
});

it('adds at most a full set, or the longest set of one that took the place of another', () => {
  const sets = [set('s', { reps: 7 })];
  expect(repsToAdd(group, { entryId: 'a', exerciseId: 'pistol', sets }, 30)).toBe(10);
  expect(repsToAdd(group, { entryId: 'a', exerciseId: 'pistol', sets }, 4)).toBe(4);
  expect(repsToAdd(group, { entryId: 'a', exerciseId: 'squat', sets }, 30)).toBe(7);
  expect(repsToAdd(group, { entryId: 'a', exerciseId: 'squat', sets: [] }, 30)).toBe(30);
});

it('does not take the seconds of a hold for reps', () => {
  expect(dailyRepsProgress(group, [{ entryId: 'a', exerciseId: 'lever', metric: 'time', sets: [set('h', { reps: null, durationSec: 45, completedAt: done })] }])).toMatchObject({ done: 0, reached: false });
});
