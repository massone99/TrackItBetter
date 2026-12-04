import { migrateDatabase } from '../../../db/migrations';
import {
  deleteDailyStatus,
  getPerfTestConfig,
  getPhysicalStatusAnalysis,
  getStatusByDate,
  listRecentStatus,
  savePerfTestConfig,
  upsertDailyStatus,
} from '../repository';

jest.mock('../../../db/client', () => {
  const { createRealDatabase } = jest.requireActual('../../../test/realDatabase');
  const real = createRealDatabase();
  return { db: real.db, initializeDatabase: jest.fn(async () => undefined), mockReal: real };
});
jest.mock('expo-crypto', () => ({ randomUUID: jest.requireActual('node:crypto').randomUUID }));
const { mockReal: real } = jest.requireMock('../../../db/client');

beforeAll(async () => {
  await migrateDatabase(real.expo);
});

describe('status repository', () => {
  it('upserts, updates, lists, and deletes daily physical status entries', async () => {
    const now = new Date(2026, 11, 4, 9, 0, 0);
    const created = await upsertDailyStatus({
      dateKey: '2026-12-04',
      recordedAt: now,
      sleepHours: 7.5,
      energy: 4,
      hrvMs: 65,
      regionalSoreness: { shoulders: 1 },
      note: 'Felt solid',
    });

    expect(created.sleepHours).toBe(7.5);
    expect(created.regionalSoreness).toEqual({ shoulders: 1 });

    const updated = await upsertDailyStatus({
      dateKey: '2026-12-04',
      recordedAt: now,
      sleepHours: 8,
      energy: 5,
      hrvMs: 70,
      regionalSoreness: { shoulders: 0 },
    });
    expect(updated.id).toBe(created.id);
    expect(updated.sleepHours).toBe(8);

    const fetched = await getStatusByDate('2026-12-04');
    expect(fetched?.energy).toBe(5);

    const recent = await listRecentStatus(10, now);
    expect(recent).toHaveLength(1);

    await savePerfTestConfig({ name: 'Grip', unit: 'kg' });
    expect(await getPerfTestConfig()).toEqual({ name: 'Grip', unit: 'kg' });

    const analysis = await getPhysicalStatusAnalysis(now);
    expect(analysis.todayEntry?.dateKey).toBe('2026-12-04');
    expect(analysis.verdict).toBe('ready');

    await deleteDailyStatus('2026-12-04');
    expect(await getStatusByDate('2026-12-04')).toBeNull();
  });
});
