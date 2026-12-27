import { z } from 'zod';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { sql } from 'drizzle-orm';
import { chainStepBackfill } from '../../db/migrations';
import { db, initializeDatabase } from '../../db/client';
import { bumpFinishedVersion } from '../../db/cache';
import {
  bodyMeasurements,
  chainSteps,
  exerciseEntries,
  exerciseImages,
  exerciseLinks,
  exercises,
  levelCriteria,
  physicalStatusLogs,
  progressionChains,
  poseCaptures,
  progressPhotos,
  formCheckVideos,
  settings,
  trainingSets,
  vbtCalibrationPresets,
  vbtExerciseConfigs,
  vbtReps,
  vbtSessions,
  workouts,
} from '../../db/schema';
import { getProgressPhotoFile, preparePhotoDirectory } from '../photos/repository';
import { getExerciseImageFile, prepareExerciseImageDirectory } from '../exercises/images';
import { decodeBase64 } from '../../shared/utils/base64';
import { getPoseCaptureFile, preparePoseCaptureDirectory } from '../pose/repository';
import { getFormCheckVideoFile } from '../media/formVideos';
import { getVbtTrackFile, getVbtVideoFile } from '../vbt/storage';
import { MOVEMENT_GROUP_IDS, MOVEMENT_TAGS, canonicalizeMovementTag, normalizeExerciseClassification } from '../exercises/movementCatalog';
import { retestInputsChanged } from '../retests/changed';

const timestamp = z.string().datetime({ offset: true });
const nullableTimestamp = timestamp.nullable();
const nullableNumber = z.number().finite().nullable();
const nullableString = z.string().nullable();

const exerciseSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  aliases: z.string(),
  metric: z.enum(['reps', 'time', 'reps_load', 'time_load', 'distance']),
  category: z.string(),
  // Added in schema v6; older backups omit it.
  extraCategories: z.string().optional(),
  movementPattern: nullableString,
  // Added in schema v6; old backups omit both user-editable classifications.
  movementTag: nullableString.optional().refine((tag) => tag == null || (MOVEMENT_TAGS as readonly string[]).includes(canonicalizeMovementTag(tag) ?? '')),
  // Added in schema v9. Missing lists are restored from the legacy single tag.
  movementTags: z.string().optional().refine((value) => {
    if (value === undefined) return true;
    try {
      const tags: unknown = JSON.parse(value);
      return Array.isArray(tags) && tags.every((tag) => typeof tag === 'string'
        && (MOVEMENT_TAGS as readonly string[]).includes(canonicalizeMovementTag(tag) ?? ''));
    } catch {
      return false;
    }
  }),
  movementGroup: z.enum(MOVEMENT_GROUP_IDS).nullable().optional(),
  // Added in schema v11; older backups leave it unspecified.
  mobilityMode: z.enum(['active', 'passive']).nullable().optional(),
  primaryMuscles: z.string(),
  secondaryMuscles: z.string(),
  equipment: z.string(),
  unilateral: z.boolean(),
  // Added in schema v10; old backups use the default pair-level recovery.
  unilateralRestMode: z.enum(['side', 'pair']).default('pair'),
  chainId: nullableString,
  level: z.number().int().nullable(),
  leverageFactor: nullableNumber,
  cues: z.string(),
  demoUrl: nullableString,
  isCustom: z.boolean(),
  favourite: z.boolean(),
  archived: z.boolean(),
  createdAt: timestamp,
  // Added in schema v17.
  apparatusIds: z.string().default('[]'),
  defaultApparatusId: nullableString.default(null),
  apparatusAffectsDifficulty: z.boolean().default(false),
}).strict();

const progressionChainSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  description: z.string(),
  family: z.string(),
}).strict();

const levelCriteriaSchema = z.object({
  id: z.string().min(1),
  chainId: z.string().min(1),
  level: z.number().int(),
  target: z.string(),
  requiredSessions: z.number().int(),
}).strict();

const workoutSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  startedAt: timestamp,
  endedAt: nullableTimestamp,
  notes: nullableString,
  groupLayout: nullableString.optional(),
  sleep: z.number().int().nullable(),
  energy: z.number().int().nullable(),
  soreness: z.number().int().nullable(),
  sessionRpe: z.number().int().nullable(),
  bodyweightKg: nullableNumber,
}).strict();

const entrySchema = z.object({
  id: z.string().min(1),
  workoutId: z.string().min(1),
  exerciseId: z.string().min(1),
  order: z.number().int(),
  groupId: nullableString,
  groupType: nullableString,
  workoutGroupId: nullableString.optional(),
  notes: nullableString,
  // Added in schema v10; null means the exercise preference applies.
  unilateralRestMode: z.enum(['side', 'pair']).nullable().default(null),
  // Added in schema v12; null is the main work.
  block: z.enum(['warmup', 'main', 'mobility']).nullable().default(null),
  // Added in schema v14.
  formRating: z.number().min(1).max(5).multipleOf(0.5).nullable().default(null),
  // Added in schema v17.
  apparatusId: nullableString.default(null),
  // Added in schema v18 and v20.
  totalTarget: nullableNumber.default(null),
  compareWorkoutId: nullableString.default(null),
}).strict();

const setSchema = z.object({
  id: z.string().min(1),
  entryId: z.string().min(1),
  index: z.number().int(),
  kind: z.string(),
  reps: z.number().int().nullable(),
  durationSec: z.number().int().nullable(),
  distanceM: nullableNumber,
  addedLoadKg: z.number().finite(),
  band: nullableString,
  rpe: nullableNumber,
  rir: nullableNumber,
  side: z.string(),
  tempo: nullableString,
  restSec: z.number().int().nullable(),
  // Added in schema v4; older backups omit it.
  note: nullableString.optional(),
  completedAt: nullableTimestamp,
  // Added in schema v10; null keeps legacy, unpaired-set semantics.
  pairId: z.string().min(1).nullable().default(null),
  // Added in schema v14.
  targetRpe: nullableNumber.default(null),
  // Added in schema v15.
  formRating: z.number().min(1).max(5).multipleOf(0.5).nullable().default(null),
  // Added in schema v19.
  romRating: z.number().min(1).max(5).multipleOf(0.5).nullable().default(null),
  // Added in schema v17.
  bands: nullableString.default(null),
  assistKg: nullableNumber.default(null),
  // Added in schema v27.
  cluster: nullableString.default(null),
}).strict();

const measurementSchema = z.object({
  id: z.string().min(1),
  kind: z.string(),
  value: z.number().finite(),
  unit: z.string(),
  measuredAt: timestamp,
}).strict();

const settingSchema = z.object({ key: z.string().min(1), value: z.string() }).strict();

const physicalStatusSchema = z.object({
  id: z.string().min(1),
  dateKey: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  recordedAt: timestamp,
  sleepHours: nullableNumber,
  sleepQuality: z.number().int().min(1).max(5).nullable(),
  energy: z.number().int().min(1).max(5).nullable(),
  stress: z.number().int().min(1).max(5).nullable(),
  soreness: z.number().int().min(1).max(5).nullable(),
  restingHr: nullableNumber,
  hrvMs: nullableNumber,
  perfValue: nullableNumber,
  regionalSoreness: z.string(),
  note: nullableString,
}).strict();

const backupDataObject = z.object({
    exercises: z.array(exerciseSchema),
    progressionChains: z.array(progressionChainSchema),
    levelCriteria: z.array(levelCriteriaSchema),
    workouts: z.array(workoutSchema),
    exerciseEntries: z.array(entrySchema),
    trainingSets: z.array(setSchema),
    bodyMeasurements: z.array(measurementSchema),
    settings: z.array(settingSchema),
  }).strict();

function validateBackupData(data: z.infer<typeof backupDataObject>, ctx: z.RefinementCtx): void {
  const checkUnique = (rows: { id: string }[], table: string) => {
    const seen = new Set<string>();
    rows.forEach(({ id }, index) => {
      if (seen.has(id)) ctx.addIssue({ code: 'custom', path: ['data', table, index, 'id'], message: 'Duplicate id' });
      seen.add(id);
    });
  };
  checkUnique(data.exercises, 'exercises');
  checkUnique(data.progressionChains, 'progressionChains');
  checkUnique(data.levelCriteria, 'levelCriteria');
  checkUnique(data.workouts, 'workouts');
  checkUnique(data.exerciseEntries, 'exerciseEntries');
  checkUnique(data.trainingSets, 'trainingSets');
  checkUnique(data.bodyMeasurements, 'bodyMeasurements');
  const checkUniqueSettings = new Set<string>();
  data.settings.forEach(({ key }, index) => {
    if (checkUniqueSettings.has(key)) ctx.addIssue({ code: 'custom', path: ['data', 'settings', index, 'key'], message: 'Duplicate key' });
    checkUniqueSettings.add(key);
  });

  const exercisesById = new Set(data.exercises.map(({ id }) => id));
  const workoutsById = new Set(data.workouts.map(({ id }) => id));
  const entriesById = new Set(data.exerciseEntries.map(({ id }) => id));
  const chainsById = new Set(data.progressionChains.map(({ id }) => id));
  data.exercises.forEach((exercise, index) => {
    if (exercise.chainId && !chainsById.has(exercise.chainId)) {
      ctx.addIssue({ code: 'custom', path: ['data', 'exercises', index, 'chainId'], message: 'Progression chain does not exist in backup' });
    }
  });
  data.exerciseEntries.forEach((entry, index) => {
    if (!workoutsById.has(entry.workoutId)) ctx.addIssue({ code: 'custom', path: ['data', 'exerciseEntries', index, 'workoutId'], message: 'Workout does not exist in backup' });
    if (!exercisesById.has(entry.exerciseId)) ctx.addIssue({ code: 'custom', path: ['data', 'exerciseEntries', index, 'exerciseId'], message: 'Exercise does not exist in backup' });
  });
  data.trainingSets.forEach((set, index) => {
    if (!entriesById.has(set.entryId)) ctx.addIssue({ code: 'custom', path: ['data', 'trainingSets', index, 'entryId'], message: 'Entry does not exist in backup' });
  });

  // A pair is deliberately validated as a unit. Legacy sets have no pairId and
  // retain their historical meaning, while a v3 pair must contain one L and one R
  // set for the same exercise entry and set kind.
  const entryById = new Map(data.exerciseEntries.map((entry) => [entry.id, entry]));
  const workoutById = new Map(data.workouts.map((workout) => [workout.id, workout]));
  const pairs = new Map<string, { set: (typeof data.trainingSets)[number]; index: number }[]>();
  data.trainingSets.forEach((set, index) => {
    if (set.pairId === null) return;
    const pair = pairs.get(set.pairId) ?? [];
    pair.push({ set, index });
    pairs.set(set.pairId, pair);
  });
  pairs.forEach((members, pairId) => {
    const path = ['data', 'trainingSets', members[0]?.index ?? 0, 'pairId'];
    if (members.length !== 2) {
      ctx.addIssue({ code: 'custom', path, message: `Pair ${pairId} must contain exactly one left and one right set` });
      return;
    }
    const sides = members.map(({ set }) => set.side);
    if (new Set(sides).size !== 2 || !sides.includes('left') || !sides.includes('right')) {
      ctx.addIssue({ code: 'custom', path, message: `Pair ${pairId} must contain one left and one right set` });
    }
    const [first, second] = members.map(({ set }) => set);
    if (first.entryId !== second.entryId) {
      ctx.addIssue({ code: 'custom', path, message: `Pair ${pairId} must use one exercise entry` });
    }
    if (first.kind !== second.kind) {
      ctx.addIssue({ code: 'custom', path, message: `Pair ${pairId} must use one set kind` });
    }
    const entry = entryById.get(first.entryId);
    const workout = entry ? workoutById.get(entry.workoutId) : undefined;
    if (workout?.endedAt !== null && workout?.endedAt !== undefined) {
      const completed = members.map(({ set }) => set.completedAt !== null);
      if (completed[0] !== completed[1]) {
        ctx.addIssue({ code: 'custom', path, message: `Pair ${pairId} is partially completed in an ended workout` });
      }
    }
  });
  data.levelCriteria.forEach((criteria, index) => {
    if (!chainsById.has(criteria.chainId)) ctx.addIssue({ code: 'custom', path: ['data', 'levelCriteria', index, 'chainId'], message: 'Progression chain does not exist in backup' });
  });
}

const photoMetadataSchema = z.object({
  id: z.string().uuid(),
  fileName: z.string().regex(/^[a-f0-9-]{36}\.(jpg|png|webp|heic|heif)$/i),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  note: z.string().max(2000),
  takenAt: timestamp,
}).strict();

const photoAssetSchema = photoMetadataSchema.extend({
  base64: z.string().min(4).max(20_000_000).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/),
}).strict();

const base64Schema = z.string().min(4).max(20_000_000).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/);

const poseCaptureAssetSchema = z.object({
  id: z.string().uuid(),
  positionId: z.string().min(1).max(40),
  side: z.enum(['left', 'right']).nullable(),
  value: z.number().finite(),
  // The free analysis has no levels and saves 0.
  level: z.number().int().min(0).max(5),
  keypoints: z.string().max(20_000),
  fileName: z.string().regex(/^[a-f0-9-]{36}\.jpg$/i),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  mediaKind: z.enum(['photo', 'frame']),
  note: z.string().max(2000),
  capturedAt: timestamp,
  // Added with links to exercises and sets; older backups omit them.
  exerciseId: z.string().min(1).nullable().optional(),
  setId: z.string().min(1).nullable().optional(),
  base64: base64Schema,
}).strict();

const chainStepSchema = z.object({
  id: z.string().min(1),
  chainId: z.string().min(1),
  exerciseId: z.string().min(1),
  position: z.number().int(),
  target: z.string().max(2000).nullable(),
  requiredSessions: z.number().int().min(1),
  reachedAt: timestamp.nullable(),
}).strict();

const exerciseLinkSchema = z.object({
  id: z.string().min(1),
  fromId: z.string().min(1),
  toId: z.string().min(1),
  kind: z.enum(['progression', 'prerequisite', 'variation']),
  target: z.string().max(2000).nullable(),
  requiredSessions: z.number().int().min(1),
  note: z.string().max(500),
}).strict();

type ChainStepRow = z.infer<typeof chainStepSchema>;
type ExerciseLinkRow = z.infer<typeof exerciseLinkSchema>;
const stepOut = (row: typeof chainSteps.$inferSelect): ChainStepRow => ({ ...row, reachedAt: row.reachedAt?.toISOString() ?? null });
const linkOut = (row: typeof exerciseLinks.$inferSelect): ExerciseLinkRow => ({ ...row, kind: row.kind as ExerciseLinkRow['kind'] });

const exerciseImageAssetSchema = z.object({
  id: z.string().uuid(),
  exerciseId: z.string().min(1),
  fileName: z.string().regex(/^[a-f0-9-]{36}\.(jpg|png|webp|heic|heif)$/i),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif']),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  position: z.number().int().min(0),
  createdAt: timestamp,
  sourceKey: z.string().max(64).nullable().optional(),
  base64: base64Schema,
}).strict();

const backupV1Schema = z.object({
  format: z.literal('trackitbetter-backup'),
  version: z.literal(1),
  exportedAt: timestamp,
  data: backupDataObject.superRefine(validateBackupData),
}).strict();

const backupV2Schema = z.object({
  format: z.literal('trackitbetter-backup'),
  version: z.literal(2),
  exportedAt: timestamp,
  data: backupDataObject.extend({
    progressPhotos: z.array(photoAssetSchema).max(500),
    // Added with pose check; backups made before it simply omit the field.
    poseCaptures: z.array(poseCaptureAssetSchema).max(500).optional(),
  }).strict().superRefine((data, ctx) => {
    validateBackupData(data, ctx);
  }),
}).strict().superRefine(({ data }, ctx) => {
  const seen = new Set<string>();
  data.progressPhotos.forEach((photo, index) => {
    if (seen.has(photo.id)) ctx.addIssue({ code: 'custom', path: ['data', 'progressPhotos', index, 'id'], message: 'Duplicate id' });
    seen.add(photo.id);
    const expectedMime = photo.fileName.endsWith('.png') ? 'image/png' : photo.fileName.endsWith('.webp') ? 'image/webp' : photo.fileName.endsWith('.heic') ? 'image/heic' : photo.fileName.endsWith('.heif') ? 'image/heif' : 'image/jpeg';
    if (photo.mimeType !== expectedMime) ctx.addIssue({ code: 'custom', path: ['data', 'progressPhotos', index, 'mimeType'], message: 'Photo extension and MIME type do not match' });
  });
});

const vbtExerciseConfigSchema = z.object({
  id: z.string().min(1),
  exerciseId: z.string().min(1),
  enabled: z.boolean(),
  archetype: z.string().min(1),
  trackingTarget: z.string().min(1),
  preferredTrackedPoint: z.string().min(1),
  startDirection: z.string().min(1),
  minRomRatio: z.number().finite(),
  minPhaseDurationMs: z.number().int(),
  extensionAngleDeg: z.number().finite(),
  flexionAngleDeg: z.number().finite(),
  velocityLossThresholdPct: z.number().finite(),
  filterMethod: z.string().min(1),
  cutoffHz: z.number().finite(),
  swingThresholdRatio: z.number().finite(),
  updatedAt: timestamp,
}).strict();

const vbtCalibrationPresetSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(120),
  exerciseId: z.string().min(1).nullable(),
  apparatusId: z.string().min(1).nullable(),
  mode: z.string().min(1),
  pixelsPerMeter: nullableNumber,
  referenceLengthMm: nullableNumber,
  p1X: nullableNumber,
  p1Y: nullableNumber,
  p2X: nullableNumber,
  p2Y: nullableNumber,
  plateDiameterMm: nullableNumber,
  athleteHeightCm: nullableNumber,
  cameraTiltDeg: nullableNumber,
  validity: z.string().min(1),
  createdAt: timestamp,
}).strict();

const vbtSessionBackupSchema = z.object({
  id: z.string().min(1),
  exerciseId: z.string().min(1),
  setId: z.string().min(1).nullable(),
  workoutId: z.string().min(1).nullable(),
  apparatusId: z.string().min(1).nullable(),
  archetype: z.string().min(1),
  trackedPoint: z.string().min(1),
  externalLoadKg: z.number().finite(),
  bodyweightKg: nullableNumber,
  netLoadKg: nullableNumber,
  calibrationMode: z.string().min(1),
  pixelsPerMeter: nullableNumber,
  calibrationValidity: z.string().min(1),
  filterMethod: z.string().min(1),
  fpsMeasured: z.number().finite(),
  isVariableFrameRate: z.boolean(),
  qualityScore: z.number().int(),
  qualityFlagsJson: z.string(),
  strictRepCount: z.number().int().min(0),
  partialRepCount: z.number().int().min(0),
  failedRepCount: z.number().int().min(0),
  uncertainRepCount: z.number().int().min(0),
  excludedRepCount: z.number().int().min(0).optional(),
  trimStartMs: z.number().int().min(0).nullable().optional(),
  trimEndMs: z.number().int().min(0).nullable().optional(),
  fastestMeanVelocityMs: nullableNumber,
  fastestMeanVelocityNorm: nullableNumber,
  velocityLossPct: nullableNumber,
  videoFileName: z.string().regex(/^[a-f0-9-]{36}\.[a-z0-9]+$/i).nullable(),
  trackFileName: z.string().regex(/^[a-f0-9-]{36}\.json$/i),
  durationMs: z.number().int().min(0),
  note: z.string().max(2000),
  recordedAt: timestamp,
}).strict().refine(
  (row) => row.trimStartMs == null || row.trimEndMs == null || row.trimEndMs > row.trimStartMs,
  { message: 'trimEndMs must be greater than trimStartMs' },
);

const vbtRepBackupSchema = z.object({
  id: z.string().min(1),
  vbtSessionId: z.string().min(1),
  repIndex: z.number().int().min(1),
  classification: z.string().min(1),
  startMs: z.number().int(),
  concentricStartMs: z.number().int(),
  concentricEndMs: z.number().int(),
  eccentricStartMs: z.number().int(),
  eccentricEndMs: z.number().int(),
  endMs: z.number().int(),
  concentricDurationSec: z.number().finite(),
  eccentricDurationSec: z.number().finite(),
  isometricPauseSec: z.number().finite(),
  totalDurationSec: z.number().finite(),
  verticalDisplacementM: nullableNumber,
  romM: nullableNumber,
  romNormalized: z.number().finite(),
  meanConcentricVelocityMs: nullableNumber,
  peakConcentricVelocityMs: nullableNumber,
  meanEccentricVelocityMs: nullableNumber,
  meanConcentricVelocityNorm: z.number().finite(),
  peakConcentricVelocityNorm: z.number().finite(),
  meanEccentricVelocityNorm: z.number().finite(),
  velocityLossPct: z.number().finite(),
  horizontalSwingM: nullableNumber,
  horizontalSwingNorm: z.number().finite(),
  jointMetricsJson: z.string(),
  qualityFlagsJson: z.string(),
  manualEdited: z.boolean(),
  excluded: z.boolean().optional(),
}).strict();

const backupV3Schema = z.object({
  format: z.literal('trackitbetter-backup'),
  version: z.literal(3),
  exportedAt: timestamp,
  data: backupDataObject.extend({
    progressPhotos: z.array(photoAssetSchema).max(500),
    // Kept optional so backups produced during the v2 pose rollout remain valid.
    poseCaptures: z.array(poseCaptureAssetSchema).max(500).optional(),
    // Added with exercise pictures; older backups omit it.
    exerciseImages: z.array(exerciseImageAssetSchema).optional(),
    // Added with user chains and relations (schema v23); without them, chains are rebuilt from exercise.chain_id/level.
    chainSteps: z.array(chainStepSchema).optional(),
    exerciseLinks: z.array(exerciseLinkSchema).optional(),
    // Added with physical status & recovery tracking (schema v25).
    physicalStatus: z.array(physicalStatusSchema).optional(),
    // Added with VBT modality (schema v26).
    vbtExerciseConfigs: z.array(vbtExerciseConfigSchema).optional(),
    vbtCalibrationPresets: z.array(vbtCalibrationPresetSchema).optional(),
    vbtSessions: z.array(vbtSessionBackupSchema).optional(),
    vbtReps: z.array(vbtRepBackupSchema).optional(),
  }).strict().superRefine((data, ctx) => {
    validateBackupData(data, ctx);
  }),
}).strict().superRefine(({ data }, ctx) => {
  const seen = new Set<string>();
  data.progressPhotos.forEach((photo, index) => {
    if (seen.has(photo.id)) ctx.addIssue({ code: 'custom', path: ['data', 'progressPhotos', index, 'id'], message: 'Duplicate id' });
    seen.add(photo.id);
    const expectedMime = photo.fileName.endsWith('.png') ? 'image/png' : photo.fileName.endsWith('.webp') ? 'image/webp' : photo.fileName.endsWith('.heic') ? 'image/heic' : photo.fileName.endsWith('.heif') ? 'image/heif' : 'image/jpeg';
    if (photo.mimeType !== expectedMime) ctx.addIssue({ code: 'custom', path: ['data', 'progressPhotos', index, 'mimeType'], message: 'Photo extension and MIME type do not match' });
  });
});

const backupSchema = z.union([backupV1Schema, backupV2Schema, backupV3Schema]);

export type LocalBackup = z.infer<typeof backupSchema>;

async function insertInChunks<T>(rows: T[], insert: (chunk: T[]) => Promise<void>): Promise<void> {
  for (let index = 0; index < rows.length; index += 40) {
    await insert(rows.slice(index, index + 40));
  }
}

type BackupSet = z.infer<typeof setSchema>;

/** Give each imported pair a fresh id while keeping its two sides together. */
function regeneratePairIds(sets: readonly BackupSet[], skipPairs = new Set<string>()): BackupSet[] {
  const replacements = new Map<string, string>();
  return sets
    .filter((set) => set.pairId === null || !skipPairs.has(set.pairId))
    .map((set) => {
      if (set.pairId === null) return set;
      let pairId = replacements.get(set.pairId);
      if (!pairId) {
        pairId = Crypto.randomUUID();
        replacements.set(set.pairId, pairId);
      }
      return { ...set, pairId };
    });
}

function pairMembers(sets: readonly BackupSet[]): Map<string, BackupSet[]> {
  const pairs = new Map<string, BackupSet[]>();
  sets.forEach((set) => {
    if (set.pairId === null) return;
    const members = pairs.get(set.pairId) ?? [];
    members.push(set);
    pairs.set(set.pairId, members);
  });
  return pairs;
}

/** One fragment of the local data a custom export can hold. Videos are never a domain: they stay on the device. */
export type BackupDomain = 'workouts' | 'library' | 'body' | 'photos' | 'pose' | 'images' | 'vbt' | 'settings';

/** A precise, user-chosen fragment: the domains to take, an optional finished-workout range, and whether media files ride along as base64. */
export interface BackupSelection {
  domains: readonly BackupDomain[];
  from?: Date;
  to?: Date;
  includeMedia: boolean;
}

/** What a backup file holds: everything, the workouts started in a date range, only the exercise library, or a precise custom fragment. */
export type BackupScope =
  | { kind: 'full' }
  | { kind: 'workouts'; from: Date; to: Date }
  | { kind: 'library' }
  | { kind: 'custom'; selection: BackupSelection };

/** How an import meets local data: replace everything, or add rows whose ids are not there yet. */
export type ImportMode = 'replace' | 'merge';

/**
 * Read local tables into a portable, versioned backup object. A partial scope keeps the same
 * format with the other tables empty, and still carries every exercise and progression chain
 * its workouts reference so the file validates and imports on its own.
 */
export async function createBackup(scope: BackupScope = { kind: 'full' }): Promise<LocalBackup> {
  if (scope.kind === 'custom') return createCustomBackup(scope.selection);
  if (scope.kind !== 'full') return createPartialBackup(scope);
  await initializeDatabase();
  const [exerciseRows, chainRows, criteriaRows, workoutRows, entryRows, setRows, measurementRows, settingRows, photoRows, poseRows, imageRows] = await Promise.all([
    db.select().from(exercises),
    db.select().from(progressionChains),
    db.select().from(levelCriteria),
    db.select().from(workouts),
    db.select().from(exerciseEntries),
    db.select().from(trainingSets),
    db.select().from(bodyMeasurements),
    db.select().from(settings),
    db.select().from(progressPhotos),
    db.select().from(poseCaptures),
    db.select().from(exerciseImages),
  ]);
  const [stepRows, linkRows, statusRows, vbtConfigRows, vbtPresetRows, vbtSessionRows, vbtRepRows] = await Promise.all([
    db.select().from(chainSteps),
    db.select().from(exerciseLinks),
    db.select().from(physicalStatusLogs),
    db.select().from(vbtExerciseConfigs),
    db.select().from(vbtCalibrationPresets),
    db.select().from(vbtSessions),
    db.select().from(vbtReps),
  ]);
  const images = await Promise.all(imageRows.map(async (row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    base64: await getExerciseImageFile(row.fileName).base64(),
  })));
  const photos = await Promise.all(photoRows.map(async (row) => ({
    ...row,
    takenAt: row.takenAt.toISOString(),
    base64: await getProgressPhotoFile(row.fileName).base64(),
  })));
  const poses = await Promise.all(poseRows.map(async (row) => ({
    ...row,
    side: row.side === 'left' || row.side === 'right' ? row.side : null,
    mediaKind: row.mediaKind === 'frame' ? 'frame' : 'photo',
    capturedAt: row.capturedAt.toISOString(),
    base64: await getPoseCaptureFile(row.fileName).base64(),
  })));
  return backupSchema.parse({
    format: 'trackitbetter-backup',
    version: 3,
    exportedAt: new Date().toISOString(),
    data: {
      exercises: exerciseRows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
      progressionChains: chainRows,
      levelCriteria: criteriaRows,
      workouts: workoutRows.map((row) => ({ ...row, startedAt: row.startedAt.toISOString(), endedAt: row.endedAt?.toISOString() ?? null })),
      exerciseEntries: entryRows,
      trainingSets: setRows.map((row) => ({ ...row, completedAt: row.completedAt?.toISOString() ?? null })),
      bodyMeasurements: measurementRows.map((row) => ({ ...row, measuredAt: row.measuredAt.toISOString() })),
      settings: settingRows,
      progressPhotos: photos,
      poseCaptures: poses,
      exerciseImages: images,
      chainSteps: stepRows.map(stepOut),
      exerciseLinks: linkRows.map(linkOut),
      physicalStatus: statusRows.map((row) => ({ ...row, recordedAt: row.recordedAt.toISOString() })),
      vbtExerciseConfigs: vbtConfigRows.map((row) => ({ ...row, updatedAt: row.updatedAt.toISOString() })),
      vbtCalibrationPresets: vbtPresetRows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
      vbtSessions: vbtSessionRows.map((row) => ({ ...row, recordedAt: row.recordedAt.toISOString() })),
      vbtReps: vbtRepRows,
    },
  });
}

async function createPartialBackup(scope: Extract<BackupScope, { kind: 'workouts' | 'library' }>): Promise<LocalBackup> {
  await initializeDatabase();
  const [exerciseRows, chainRows, criteriaRows] = await Promise.all([
    db.select().from(exercises),
    db.select().from(progressionChains),
    db.select().from(levelCriteria),
  ]);
  let workoutRows: (typeof workouts.$inferSelect)[] = [];
  let entryRows: (typeof exerciseEntries.$inferSelect)[] = [];
  let setRows: (typeof trainingSets.$inferSelect)[] = [];
  let keptExercises = exerciseRows;
  if (scope.kind === 'workouts') {
    const from = scope.from.getTime();
    const to = scope.to.getTime();
    workoutRows = (await db.select().from(workouts))
      .filter((row) => row.endedAt !== null && row.startedAt.getTime() >= from && row.startedAt.getTime() <= to);
    const workoutIds = new Set(workoutRows.map(({ id }) => id));
    entryRows = (await db.select().from(exerciseEntries)).filter((row) => workoutIds.has(row.workoutId));
    const entryIds = new Set(entryRows.map(({ id }) => id));
    setRows = (await db.select().from(trainingSets)).filter((row) => entryIds.has(row.entryId));
    const usedExercises = new Set(entryRows.map(({ exerciseId }) => exerciseId));
    keptExercises = exerciseRows.filter(({ id }) => usedExercises.has(id));
  }
  const chainIds = new Set(keptExercises.flatMap(({ chainId }) => (chainId ? [chainId] : [])));
  const keptChains = scope.kind === 'library' ? chainRows : chainRows.filter(({ id }) => chainIds.has(id));
  const keptChainIds = new Set(keptChains.map(({ id }) => id));
  return backupSchema.parse({
    format: 'trackitbetter-backup',
    version: 3,
    exportedAt: new Date().toISOString(),
    data: {
      exercises: keptExercises.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
      progressionChains: keptChains,
      levelCriteria: criteriaRows.filter(({ chainId }) => keptChainIds.has(chainId)),
      workouts: workoutRows.map((row) => ({ ...row, startedAt: row.startedAt.toISOString(), endedAt: row.endedAt?.toISOString() ?? null })),
      exerciseEntries: entryRows,
      trainingSets: setRows.map((row) => ({ ...row, completedAt: row.completedAt?.toISOString() ?? null })),
      bodyMeasurements: [],
      settings: [],
      progressPhotos: [],
      poseCaptures: [],
      // The library carries the chains and relations; a range of workouts only the chains it uses, without steps.
      chainSteps: scope.kind === 'library' ? (await db.select().from(chainSteps)).map(stepOut) : [],
      exerciseLinks: scope.kind === 'library' ? (await db.select().from(exerciseLinks)).map(linkOut) : [],
    },
  });
}

/**
 * A precise fragment of the local data, in the same v3 format as a full backup. Only the chosen
 * domains carry rows; everything a chosen row references is included (or nulled where the import
 * would drop it) so the fragment validates and imports on its own: workouts bring the exercises
 * and chains they use, VBT brings its sessions' exercises, pose/images bring their owning exercise.
 * Media domains hold file-less rows only when `includeMedia` embeds the files as base64.
 */
async function createCustomBackup(selection: BackupSelection): Promise<LocalBackup> {
  await initializeDatabase();
  const domains = new Set(selection.domains);
  const [exerciseRows, chainRows, criteriaRows, stepRows, linkRows, workoutRowsAll, entryRowsAll, setRowsAll, measurementRows, statusRows, settingRows, photoRows, poseRowsAll, imageRowsAll, vbtConfigRows, vbtPresetRows, vbtSessionRows, vbtRepRows] = await Promise.all([
    db.select().from(exercises),
    db.select().from(progressionChains),
    db.select().from(levelCriteria),
    db.select().from(chainSteps),
    db.select().from(exerciseLinks),
    db.select().from(workouts),
    db.select().from(exerciseEntries),
    db.select().from(trainingSets),
    db.select().from(bodyMeasurements),
    db.select().from(physicalStatusLogs),
    db.select().from(settings),
    db.select().from(progressPhotos),
    db.select().from(poseCaptures),
    db.select().from(exerciseImages),
    db.select().from(vbtExerciseConfigs),
    db.select().from(vbtCalibrationPresets),
    db.select().from(vbtSessions),
    db.select().from(vbtReps),
  ]);

  let workoutRows: typeof workoutRowsAll = [];
  let entryRows: typeof entryRowsAll = [];
  let setRows: typeof setRowsAll = [];
  if (domains.has('workouts')) {
    const from = selection.from?.getTime();
    const to = selection.to?.getTime();
    workoutRows = workoutRowsAll.filter((row) => row.endedAt !== null
      && (from === undefined || row.startedAt.getTime() >= from)
      && (to === undefined || row.startedAt.getTime() <= to));
    const workoutIds = new Set(workoutRows.map(({ id }) => id));
    entryRows = entryRowsAll.filter((row) => workoutIds.has(row.workoutId));
    const entryIds = new Set(entryRows.map(({ id }) => id));
    setRows = setRowsAll.filter((row) => entryIds.has(row.entryId));
  }

  const poseDomainRows = domains.has('pose') && selection.includeMedia ? poseRowsAll : [];
  const imageDomainRows = domains.has('images') && selection.includeMedia ? imageRowsAll : [];
  const usedExercises = new Set<string>(entryRows.map(({ exerciseId }) => exerciseId));
  if (domains.has('vbt')) {
    vbtSessionRows.forEach(({ exerciseId }) => usedExercises.add(exerciseId));
    vbtConfigRows.forEach(({ exerciseId }) => usedExercises.add(exerciseId));
    vbtPresetRows.forEach(({ exerciseId }) => { if (exerciseId) usedExercises.add(exerciseId); });
  }
  poseDomainRows.forEach(({ exerciseId }) => { if (exerciseId) usedExercises.add(exerciseId); });
  imageDomainRows.forEach(({ exerciseId }) => usedExercises.add(exerciseId));

  const keptExercises = domains.has('library') ? exerciseRows : exerciseRows.filter(({ id }) => usedExercises.has(id));
  const keptExerciseIds = new Set(keptExercises.map(({ id }) => id));
  const keptChainIds = new Set(keptExercises.flatMap(({ chainId }) => (chainId ? [chainId] : [])));
  const keptChains = domains.has('library') ? chainRows : chainRows.filter(({ id }) => keptChainIds.has(id));
  const keptSetIds = new Set(setRows.map(({ id }) => id));
  const keptSessionIds = domains.has('vbt') ? new Set(vbtSessionRows.map(({ id }) => id)) : new Set<string>();

  const photos = domains.has('photos') && selection.includeMedia
    ? await Promise.all(photoRows.map(async (row) => ({
      ...row,
      takenAt: row.takenAt.toISOString(),
      base64: await getProgressPhotoFile(row.fileName).base64(),
    })))
    : [];
  const poses = await Promise.all(poseDomainRows.map(async (row) => {
    const exerciseId = row.exerciseId && keptExerciseIds.has(row.exerciseId) ? row.exerciseId : null;
    return {
      ...row,
      exerciseId,
      setId: exerciseId && row.setId && keptSetIds.has(row.setId) ? row.setId : null,
      side: row.side === 'left' || row.side === 'right' ? row.side : null,
      mediaKind: row.mediaKind === 'frame' ? 'frame' as const : 'photo' as const,
      capturedAt: row.capturedAt.toISOString(),
      base64: await getPoseCaptureFile(row.fileName).base64(),
    };
  }));
  const images = await Promise.all(imageDomainRows
    .filter((row) => keptExerciseIds.has(row.exerciseId))
    .map(async (row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
      base64: await getExerciseImageFile(row.fileName).base64(),
    })));

  return backupSchema.parse({
    format: 'trackitbetter-backup',
    version: 3,
    exportedAt: new Date().toISOString(),
    data: {
      exercises: keptExercises.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
      progressionChains: keptChains,
      levelCriteria: criteriaRows.filter(({ chainId }) => keptChains.some(({ id }) => id === chainId)),
      workouts: workoutRows.map((row) => ({ ...row, startedAt: row.startedAt.toISOString(), endedAt: row.endedAt?.toISOString() ?? null })),
      exerciseEntries: entryRows,
      trainingSets: setRows.map((row) => ({ ...row, completedAt: row.completedAt?.toISOString() ?? null })),
      bodyMeasurements: domains.has('body') ? measurementRows.map((row) => ({ ...row, measuredAt: row.measuredAt.toISOString() })) : [],
      settings: domains.has('settings') ? settingRows : [],
      progressPhotos: photos,
      poseCaptures: poses,
      exerciseImages: images,
      chainSteps: domains.has('library') ? stepRows.map(stepOut) : [],
      exerciseLinks: domains.has('library') ? linkRows.map(linkOut).filter((row) => keptExerciseIds.has(row.fromId) && keptExerciseIds.has(row.toId)) : [],
      physicalStatus: domains.has('body') ? statusRows.map((row) => ({ ...row, recordedAt: row.recordedAt.toISOString() })) : [],
      vbtExerciseConfigs: domains.has('vbt') ? vbtConfigRows.map((row) => ({ ...row, updatedAt: row.updatedAt.toISOString() })) : [],
      vbtCalibrationPresets: domains.has('vbt') ? vbtPresetRows.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })) : [],
      vbtSessions: domains.has('vbt') ? vbtSessionRows.map((row) => ({ ...row, recordedAt: row.recordedAt.toISOString() })) : [],
      vbtReps: domains.has('vbt') ? vbtRepRows.filter((row) => keptSessionIds.has(row.vbtSessionId)) : [],
    },
  });
}

/** Serialize a fresh local backup as JSON for a file/share workflow. */
export async function exportBackup(scope: BackupScope = { kind: 'full' }): Promise<string> {
  return JSON.stringify(await createBackup(scope), null, 2);
}

/** Parse and fully validate a backup before any database writes are attempted. */
export function parseBackup(input: string): LocalBackup {
  return backupSchema.parse(JSON.parse(input));
}

/**
 * Add a validated backup to local data in one transaction, keeping every local row: rows whose
 * id already exists (an exercise you edited, a workout imported before) are skipped. Settings,
 * photos and pose captures are left out so a merge never changes the device's own setup.
 */
export async function mergeBackup(input: string): Promise<void> {
  const { data } = parseBackup(input);
  const date = (value: string) => new Date(value);
  await initializeDatabase();
  // If either side of an imported pair already exists locally, skip the whole
  // pair. Inserting only the other side would silently turn a complete pair into
  // a half-pair. Fresh pair ids also prevent an imported pair from attaching to
  // a local pair that happens to use the same source id.
  const existingSetIds = new Set((await db.select({ id: trainingSets.id }).from(trainingSets)).map(({ id }) => id));
  const blockedPairs = new Set<string>();
  pairMembers(data.trainingSets).forEach((members, pairId) => {
    if (members.some(({ id }) => existingSetIds.has(id))) blockedPairs.add(pairId);
  });
  const importedSets = regeneratePairIds(data.trainingSets, blockedPairs);
  await db.transaction(async (tx) => {
    await insertInChunks(data.progressionChains, async (rows) => {
      await tx.insert(progressionChains).values(rows).onConflictDoNothing();
    });
    await insertInChunks(data.exercises, async (rows) => {
      await tx.insert(exercises).values(rows.map((row) => ({ ...normalizeExerciseClassification(row), extraCategories: row.extraCategories ?? '[]', createdAt: date(row.createdAt) }))).onConflictDoNothing();
    });
    await insertInChunks(data.levelCriteria, async (rows) => {
      await tx.insert(levelCriteria).values(rows).onConflictDoNothing();
    });
    await insertInChunks(data.workouts, async (rows) => {
      await tx.insert(workouts).values(rows.map((row) => ({
        ...row,
        startedAt: date(row.startedAt),
        endedAt: row.endedAt ? date(row.endedAt) : null,
      }))).onConflictDoNothing();
    });
    await insertInChunks(data.exerciseEntries, async (rows) => {
      await tx.insert(exerciseEntries).values(rows).onConflictDoNothing();
    });
    await insertInChunks(importedSets, async (rows) => {
      await tx.insert(trainingSets).values(rows.map((row) => ({
        ...row,
        note: row.note ?? null,
        completedAt: row.completedAt ? date(row.completedAt) : null,
      }))).onConflictDoNothing();
    });
    await insertInChunks(data.bodyMeasurements, async (rows) => {
      await tx.insert(bodyMeasurements).values(rows.map((row) => ({ ...row, measuredAt: date(row.measuredAt) }))).onConflictDoNothing();
    });
    if ('physicalStatus' in data && data.physicalStatus?.length) {
      await insertInChunks(data.physicalStatus, async (rows) => {
        await tx.insert(physicalStatusLogs).values(rows.map((row) => ({ ...row, recordedAt: date(row.recordedAt) }))).onConflictDoNothing();
      });
    }
    await insertGraph(tx, data, true);
  });
  bumpFinishedVersion();
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Puts a backup's chain steps and relations in, keeping only rows whose chain and exercises exist;
 * a backup without them (older than schema v23) gets its chains rebuilt from exercise.chain_id/level.
 */
async function insertGraph(tx: Tx, data: LocalBackup['data'], merge: boolean): Promise<void> {
  const steps = 'chainSteps' in data ? data.chainSteps : undefined;
  const links = 'exerciseLinks' in data ? data.exerciseLinks ?? [] : [];
  const exerciseIds = new Set((await tx.select({ id: exercises.id }).from(exercises)).map((row) => row.id));
  const chainIds = new Set((await tx.select({ id: progressionChains.id }).from(progressionChains)).map((row) => row.id));
  if (steps) {
    await insertInChunks(steps.filter((row) => chainIds.has(row.chainId) && exerciseIds.has(row.exerciseId)), async (rows) => {
      const values = rows.map((row) => ({ ...row, reachedAt: row.reachedAt ? new Date(row.reachedAt) : null }));
      if (merge) await tx.insert(chainSteps).values(values).onConflictDoNothing();
      else await tx.insert(chainSteps).values(values);
    });
  }
  await insertInChunks(links.filter((row) => exerciseIds.has(row.fromId) && exerciseIds.has(row.toId) && row.fromId !== row.toId), async (rows) => {
    if (merge) await tx.insert(exerciseLinks).values(rows).onConflictDoNothing();
    else await tx.insert(exerciseLinks).values(rows);
  });
  await tx.run(sql.raw(chainStepBackfill));
}

/** Import a backup either by replacing all local data or by merging it in. */
export async function importBackup(input: string, mode: ImportMode = 'replace'): Promise<void> {
  try {
    if (mode === 'merge') await mergeBackup(input);
    else await replaceWithBackup(input);
  } finally {
    // Even a failed restore may have touched rows outside its transaction: reload history caches.
    bumpFinishedVersion();
  }
}

/** Replace all supported local data atomically with the validated backup. */
async function replaceWithBackup(input: string): Promise<void> {
  const backup = parseBackup(input);
  const { data } = backup;
  const photoAssets = 'progressPhotos' in data ? data.progressPhotos : [];
  const poseAssets = 'poseCaptures' in data ? data.poseCaptures ?? [] : [];
  const imageAssets = 'exerciseImages' in data ? data.exerciseImages ?? [] : [];
  const importedSets = regeneratePairIds(data.trainingSets);
  const date = (value: string) => new Date(value);
  await initializeDatabase();
  const oldPhotos = await db.select().from(progressPhotos);
  const oldVideos = await db.select().from(formCheckVideos);
  const oldPoses = await db.select().from(poseCaptures);
  const oldImages = await db.select().from(exerciseImages);
  const oldVbtSessions = await db.select().from(vbtSessions);
  const restoreDir = new Directory(Paths.cache, `tib-photo-restore-${Crypto.randomUUID()}`);
  const installedFiles: File[] = [];
  const stagedPhotos: { id: string; fileName: string; mimeType: string; width: number; height: number; note: string; takenAt: Date }[] = [];
  const stagedPoses: (Omit<(typeof poseAssets)[number], 'base64' | 'capturedAt'> & { capturedAt: Date })[] = [];
  const stagedImages: (Omit<(typeof imageAssets)[number], 'base64' | 'createdAt'> & { createdAt: Date })[] = [];
  await preparePhotoDirectory();
  preparePoseCaptureDirectory();
  prepareExerciseImageDirectory();
  restoreDir.create({ idempotent: true, intermediates: true });
  try {
    for (const [index, photo] of photoAssets.entries()) {
      const extension = photo.fileName.slice(photo.fileName.lastIndexOf('.') + 1).toLowerCase();
      const fileName = `${Crypto.randomUUID()}.${extension}`;
      const stagedFile = new File(restoreDir, `${index}.${extension}`);
      stagedFile.create({ overwrite: true, intermediates: true });
      stagedFile.write(decodeBase64(photo.base64));
      const storedFile = getProgressPhotoFile(fileName);
      await stagedFile.copy(storedFile);
      installedFiles.push(storedFile);
      stagedPhotos.push({
        id: photo.id,
        fileName,
        mimeType: photo.mimeType,
        width: photo.width,
        height: photo.height,
        note: photo.note,
        takenAt: date(photo.takenAt),
      });
    }

    const exerciseIds = new Set(data.exercises.map((exercise) => exercise.id));
    const setIds = new Set(importedSets.map((set) => set.id));
    for (const [index, { base64, capturedAt, ...metadata }] of poseAssets.entries()) {
      const fileName = `${Crypto.randomUUID()}.jpg`;
      const stagedFile = new File(restoreDir, `pose-${index}.jpg`);
      stagedFile.create({ overwrite: true, intermediates: true });
      stagedFile.write(decodeBase64(base64));
      const storedFile = getPoseCaptureFile(fileName);
      await stagedFile.copy(storedFile);
      installedFiles.push(storedFile);
      // A link to an exercise or set the backup does not hold is dropped rather than failing the restore.
      const exerciseId = metadata.exerciseId && exerciseIds.has(metadata.exerciseId) ? metadata.exerciseId : null;
      const setId = exerciseId && metadata.setId && setIds.has(metadata.setId) ? metadata.setId : null;
      stagedPoses.push({ ...metadata, exerciseId, setId, fileName, capturedAt: date(capturedAt) });
    }

    for (const [index, { base64, createdAt, ...metadata }] of imageAssets.entries()) {
      // A picture of an exercise the backup does not hold is left out.
      if (!exerciseIds.has(metadata.exerciseId)) continue;
      const extension = metadata.fileName.slice(metadata.fileName.lastIndexOf('.') + 1).toLowerCase();
      const fileName = `${Crypto.randomUUID()}.${extension}`;
      const stagedFile = new File(restoreDir, `image-${index}.${extension}`);
      stagedFile.create({ overwrite: true, intermediates: true });
      stagedFile.write(decodeBase64(base64));
      const storedFile = getExerciseImageFile(fileName);
      await stagedFile.copy(storedFile);
      installedFiles.push(storedFile);
      stagedImages.push({ ...metadata, fileName, createdAt: date(createdAt) });
    }

    await db.transaction(async (tx) => {
    await tx.delete(trainingSets);
    await tx.delete(exerciseEntries);
    await tx.delete(workouts);
    await tx.delete(bodyMeasurements);
    await tx.delete(physicalStatusLogs);
    await tx.delete(vbtReps);
    await tx.delete(vbtSessions);
    await tx.delete(vbtCalibrationPresets);
    await tx.delete(vbtExerciseConfigs);
    await tx.delete(progressPhotos);
    await tx.delete(poseCaptures);
    await tx.delete(exerciseImages);
    await tx.delete(settings);
    await tx.delete(chainSteps);
    await tx.delete(exerciseLinks);
    await tx.delete(levelCriteria);
    await tx.delete(exercises);
    await tx.delete(progressionChains);

    await insertInChunks(data.progressionChains, async (rows) => {
      await tx.insert(progressionChains).values(rows);
    });
    await insertInChunks(data.exercises, async (rows) => {
      await tx.insert(exercises).values(rows.map((row) => ({
        ...normalizeExerciseClassification(row),
        extraCategories: row.extraCategories ?? '[]',
        createdAt: date(row.createdAt),
      })));
    });
    await insertInChunks(data.levelCriteria, async (rows) => {
      await tx.insert(levelCriteria).values(rows);
    });
    await insertInChunks(data.workouts, async (rows) => {
      await tx.insert(workouts).values(rows.map((row) => ({
        ...row,
        startedAt: date(row.startedAt),
        endedAt: row.endedAt ? date(row.endedAt) : null,
      })));
    });
    await insertInChunks(data.exerciseEntries, async (rows) => {
      await tx.insert(exerciseEntries).values(rows);
    });
    await insertInChunks(importedSets, async (rows) => {
      await tx.insert(trainingSets).values(rows.map((row) => ({
        ...row,
        note: row.note ?? null,
        completedAt: row.completedAt ? date(row.completedAt) : null,
      })));
    });
    await insertInChunks(data.bodyMeasurements, async (rows) => {
      await tx.insert(bodyMeasurements).values(rows.map((row) => ({ ...row, measuredAt: date(row.measuredAt) })));
    });
    if ('physicalStatus' in data && data.physicalStatus?.length) {
      await insertInChunks(data.physicalStatus, async (rows) => {
        await tx.insert(physicalStatusLogs).values(rows.map((row) => ({ ...row, recordedAt: date(row.recordedAt) })));
      });
    }
    if ('vbtExerciseConfigs' in data && data.vbtExerciseConfigs?.length) {
      const validConfigs = data.vbtExerciseConfigs.filter((c) => exerciseIds.has(c.exerciseId));
      await insertInChunks(validConfigs, async (rows) => {
        await tx.insert(vbtExerciseConfigs).values(rows.map((row) => ({ ...row, updatedAt: date(row.updatedAt) })));
      });
    }
    if ('vbtCalibrationPresets' in data && data.vbtCalibrationPresets?.length) {
      await insertInChunks(data.vbtCalibrationPresets, async (rows) => {
        await tx.insert(vbtCalibrationPresets).values(rows.map((row) => ({
          ...row,
          exerciseId: row.exerciseId && exerciseIds.has(row.exerciseId) ? row.exerciseId : null,
          createdAt: date(row.createdAt),
        })));
      });
    }
    if ('vbtSessions' in data && data.vbtSessions?.length) {
      const workoutIds = new Set(data.workouts.map((w) => w.id));
      const validSessions = data.vbtSessions.filter((s) => exerciseIds.has(s.exerciseId));
      const validSessionIds = new Set(validSessions.map((s) => s.id));
      await insertInChunks(validSessions, async (rows) => {
        await tx.insert(vbtSessions).values(rows.map((row) => ({
          ...row,
          excludedRepCount: row.excludedRepCount ?? 0,
          trimStartMs: row.trimStartMs ?? null,
          trimEndMs: row.trimEndMs ?? null,
          setId: row.setId && setIds.has(row.setId) ? row.setId : null,
          workoutId: row.workoutId && workoutIds.has(row.workoutId) ? row.workoutId : null,
          recordedAt: date(row.recordedAt),
        })));
      });
      if ('vbtReps' in data && data.vbtReps?.length) {
        const validReps = data.vbtReps.filter((r) => validSessionIds.has(r.vbtSessionId));
        await insertInChunks(validReps, async (rows) => {
          await tx.insert(vbtReps).values(rows.map((row) => ({
            ...row,
            excluded: row.excluded ?? false,
          })));
        });
      }
    }
    await insertInChunks(data.settings, async (rows) => {
      await tx.insert(settings).values(rows);
    });
    await insertGraph(tx, data, false);
      await insertInChunks(stagedPhotos, async (rows) => {
        await tx.insert(progressPhotos).values(rows);
      });
      await insertInChunks(stagedPoses, async (rows) => {
        await tx.insert(poseCaptures).values(rows);
      });
      await insertInChunks(stagedImages, async (rows) => {
        await tx.insert(exerciseImages).values(rows);
      });
    });
  } catch (error) {
    installedFiles.forEach((file) => { if (file.exists) file.delete(); });
    throw error;
  } finally {
    if (restoreDir.exists) restoreDir.delete();
  }
  oldPhotos.forEach((photo) => {
    const file = getProgressPhotoFile(photo.fileName);
    if (file.exists) file.delete();
  });
  oldImages.forEach((image) => {
    const file = getExerciseImageFile(image.fileName);
    if (file.exists) file.delete();
  });
  oldPoses.forEach((capture) => {
    const file = getPoseCaptureFile(capture.fileName);
    if (file.exists) file.delete();
  });
  oldVideos.forEach((video) => {
    const file = getFormCheckVideoFile(video.fileName);
    if (file.exists) file.delete();
  });
  oldVbtSessions.forEach((session) => {
    const track = getVbtTrackFile(session.trackFileName);
    if (track.exists) track.delete();
    if (session.videoFileName) {
      const video = getVbtVideoFile(session.videoFileName);
      if (video.exists) video.delete();
    }
  });
  retestInputsChanged();
}
