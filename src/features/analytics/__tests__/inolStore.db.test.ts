import { migrateDatabase } from '../../../db/migrations';
import { seedCatalogIfEmpty } from '../../../db/seed/import';
import { DEFAULT_INOL_SETTINGS } from '../../../domain/inol';
import { loadWeeklyInolDashboard, writeDailyRmOverride, writeInolSettings } from '../inolStore';

jest.mock('../../../db/client', () => {
  const { createRealDatabase } = jest.requireActual('../../../test/realDatabase');
  const real = createRealDatabase();
  return { db: real.db, initializeDatabase: jest.fn(async () => undefined), mockReal: real };
});

it('sums completed ramps and work by week and refreshes the cutoff and crossing eligibility', async () => {
  const { mockReal: real } = jest.requireMock('../../../db/client');
  await migrateDatabase(real.expo);
  await seedCatalogIfEmpty(real.db);
  real.sqlite.exec("UPDATE exercise SET leverage_factor = NULL WHERE id = 'push-up'");
  const now = Date.now() - 10000;
  for (const [i, reps] of [15, 12, 10].entries()) {
    const at = now - i * 86400000;
    real.sqlite.exec(`
      INSERT INTO workout (id, name, started_at, ended_at, bodyweight_kg) VALUES ('w${i}', 'A', ${at}, ${at + 5000}, 75);
      INSERT INTO exercise_entry (id, workout_id, exercise_id, "order") VALUES ('e${i}', 'w${i}', 'push-up', 1);
      INSERT INTO training_set (id, entry_id, set_index, kind, reps, added_load_kg, side, completed_at) VALUES
        ('s${i}', 'e${i}', 1, '${i === 0 ? 'warmup' : 'working'}', ${reps}, 80, 'both', ${at}),
        ('p${i}', 'e${i}', 2, 'working', 9, 95, 'both', NULL);
    `);
    await writeDailyRmOverride('w' + i, 'push-up', 100);
  }
  expect((await loadWeeklyInolDashboard()).groups).toHaveLength(0);
  const settings = {
    ...DEFAULT_INOL_SETTINGS, bigLiftIds: ['push-up'], global1RmOverridesKg: { 'push-up': 100 },
    budgetGroups: { 'push-up': 'Chest' }, crossingModes: { 'custom:chest': 'different_planes' as const },
  };
  await writeInolSettings(settings);
  const report = await loadWeeklyInolDashboard();
  expect(report.totalWeeklyDaily).toBe(1.85);
  expect(report.groups[0].sessions.map((s) => s.inolDaily)).toEqual([0.75, 0.6, 0.5]);
  expect(report.groups[0].budget.effectiveCap).toBe(2);
  real.sqlite.exec("UPDATE training_set SET added_load_kg = 71 WHERE kind = 'warmup'");
  expect((await loadWeeklyInolDashboard()).totalWeeklyDaily).toBeCloseTo(1.62, 2);
  await writeInolSettings({ ...settings, cutoffPct: 72 });
  expect((await loadWeeklyInolDashboard()).totalWeeklyDaily).toBe(1.1);

  real.sqlite.exec(`
    INSERT INTO exercise_entry (id, workout_id, exercise_id, "order") VALUES
      ('hold', 'w1', 'tuck-planche', 2), ('pull', 'w1', 'pull-up', 3);
    INSERT INTO training_set (id, entry_id, set_index, kind, reps, duration_sec, added_load_kg, side, completed_at) VALUES
      ('hold1', 'hold', 1, 'working', NULL, 10, 0, 'both', ${now}),
      ('pull1', 'pull', 1, 'working', 3, NULL, 80, 'both', ${now});
    UPDATE exercise SET leverage_factor = NULL WHERE id = 'pull-up';
  `);
  await writeDailyRmOverride('w1', 'pull-up', 100);
  await writeInolSettings({
    ...settings,
    bigLiftIds: ['push-up', 'pull-up', 'tuck-planche'],
    budgetGroups: { 'push-up': 'Chest', 'pull-up': 'Chest', 'tuck-planche': 'Chest' },
    crossingModes: { 'custom:chest': 'partial_rom_triad' },
  });
  const triad = await loadWeeklyInolDashboard();
  expect(triad.groups).toHaveLength(1);
  expect(triad.groups[0].budget.effectiveCap).toBe(2.2);
  expect(triad.groups[0].sessions[1].inolDaily).toBe(0.75);
});
