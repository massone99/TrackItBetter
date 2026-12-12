import { migrateDatabase } from '../../../db/migrations';
import { seedCatalogIfEmpty } from '../../../db/seed/import';
import { analyzeVbtTrack, defaultConfigForExercise } from '../../../domain/vbt';
import { generateSyntheticTrack } from '../../../domain/vbt/eval/syntheticGenerator';
import {
  deleteCalibrationPreset,
  deleteVbtSession,
  getVbtBadgesForSetIds,
  getVbtExerciseConfig,
  getVbtLoadVelocityPoints,
  getVbtSession,
  listCalibrationPresets,
  listVbtSessions,
  recomputeStoredVbtSession,
  saveCalibrationPreset,
  saveVbtExerciseConfig,
  saveVbtSession,
} from '../repository';
import { addExerciseToWorkout, getActiveWorkout, startWorkout } from '../../session/repository';

jest.mock('../../../db/client', () => {
  const { createRealDatabase } = jest.requireActual('../../../test/realDatabase');
  const real = createRealDatabase();
  return { db: real.db, initializeDatabase: jest.fn(async () => undefined), mockReal: real };
});
jest.mock('expo-crypto', () => ({ randomUUID: jest.requireActual('node:crypto').randomUUID }));
jest.mock('expo-file-system', () => {
  const contents = new Map<string, string>();
  class MockFile {
    name: string;
    constructor(_parent: unknown, fileName?: string) {
      this.name = fileName ?? String(_parent).split('/').pop() ?? '';
    }
    get uri() { return `file:///vbt/${this.name}`; }
    get exists() { return contents.has(this.name); }
    create() { contents.set(this.name, contents.get(this.name) ?? ''); }
    write(text: string) { contents.set(this.name, text); }
    async text() { return contents.get(this.name) ?? ''; }
    copy(dest: MockFile) { contents.set(dest.name, contents.get(this.name) ?? ''); }
    delete() { contents.delete(this.name); }
  }
  class MockDirectory {
    get exists() { return true; }
    create() {}
  }
  return { Paths: { document: 'documents' }, File: MockFile, Directory: MockDirectory };
});

const { mockReal: real } = jest.requireMock('../../../db/client');

beforeAll(async () => {
  await migrateDatabase(real.expo);
  await seedCatalogIfEmpty(real.db);
});

describe('VBT repository & schema v26', () => {
  it('provides seeded defaults and saves user-tuned exercise config overrides', async () => {
    const pullUp = await getVbtExerciseConfig('pull-up');
    expect(pullUp.enabled).toBe(true);
    expect(pullUp.archetype).toBe('pull_up');

    await saveVbtExerciseConfig('pull-up', { ...pullUp, enabled: true, velocityLossThresholdPct: 15 });
    const updated = await getVbtExerciseConfig('pull-up');
    expect(updated.velocityLossThresholdPct).toBe(15);
  });

  it('saves, lists, and deletes calibration presets', async () => {
    const id = await saveCalibrationPreset({
      name: 'Garage Pull-up Bar',
      exerciseId: 'pull-up',
      mode: 'two_point',
      pixelsPerMeter: 410,
      referenceLengthMm: 1000,
      p1X: 0.2,
      p1Y: 0.2,
      p2X: 0.2,
      p2Y: 0.5,
      validity: 'valid_metric',
    });
    const list = await listCalibrationPresets('pull-up');
    expect(list.some((p) => p.id === id && p.name === 'Garage Pull-up Bar')).toBe(true);
    await deleteCalibrationPreset(id);
    expect((await listCalibrationPresets('pull-up')).some((p) => p.id === id)).toBe(false);
  });

  it('persists sessions + reps, computes set badges & load-velocity points, recomputes manual boundaries, and deletes cleanly', async () => {
    const workoutId = await startWorkout('VBT Test');
    const entryId = await addExerciseToWorkout(workoutId, 'weighted-pull-up');
    const active = await getActiveWorkout();
    const setId = active!.exercises.find((e) => e.entryId === entryId)!.sets[0].id;

    const { rawTrack, pixelsPerMeter } = generateSyntheticTrack(
      {
        id: 'repo_test',
        archetype: 'pull_up',
        fps: 60,
        reps: [
          { classification: 'strict_full_rom', displacementM: 0.55, concentricSec: 0.9, topPauseSec: 0.15, eccentricSec: 1.2, bottomPauseSec: 0.8, profile: 'sinusoid' },
          { classification: 'strict_full_rom', displacementM: 0.55, concentricSec: 1.15, topPauseSec: 0.15, eccentricSec: 1.3, bottomPauseSec: 0.8, profile: 'sinusoid' },
        ],
      },
      101,
    );

    const calib = {
      mode: 'two_point' as const,
      frameWidth: rawTrack.width,
      frameHeight: rawTrack.height,
      p1: { xNorm: 0.2, yNorm: 0.2 },
      p2: { xNorm: 0.2, yNorm: 0.2 + pixelsPerMeter / rawTrack.height },
      knownLengthMm: 1000,
    };
    const config = defaultConfigForExercise('weighted-pull-up');
    const analysis = analyzeVbtTrack(rawTrack, calib, config);

    const sessionId = await saveVbtSession({
      exerciseId: 'weighted-pull-up',
      setId,
      workoutId,
      externalLoadKg: 15,
      bodyweightKg: 75,
      netLoadKg: 90,
      rawTrack,
      analysis,
    });

    const loaded = await getVbtSession(sessionId);
    expect(loaded).not.toBeNull();
    expect(loaded!.reps.length).toBe(2);
    expect(loaded!.strictRepCount).toBe(2);

    const badges = await getVbtBadgesForSetIds([setId]);
    expect(badges.get(setId)?.strictReps).toBe(2);

    const lv = await getVbtLoadVelocityPoints('weighted-pull-up');
    expect(lv).toHaveLength(1);
    expect(lv[0].netLoadKg).toBe(90);

    const recomputed = await recomputeStoredVbtSession(sessionId, calib, config, [
      {
        repIndex: 1,
        concentricStartMs: loaded!.reps[0].concentricStartMs,
        concentricEndMs: loaded!.reps[0].concentricEndMs,
        eccentricStartMs: loaded!.reps[0].eccentricStartMs,
        eccentricEndMs: loaded!.reps[0].eccentricEndMs,
      },
    ]);
    expect(recomputed?.reps).toHaveLength(1);
    expect((await getVbtSession(sessionId))?.reps).toHaveLength(1);

    await deleteVbtSession(sessionId);
    expect(await listVbtSessions({ exerciseId: 'weighted-pull-up' })).toHaveLength(0);
  });
});
