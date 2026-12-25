import { createBackup, parseBackup } from '../backup';
import * as client from '../../../db/client';
import {
  bodyMeasurements, chainSteps, exerciseEntries, exerciseImages, exerciseLinks, exercises,
  levelCriteria, physicalStatusLogs, poseCaptures, progressionChains, progressPhotos,
  settings, trainingSets, vbtCalibrationPresets, vbtExerciseConfigs, vbtReps, vbtSessions, workouts,
} from '../../../db/schema';

// jest.mock calls are hoisted above the import by babel-jest.
jest.mock('../../../db/client', () => ({ db: {}, initializeDatabase: jest.fn() }));
jest.mock('../../photos/repository', () => ({
  getProgressPhotoFile: jest.fn(() => ({ base64: async () => 'QUJD' })), preparePhotoDirectory: jest.fn(),
}));
jest.mock('../../pose/repository', () => ({
  getPoseCaptureFile: jest.fn(() => ({ base64: async () => 'QUJD' })), preparePoseCaptureDirectory: jest.fn(),
}));
jest.mock('../../exercises/images', () => ({
  getExerciseImageFile: jest.fn(() => ({ base64: async () => 'QUJD' })), prepareExerciseImageDirectory: jest.fn(),
}));
jest.mock('../../media/formVideos', () => ({ getFormCheckVideoFile: jest.fn() }));

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const created = new Date('2026-01-01T00:00:00Z');
const exercise = (id: string, chainId: string | null = null) => ({
  id, name: id, aliases: '[]', metric: 'reps', category: 'push', movementPattern: null, primaryMuscles: '[]', secondaryMuscles: '[]',
  equipment: '[]', unilateral: false, chainId, level: null, leverageFactor: null, cues: '[]', demoUrl: null, isCustom: false,
  favourite: false, archived: false, createdAt: created,
});
const workout = (id: string, day: string) => ({
  id, name: id, startedAt: new Date(`${day}T10:00:00Z`), endedAt: new Date(`${day}T11:00:00Z`),
  notes: null, sleep: null, energy: null, soreness: null, sessionRpe: null, bodyweightKg: null,
});
const set = (id: string, entryId: string) => ({
  id, entryId, index: 1, kind: 'working', reps: 5, durationSec: null, distanceM: null, addedLoadKg: 20, band: null, rpe: null,
  rir: null, side: 'both', tempo: null, restSec: null, note: null, completedAt: created,
});
const vbtSession = (id: string, exerciseId: string) => ({
  id, exerciseId, setId: null, workoutId: null, apparatusId: null, archetype: 'pull', trackedPoint: 'wrist_midpoint',
  externalLoadKg: 0, bodyweightKg: null, netLoadKg: null, calibrationMode: 'reference', pixelsPerMeter: null,
  calibrationValidity: 'valid', filterMethod: 'butterworth', fpsMeasured: 30, isVariableFrameRate: false,
  qualityScore: 90, qualityFlagsJson: '[]', strictRepCount: 1, partialRepCount: 0, failedRepCount: 0, uncertainRepCount: 0,
  fastestMeanVelocityMs: null, fastestMeanVelocityNorm: null, velocityLossPct: null,
  videoFileName: null, trackFileName: `${u(90)}.json`, durationMs: 1000, note: '', recordedAt: created,
});
const vbtRep = (id: string, sessionId: string) => ({
  id, vbtSessionId: sessionId, repIndex: 1, classification: 'full', startMs: 0, concentricStartMs: 0, concentricEndMs: 100,
  eccentricStartMs: 100, eccentricEndMs: 200, endMs: 200, concentricDurationSec: 0.1, eccentricDurationSec: 0.1,
  isometricPauseSec: 0, totalDurationSec: 0.2, verticalDisplacementM: null, romM: null, romNormalized: 0.2,
  meanConcentricVelocityMs: null, peakConcentricVelocityMs: null, meanEccentricVelocityMs: null,
  meanConcentricVelocityNorm: 0.5, peakConcentricVelocityNorm: 0.6, meanEccentricVelocityNorm: 0.4,
  velocityLossPct: 0, horizontalSwingM: null, horizontalSwingNorm: 0, jointMetricsJson: '{}', qualityFlagsJson: '[]', manualEdited: false,
});

const dip = u(1); const pullUp = u(2); const unused = u(3);
const rows = new Map<unknown, unknown[]>([
  [exercises, [exercise(dip), exercise(pullUp, 'pull'), exercise(unused)]],
  [progressionChains, [{ id: 'pull', name: 'Pull', description: '', family: 'pull' }, { id: 'push', name: 'Push', description: '', family: 'push' }]],
  [levelCriteria, [{ id: 'pull-1', chainId: 'pull', level: 1, target: '{}', requiredSessions: 1 }, { id: 'push-1', chainId: 'push', level: 1, target: '{}', requiredSessions: 1 }]],
  [chainSteps, [{ id: 'step-1', chainId: 'pull', exerciseId: pullUp, position: 0, target: null, requiredSessions: 1, reachedAt: null }]],
  [exerciseLinks, [{ id: 'link-1', fromId: dip, toId: pullUp, kind: 'progression', target: null, requiredSessions: 1, note: '' }]],
  [workouts, [workout('w-old', '2026-08-01'), workout('w-in', '2026-09-28')]],
  [exerciseEntries, [
    { id: 'e-old', workoutId: 'w-old', exerciseId: dip, order: 0, groupId: null, groupType: null, notes: null },
    { id: 'e-in', workoutId: 'w-in', exerciseId: pullUp, order: 0, groupId: null, groupType: null, notes: null },
  ]],
  [trainingSets, [set('s-old', 'e-old'), set('s-in', 'e-in')]],
  [bodyMeasurements, [{ id: 'm-1', kind: 'waist', value: 80, unit: 'cm', measuredAt: created }]],
  [settings, [{ key: 'theme', value: 'dark' }]],
  [physicalStatusLogs, [{
    id: 'st-1', dateKey: '2026-09-01', recordedAt: created, sleepHours: null, sleepQuality: null, energy: null,
    stress: null, soreness: null, restingHr: null, hrvMs: null, perfValue: null, regionalSoreness: '{}', note: null,
  }]],
  [progressPhotos, [{ id: u(11), fileName: `${u(12)}.jpg`, mimeType: 'image/jpeg', width: 10, height: 10, note: '', takenAt: created }]],
  [poseCaptures, [{
    id: u(21), positionId: 'free', side: null, value: 0, level: 0, keypoints: '[]', fileName: `${u(22)}.jpg`,
    width: 10, height: 10, mediaKind: 'photo', note: '', capturedAt: created, exerciseId: dip, setId: 's-old',
  }]],
  [exerciseImages, [{
    id: u(31), exerciseId: pullUp, fileName: `${u(32)}.jpg`, mimeType: 'image/jpeg', width: 10, height: 10,
    position: 0, createdAt: created, sourceKey: null,
  }]],
  [vbtExerciseConfigs, [{
    id: 'vc-1', exerciseId: unused, enabled: true, archetype: 'pull', trackingTarget: 'anatomical',
    preferredTrackedPoint: 'wrist_midpoint', startDirection: 'concentric_first', minRomRatio: 0.72,
    minPhaseDurationMs: 180, extensionAngleDeg: 155, flexionAngleDeg: 95, velocityLossThresholdPct: 20,
    filterMethod: 'butterworth', cutoffHz: 6, swingThresholdRatio: 0.35, updatedAt: created,
  }]],
  [vbtCalibrationPresets, [{
    id: 'vp-1', name: 'P', exerciseId: unused, apparatusId: null, mode: 'reference', pixelsPerMeter: null,
    referenceLengthMm: null, p1X: null, p1Y: null, p2X: null, p2Y: null, plateDiameterMm: null,
    athleteHeightCm: null, cameraTiltDeg: null, validity: 'valid', createdAt: created,
  }]],
  [vbtSessions, [vbtSession('vs-1', unused)]],
  [vbtReps, [vbtRep('vr-1', 'vs-1')]],
]);
(client.db as unknown as { select: () => { from: (table: unknown) => Promise<unknown[]> } }).select = () => ({
  from: async (table) => rows.get(table) ?? [],
});

const custom = (domains: string[], extra: object = {}) => createBackup({ kind: 'custom', selection: { domains: domains as never, includeMedia: true, ...extra } });
const roundTrips = (backup: Awaited<ReturnType<typeof createBackup>>) => expect(() => parseBackup(JSON.stringify(backup))).not.toThrow();

describe('custom (fragmented) backups', () => {
  it('exports only the chosen body+settings domains and stays standalone', async () => {
    const backup = await custom(['body', 'settings']);
    expect(backup.data.bodyMeasurements).toHaveLength(1);
    if ('physicalStatus' in backup.data) expect(backup.data.physicalStatus).toHaveLength(1);
    expect(backup.data.settings).toEqual([{ key: 'theme', value: 'dark' }]);
    expect(backup.data.workouts).toEqual([]);
    expect(backup.data.exercises).toEqual([]);
    roundTrips(backup);
  });

  it('brings referenced exercises and chains for a workout range, nothing else', async () => {
    const backup = await custom(['workouts'], { from: new Date('2026-09-01T00:00:00Z'), to: new Date('2026-09-30T23:59:59Z') });
    expect(backup.data.workouts.map(({ id }) => id)).toEqual(['w-in']);
    expect(backup.data.exercises.map(({ id }) => id)).toEqual([pullUp]);
    expect(backup.data.levelCriteria.map(({ id }) => id)).toEqual(['pull-1']);
    expect(backup.data.bodyMeasurements).toEqual([]);
    if ('vbtSessions' in backup.data) expect(backup.data.vbtSessions).toEqual([]);
    roundTrips(backup);
  });

  it('exports the whole library with steps and links when asked', async () => {
    const backup = await custom(['library']);
    expect(backup.data.exercises).toHaveLength(3);
    expect(backup.data.progressionChains).toHaveLength(2);
    if ('chainSteps' in backup.data) expect(backup.data.chainSteps).toHaveLength(1);
    if ('exerciseLinks' in backup.data) expect(backup.data.exerciseLinks).toHaveLength(1);
    expect(backup.data.workouts).toEqual([]);
    roundTrips(backup);
  });

  it('carries media as base64 only when media is included', async () => {
    const withMedia = await custom(['photos', 'pose', 'images']);
    if ('progressPhotos' in withMedia.data) expect(withMedia.data.progressPhotos[0]?.base64).toBe('QUJD');
    if ('poseCaptures' in withMedia.data) expect(withMedia.data.poseCaptures).toHaveLength(1);
    if ('exerciseImages' in withMedia.data) expect(withMedia.data.exerciseImages).toHaveLength(1);
    // Owning exercises ride along so the fragment imports on its own.
    expect(withMedia.data.exercises.map(({ id }) => id).sort()).toEqual([dip, pullUp].sort());
    roundTrips(withMedia);

    const withoutMedia = await custom(['photos', 'pose'], { includeMedia: false });
    if ('progressPhotos' in withoutMedia.data) expect(withoutMedia.data.progressPhotos).toEqual([]);
    if ('poseCaptures' in withoutMedia.data) expect(withoutMedia.data.poseCaptures).toEqual([]);
    expect(withoutMedia.data.exercises).toEqual([]);
    roundTrips(withoutMedia);
  });

  it('exports VBT sessions, reps and configs with their exercises and preserves v28 trim/exclusion fields', async () => {
    const backup = await custom(['vbt']);
    if ('vbtSessions' in backup.data) expect(backup.data.vbtSessions).toHaveLength(1);
    if ('vbtReps' in backup.data) expect(backup.data.vbtReps).toHaveLength(1);
    if ('vbtExerciseConfigs' in backup.data) expect(backup.data.vbtExerciseConfigs).toHaveLength(1);
    expect(backup.data.exercises.map(({ id }) => id)).toEqual([unused]);
    expect(backup.data.workouts).toEqual([]);
    // Pre-v28 backups omitting trimStartMs/trimEndMs/excludedRepCount/excluded still parse cleanly.
    roundTrips(backup);

    // Schema v28 backups with trim bounds and excluded reps round-trip cleanly.
    const withV28 = JSON.parse(JSON.stringify(backup));
    withV28.data.vbtSessions[0].trimStartMs = 150;
    withV28.data.vbtSessions[0].trimEndMs = 900;
    withV28.data.vbtSessions[0].excludedRepCount = 1;
    withV28.data.vbtReps[0].excluded = true;
    const parsed = parseBackup(JSON.stringify(withV28));
    if ('vbtSessions' in parsed.data && parsed.data.vbtSessions) {
      expect(parsed.data.vbtSessions[0].trimStartMs).toBe(150);
      expect(parsed.data.vbtSessions[0].trimEndMs).toBe(900);
      expect(parsed.data.vbtSessions[0].excludedRepCount).toBe(1);
    }
    if ('vbtReps' in parsed.data && parsed.data.vbtReps) {
      expect(parsed.data.vbtReps[0].excluded).toBe(true);
    }

    // Invalid inverted trim bounds are rejected.
    const badTrim = JSON.parse(JSON.stringify(withV28));
    badTrim.data.vbtSessions[0].trimStartMs = 900;
    badTrim.data.vbtSessions[0].trimEndMs = 150;
    expect(() => parseBackup(JSON.stringify(badTrim))).toThrow();
  });

  it('exports an empty selection as a valid empty backup', async () => {
    const backup = await custom([]);
    expect(backup.data.exercises).toEqual([]);
    roundTrips(backup);
  });
});
