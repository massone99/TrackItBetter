import { migrateDatabase } from '../../../db/migrations';
import { seedCatalogIfEmpty } from '../../../db/seed/import';
import { analyzeVbtTrack, defaultConfigForExercise } from '../../../domain/vbt';
import { generateSyntheticTrack } from '../../../domain/vbt/eval/syntheticGenerator';
import {
  cleanOrphanVbtStorage,
  deleteCalibrationPreset,
  deleteVbtSession,
  deleteVbtSessionVideoOnly,
  deleteVbtVideosOlderThan,
  getVbtBadgesForSetIds,
  getVbtExerciseConfig,
  getVbtLoadVelocityPoints,
  getVbtSession,
  getVbtStorageOverview,
  listCalibrationPresets,
  listVbtMediaSessions,
  listVbtSessions,
  recomputeStoredVbtSession,
  replaceVbtSessionTrackAndRecompute,
  saveCalibrationPreset,
  saveVbtExerciseConfig,
  saveVbtSession,
} from '../repository';
import { getVbtVideoFile, vbtVideoExists } from '../storage';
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
    get size() { return (contents.get(this.name) ?? '').length; }
    create() { contents.set(this.name, contents.get(this.name) ?? ''); }
    write(text: string) { contents.set(this.name, text); }
    async text() { return contents.get(this.name) ?? ''; }
    copy(dest: MockFile) { contents.set(dest.name, contents.get(this.name) ?? ''); }
    delete() { contents.delete(this.name); }
  }
  class MockDirectory {
    name: string;
    constructor(_parent?: unknown, name?: string) {
      this.name = name ?? '';
    }
    get exists() { return true; }
    create() {}
    list() {
      const files: MockFile[] = [];
      for (const key of contents.keys()) {
        if (
          (this.name === 'vbt-tracks' && key.endsWith('.json')) ||
          (this.name === 'vbt-videos' && key.endsWith('.mp4'))
        ) {
          files.push(new MockFile(this, key));
        }
      }
      return files;
    }
  }
  return { Paths: { document: 'documents', cache: 'cache' }, File: MockFile, Directory: MockDirectory };
});

const { mockReal: real } = jest.requireMock('../../../db/client');

beforeAll(async () => {
  await migrateDatabase(real.expo);
  await seedCatalogIfEmpty(real.db);
});

describe('VBT repository & storage lifecycle', () => {
  it('provides seeded defaults and saves user-tuned exercise config overrides including pinpoint targets', async () => {
    const pullUp = await getVbtExerciseConfig('pull-up');
    expect(pullUp.enabled).toBe(true);
    expect(pullUp.archetype).toBe('pull_up');

    await saveVbtExerciseConfig('pull-up', {
      ...pullUp,
      enabled: true,
      velocityLossThresholdPct: 15,
      preferredTrackedPoint: 'seg:11:23:0.350:0.050',
    });
    const updated = await getVbtExerciseConfig('pull-up');
    expect(updated.velocityLossThresholdPct).toBe(15);
    expect(updated.preferredTrackedPoint).toBe('seg:11:23:0.350:0.050');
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

  it('persists sessions + reps, manages videos, cleans orphans, strips old videos, and deletes cleanly', async () => {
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

    // Write a simulated recorded video file alongside the session.
    const videoFileName = '11111111-1111-1111-1111-111111111111.mp4';
    getVbtVideoFile(videoFileName).write('simulated-mp4-bytes-for-testing');

    // Also create an unreferenced orphan video file to test storage overview & cleanup.
    const orphanVideoName = '99999999-9999-9999-9999-999999999999.mp4';
    getVbtVideoFile(orphanVideoName).write('orphan-mp4-bytes');

    const sessionId = await saveVbtSession({
      exerciseId: 'weighted-pull-up',
      setId,
      workoutId,
      externalLoadKg: 15,
      bodyweightKg: 75,
      netLoadKg: 90,
      videoFileName,
      rawTrack,
      analysis,
    });

    const loaded = await getVbtSession(sessionId);
    expect(loaded).not.toBeNull();
    expect(loaded!.reps.length).toBe(2);
    expect(loaded!.strictRepCount).toBe(2);
    expect(vbtVideoExists(videoFileName)).toBe(true);

    // Media listing reports video presence and sizes.
    const mediaList = await listVbtMediaSessions();
    const mediaItem = mediaList.find((m) => m.id === sessionId);
    expect(mediaItem?.videoExists).toBe(true);
    expect(mediaItem!.videoSizeBytes).toBeGreaterThan(0);

    // Storage overview detects the orphan file and cleans it safely.
    const overview = await getVbtStorageOverview();
    expect(overview.orphanVideoFiles).toContain(orphanVideoName);
    const cleaned = await cleanOrphanVbtStorage();
    expect(cleaned.removedCount).toBe(1);
    expect(vbtVideoExists(orphanVideoName)).toBe(false);
    expect(vbtVideoExists(videoFileName)).toBe(true);

    // Video-only deletion removes the .mp4 file while preserving all DB metrics and track JSON.
    const freed = await deleteVbtSessionVideoOnly(sessionId);
    expect(freed).toBeGreaterThan(0);
    expect(vbtVideoExists(videoFileName)).toBe(false);
    const afterStrip = await getVbtSession(sessionId);
    expect(afterStrip?.videoFileName).toBeNull();
    expect(afterStrip?.reps.length).toBe(2);

    // Replacing track + recomputing updates trackedPoint cleanly in place.
    const reanalyzed = await replaceVbtSessionTrackAndRecompute(sessionId, rawTrack, calib, {
      ...config,
      preferredTrackedPoint: 'left_shoulder',
    });
    expect(reanalyzed?.trackedPoint).toBe('left_shoulder');
    expect((await getVbtSession(sessionId))?.trackedPoint).toBe('left_shoulder');

    // Old-video stripping works cleanly with age threshold.
    const oldVideoName = '22222222-2222-2222-2222-222222222222.mp4';
    getVbtVideoFile(oldVideoName).write('old-video-payload');
    const oldSessionId = await saveVbtSession({
      exerciseId: 'weighted-pull-up',
      videoFileName: oldVideoName,
      recordedAt: new Date(Date.now() - 45 * 86_400_000),
      rawTrack,
      analysis,
    });
    const stripped = await deleteVbtVideosOlderThan(30);
    expect(stripped.strippedCount).toBe(1);
    expect(vbtVideoExists(oldVideoName)).toBe(false);
    expect((await getVbtSession(oldSessionId))?.reps.length).toBe(2);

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

    // Recompute with sequence trim bounds and rep exclusion, and verify SQLite persistence.
    const trimStart = Math.max(0, loaded!.reps[0].startMs - 100);
    const trimEnd = loaded!.reps[1].endMs + 100;
    const trimmedAndExcluded = await recomputeStoredVbtSession(
      sessionId,
      calib,
      config,
      loaded!.reps.map((r) => ({
        repIndex: r.repIndex,
        concentricStartMs: r.concentricStartMs,
        concentricEndMs: r.concentricEndMs,
        eccentricStartMs: r.eccentricStartMs,
        eccentricEndMs: r.eccentricEndMs,
        manualEdited: false,
        excluded: r.repIndex === 2,
      })),
      { trimStartMs: trimStart, trimEndMs: trimEnd },
    );
    expect(trimmedAndExcluded?.excludedRepCount).toBe(1);
    expect(trimmedAndExcluded?.strictRepCount).toBe(1);
    const reloaded = await getVbtSession(sessionId);
    expect(reloaded?.trimStartMs).toBe(Math.round(trimStart));
    expect(reloaded?.trimEndMs).toBe(Math.round(trimEnd));
    expect(reloaded?.excludedRepCount).toBe(1);
    expect(reloaded?.strictRepCount).toBe(1);
    expect(reloaded?.reps.find((r) => r.repIndex === 2)?.excluded).toBe(true);
    expect(reloaded?.reps.find((r) => r.repIndex === 1)?.excluded).toBe(false);

    await deleteVbtSession(sessionId);
    await deleteVbtSession(oldSessionId);
    expect(await listVbtSessions({ exerciseId: 'weighted-pull-up' })).toHaveLength(0);
  });
});
