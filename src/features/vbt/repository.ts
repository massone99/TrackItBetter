import { and, desc, eq, inArray } from 'drizzle-orm';
import * as Crypto from 'expo-crypto';
import { db, initializeDatabase } from '../../db/client';
import {
  exercises,
  exerciseEntries,
  trainingSets,
  vbtCalibrationPresets,
  vbtExerciseConfigs,
  vbtReps,
  vbtSessions,
  workouts,
} from '../../db/schema';
import {
  analyzeVbtTrack,
  DEFAULT_SEEDED_VBT_ARCHETYPES,
  defaultConfigForExercise,
  type CalibrationInput,
  type CalibrationMode,
  type CalibrationValidity,
  type FilterMethod,
  type LoadVelocityPoint,
  type ManualRepBoundary,
  type RepJointMetrics,
  type StartDirection,
  type TrackedPointSource,
  type TrackingTarget,
  type VbtAnalysisOptions,
  type VbtArchetype,
  type VbtExerciseConfig,
  type VbtQualityFlag,
  type VbtRawTrack,
  type VbtRep,
  type VbtRepClassification,
  type VbtSessionAnalysis,
} from '../../domain/vbt';
import { serializeClusterSet, type ClusterSetData } from '../../domain/clusterSet';
import {
  cleanOrphanVbtFiles,
  cleanVbtPreviewCache,
  deleteVbtFiles,
  getVbtFileSizeBytes,
  getVbtStorageSummary,
  getVbtVideoFile,
  readVbtTrackJson,
  vbtVideoExists,
  writeVbtTrackJson,
  type VbtStorageSummary,
} from './storage';

export interface StoredVbtExerciseConfig extends VbtExerciseConfig {
  id: string | null;
  exerciseId: string;
  enabled: boolean;
  isDefaultSeeded: boolean;
}

export type VbtCalibrationPreset = typeof vbtCalibrationPresets.$inferSelect;

export interface VbtSessionSummary {
  id: string;
  exerciseId: string;
  exerciseName: string;
  setId: string | null;
  workoutId: string | null;
  apparatusId: string | null;
  archetype: VbtArchetype;
  trackedPoint: TrackedPointSource;
  externalLoadKg: number;
  bodyweightKg: number | null;
  netLoadKg: number | null;
  calibrationMode: CalibrationMode;
  pixelsPerMeter: number | null;
  calibrationValidity: CalibrationValidity;
  filterMethod: FilterMethod;
  fpsMeasured: number;
  isVariableFrameRate: boolean;
  qualityScore: number;
  qualityFlags: VbtQualityFlag[];
  strictRepCount: number;
  partialRepCount: number;
  failedRepCount: number;
  uncertainRepCount: number;
  excludedRepCount: number;
  trimStartMs: number | null;
  trimEndMs: number | null;
  fastestMeanVelocityMs: number | null;
  fastestMeanVelocityNorm: number | null;
  velocityLossPct: number | null;
  videoFileName: string | null;
  videoUri: string | null;
  trackFileName: string;
  durationMs: number;
  note: string;
  recordedAt: Date;
}

export interface VbtSessionDetail extends VbtSessionSummary {
  reps: VbtRep[];
}

export interface VbtSessionMediaItem extends VbtSessionSummary {
  videoExists: boolean;
  videoSizeBytes: number;
  trackSizeBytes: number;
}

export interface SetVbtBadge {
  sessionId: string;
  strictReps: number;
  totalReps: number;
  fastestMeanVelocityMs: number | null;
  fastestMeanVelocityNorm: number | null;
  velocityLossPct: number | null;
}

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function getVbtExerciseConfig(exerciseId: string): Promise<StoredVbtExerciseConfig> {
  await initializeDatabase();
  const [row] = await db
    .select()
    .from(vbtExerciseConfigs)
    .where(eq(vbtExerciseConfigs.exerciseId, exerciseId))
    .limit(1);

  const isSeeded = exerciseId in DEFAULT_SEEDED_VBT_ARCHETYPES;
  if (!row) {
    return {
      ...defaultConfigForExercise(exerciseId),
      id: null,
      exerciseId,
      enabled: isSeeded,
      isDefaultSeeded: isSeeded,
    };
  }

  return {
    id: row.id,
    exerciseId: row.exerciseId,
    enabled: row.enabled,
    isDefaultSeeded: isSeeded,
    archetype: row.archetype as VbtArchetype,
    trackingTarget: row.trackingTarget as TrackingTarget,
    preferredTrackedPoint: row.preferredTrackedPoint as TrackedPointSource,
    startDirection: row.startDirection as StartDirection,
    minRomRatio: row.minRomRatio,
    minPhaseDurationMs: row.minPhaseDurationMs,
    extensionAngleDeg: row.extensionAngleDeg,
    flexionAngleDeg: row.flexionAngleDeg,
    velocityLossThresholdPct: row.velocityLossThresholdPct,
    filterMethod: row.filterMethod as FilterMethod,
    cutoffHz: row.cutoffHz,
    swingThresholdRatio: row.swingThresholdRatio,
  };
}

export async function listVbtExerciseConfigs(): Promise<StoredVbtExerciseConfig[]> {
  await initializeDatabase();
  const rows = await db.select().from(vbtExerciseConfigs);
  const byExercise = new Map<string, StoredVbtExerciseConfig>();

  for (const [exerciseId] of Object.entries(DEFAULT_SEEDED_VBT_ARCHETYPES)) {
    byExercise.set(exerciseId, {
      ...defaultConfigForExercise(exerciseId),
      id: null,
      exerciseId,
      enabled: true,
      isDefaultSeeded: true,
    });
  }

  for (const row of rows) {
    byExercise.set(row.exerciseId, {
      id: row.id,
      exerciseId: row.exerciseId,
      enabled: row.enabled,
      isDefaultSeeded: row.exerciseId in DEFAULT_SEEDED_VBT_ARCHETYPES,
      archetype: row.archetype as VbtArchetype,
      trackingTarget: row.trackingTarget as TrackingTarget,
      preferredTrackedPoint: row.preferredTrackedPoint as TrackedPointSource,
      startDirection: row.startDirection as StartDirection,
      minRomRatio: row.minRomRatio,
      minPhaseDurationMs: row.minPhaseDurationMs,
      extensionAngleDeg: row.extensionAngleDeg,
      flexionAngleDeg: row.flexionAngleDeg,
      velocityLossThresholdPct: row.velocityLossThresholdPct,
      filterMethod: row.filterMethod as FilterMethod,
      cutoffHz: row.cutoffHz,
      swingThresholdRatio: row.swingThresholdRatio,
    });
  }

  return [...byExercise.values()];
}

export async function saveVbtExerciseConfig(
  exerciseId: string,
  config: VbtExerciseConfig & { enabled: boolean },
): Promise<void> {
  await initializeDatabase();
  const [existing] = await db
    .select({ id: vbtExerciseConfigs.id })
    .from(vbtExerciseConfigs)
    .where(eq(vbtExerciseConfigs.exerciseId, exerciseId))
    .limit(1);

  const values = {
    exerciseId,
    enabled: config.enabled,
    archetype: config.archetype,
    trackingTarget: config.trackingTarget,
    preferredTrackedPoint: config.preferredTrackedPoint,
    startDirection: config.startDirection,
    minRomRatio: config.minRomRatio,
    minPhaseDurationMs: config.minPhaseDurationMs,
    extensionAngleDeg: config.extensionAngleDeg,
    flexionAngleDeg: config.flexionAngleDeg,
    velocityLossThresholdPct: config.velocityLossThresholdPct,
    filterMethod: config.filterMethod,
    cutoffHz: config.cutoffHz,
    swingThresholdRatio: config.swingThresholdRatio,
    updatedAt: new Date(),
  };

  if (existing) {
    await db.update(vbtExerciseConfigs).set(values).where(eq(vbtExerciseConfigs.id, existing.id));
  } else {
    await db.insert(vbtExerciseConfigs).values({ id: Crypto.randomUUID(), ...values });
  }
}

export async function listCalibrationPresets(exerciseId?: string | null): Promise<VbtCalibrationPreset[]> {
  await initializeDatabase();
  const rows = await db.select().from(vbtCalibrationPresets).orderBy(desc(vbtCalibrationPresets.createdAt));
  if (!exerciseId) return rows;
  return rows.filter((r) => r.exerciseId === null || r.exerciseId === exerciseId);
}

export async function saveCalibrationPreset(input: {
  name: string;
  exerciseId?: string | null;
  apparatusId?: string | null;
  mode: CalibrationMode;
  pixelsPerMeter: number | null;
  referenceLengthMm?: number | null;
  p1X?: number | null;
  p1Y?: number | null;
  p2X?: number | null;
  p2Y?: number | null;
  plateDiameterMm?: number | null;
  athleteHeightCm?: number | null;
  cameraTiltDeg?: number | null;
  validity: CalibrationValidity;
}): Promise<string> {
  await initializeDatabase();
  const id = Crypto.randomUUID();
  await db.insert(vbtCalibrationPresets).values({
    id,
    name: input.name.trim(),
    exerciseId: input.exerciseId ?? null,
    apparatusId: input.apparatusId ?? null,
    mode: input.mode,
    pixelsPerMeter: input.pixelsPerMeter,
    referenceLengthMm: input.referenceLengthMm ?? null,
    p1X: input.p1X ?? null,
    p1Y: input.p1Y ?? null,
    p2X: input.p2X ?? null,
    p2Y: input.p2Y ?? null,
    plateDiameterMm: input.plateDiameterMm ?? null,
    athleteHeightCm: input.athleteHeightCm ?? null,
    cameraTiltDeg: input.cameraTiltDeg ?? null,
    validity: input.validity,
    createdAt: new Date(),
  });
  return id;
}

export async function deleteCalibrationPreset(id: string): Promise<void> {
  await initializeDatabase();
  await db.delete(vbtCalibrationPresets).where(eq(vbtCalibrationPresets.id, id));
}

function mapRepRowToDomain(row: typeof vbtReps.$inferSelect): VbtRep {
  return {
    repIndex: row.repIndex,
    classification: row.classification as VbtRepClassification,
    startMs: row.startMs,
    concentricStartMs: row.concentricStartMs,
    concentricEndMs: row.concentricEndMs,
    isometricPauseStartMs: row.isometricPauseSec > 0 ? row.concentricEndMs : null,
    isometricPauseEndMs: row.isometricPauseSec > 0 ? row.eccentricStartMs : null,
    eccentricStartMs: row.eccentricStartMs,
    eccentricEndMs: row.eccentricEndMs,
    endMs: row.endMs,
    concentricDurationSec: row.concentricDurationSec,
    eccentricDurationSec: row.eccentricDurationSec,
    isometricPauseSec: row.isometricPauseSec,
    totalDurationSec: row.totalDurationSec,
    verticalDisplacementM: row.verticalDisplacementM,
    romM: row.romM,
    romNormalized: row.romNormalized,
    meanConcentricVelocityMs: row.meanConcentricVelocityMs,
    peakConcentricVelocityMs: row.peakConcentricVelocityMs,
    meanEccentricVelocityMs: row.meanEccentricVelocityMs,
    meanConcentricVelocityNorm: row.meanConcentricVelocityNorm,
    peakConcentricVelocityNorm: row.peakConcentricVelocityNorm,
    meanEccentricVelocityNorm: row.meanEccentricVelocityNorm,
    velocityLossPct: row.velocityLossPct,
    horizontalSwingM: row.horizontalSwingM,
    horizontalSwingNorm: row.horizontalSwingNorm,
    jointMetrics: parseJson<RepJointMetrics>(row.jointMetricsJson, {}),
    qualityFlags: parseJson<VbtQualityFlag[]>(row.qualityFlagsJson, []),
    manualEdited: row.manualEdited,
    excluded: row.excluded,
  };
}

function buildRepInsertRows(vbtSessionId: string, reps: readonly VbtRep[]): (typeof vbtReps.$inferInsert)[] {
  return reps.map((rep) => ({
    id: Crypto.randomUUID(),
    vbtSessionId,
    repIndex: rep.repIndex,
    classification: rep.classification,
    startMs: Math.round(rep.startMs),
    concentricStartMs: Math.round(rep.concentricStartMs),
    concentricEndMs: Math.round(rep.concentricEndMs),
    eccentricStartMs: Math.round(rep.eccentricStartMs),
    eccentricEndMs: Math.round(rep.eccentricEndMs),
    endMs: Math.round(rep.endMs),
    concentricDurationSec: rep.concentricDurationSec,
    eccentricDurationSec: rep.eccentricDurationSec,
    isometricPauseSec: rep.isometricPauseSec,
    totalDurationSec: rep.totalDurationSec,
    verticalDisplacementM: rep.verticalDisplacementM,
    romM: rep.romM,
    romNormalized: rep.romNormalized,
    meanConcentricVelocityMs: rep.meanConcentricVelocityMs,
    peakConcentricVelocityMs: rep.peakConcentricVelocityMs,
    meanEccentricVelocityMs: rep.meanEccentricVelocityMs,
    meanConcentricVelocityNorm: rep.meanConcentricVelocityNorm,
    peakConcentricVelocityNorm: rep.peakConcentricVelocityNorm,
    meanEccentricVelocityNorm: rep.meanEccentricVelocityNorm,
    velocityLossPct: rep.velocityLossPct,
    horizontalSwingM: rep.horizontalSwingM,
    horizontalSwingNorm: rep.horizontalSwingNorm,
    jointMetricsJson: JSON.stringify(rep.jointMetrics),
    qualityFlagsJson: JSON.stringify(rep.qualityFlags),
    manualEdited: rep.manualEdited,
    excluded: Boolean(rep.excluded),
  }));
}

export async function saveVbtSession(input: {
  exerciseId: string;
  setId?: string | null;
  workoutId?: string | null;
  apparatusId?: string | null;
  externalLoadKg?: number;
  bodyweightKg?: number | null;
  netLoadKg?: number | null;
  videoFileName?: string | null;
  note?: string;
  recordedAt?: Date;
  rawTrack: VbtRawTrack;
  analysis: VbtSessionAnalysis;
}): Promise<string> {
  await initializeDatabase();
  const id = Crypto.randomUUID();
  const trackFileName = `${id}.json`;
  await writeVbtTrackJson(trackFileName, input.rawTrack);

  try {
    await db.transaction(async (tx) => {
      await tx.insert(vbtSessions).values({
        id,
        exerciseId: input.exerciseId,
        setId: input.setId ?? null,
        workoutId: input.workoutId ?? null,
        apparatusId: input.apparatusId ?? null,
        archetype: input.analysis.archetype,
        trackedPoint: input.analysis.trackedPoint,
        externalLoadKg: input.externalLoadKg ?? 0,
        bodyweightKg: input.bodyweightKg ?? null,
        netLoadKg: input.netLoadKg ?? null,
        calibrationMode: input.analysis.calibration.mode,
        pixelsPerMeter: input.analysis.calibration.pixelsPerMeter,
        calibrationValidity: input.analysis.calibration.validity,
        filterMethod: input.analysis.filterMethod,
        fpsMeasured: input.analysis.quality.avgFps,
        isVariableFrameRate: input.analysis.quality.isVariableFrameRate,
        qualityScore: input.analysis.quality.score,
        qualityFlagsJson: JSON.stringify(input.analysis.quality.flags),
        strictRepCount: input.analysis.strictRepCount,
        partialRepCount: input.analysis.partialRepCount,
        failedRepCount: input.analysis.failedRepCount,
        uncertainRepCount: input.analysis.uncertainRepCount,
        excludedRepCount: input.analysis.excludedRepCount,
        trimStartMs: input.analysis.trimStartMs,
        trimEndMs: input.analysis.trimEndMs,
        fastestMeanVelocityMs: input.analysis.fastestMeanVelocityMs,
        fastestMeanVelocityNorm: input.analysis.fastestMeanVelocityNorm,
        velocityLossPct: input.analysis.setVelocityLossPct,
        videoFileName: input.videoFileName ?? null,
        trackFileName,
        durationMs: Math.round(input.rawTrack.durationMs),
        note: input.note?.trim() ?? '',
        recordedAt: input.recordedAt ?? new Date(),
      });
      const repRows = buildRepInsertRows(id, input.analysis.reps);
      if (repRows.length > 0) {
        await tx.insert(vbtReps).values(repRows);
      }
    });
  } catch (error) {
    // Save-first: never delete the athlete's recorded video if DB insertion fails.
    deleteVbtFiles(trackFileName, null);
    throw error;
  }

  return id;
}

function toSessionSummary(
  row: typeof vbtSessions.$inferSelect,
  exerciseName: string,
): VbtSessionSummary {
  return {
    id: row.id,
    exerciseId: row.exerciseId,
    exerciseName,
    setId: row.setId,
    workoutId: row.workoutId,
    apparatusId: row.apparatusId,
    archetype: row.archetype as VbtArchetype,
    trackedPoint: row.trackedPoint as TrackedPointSource,
    externalLoadKg: row.externalLoadKg,
    bodyweightKg: row.bodyweightKg,
    netLoadKg: row.netLoadKg,
    calibrationMode: row.calibrationMode as CalibrationMode,
    pixelsPerMeter: row.pixelsPerMeter,
    calibrationValidity: row.calibrationValidity as CalibrationValidity,
    filterMethod: row.filterMethod as FilterMethod,
    fpsMeasured: row.fpsMeasured,
    isVariableFrameRate: row.isVariableFrameRate,
    qualityScore: row.qualityScore,
    qualityFlags: parseJson<VbtQualityFlag[]>(row.qualityFlagsJson, []),
    strictRepCount: row.strictRepCount,
    partialRepCount: row.partialRepCount,
    failedRepCount: row.failedRepCount,
    uncertainRepCount: row.uncertainRepCount,
    excludedRepCount: row.excludedRepCount,
    trimStartMs: row.trimStartMs,
    trimEndMs: row.trimEndMs,
    fastestMeanVelocityMs: row.fastestMeanVelocityMs,
    fastestMeanVelocityNorm: row.fastestMeanVelocityNorm,
    velocityLossPct: row.velocityLossPct,
    videoFileName: row.videoFileName,
    videoUri: row.videoFileName ? getVbtVideoFile(row.videoFileName).uri : null,
    trackFileName: row.trackFileName,
    durationMs: row.durationMs,
    note: row.note,
    recordedAt: row.recordedAt,
  };
}

export async function listVbtSessions(filter: { exerciseId?: string; setId?: string; limit?: number } = {}): Promise<VbtSessionSummary[]> {
  await initializeDatabase();
  const rows = await db
    .select({ session: vbtSessions, exerciseName: exercises.name })
    .from(vbtSessions)
    .innerJoin(exercises, eq(vbtSessions.exerciseId, exercises.id))
    .where(
      and(
        filter.exerciseId ? eq(vbtSessions.exerciseId, filter.exerciseId) : undefined,
        filter.setId ? eq(vbtSessions.setId, filter.setId) : undefined,
      ),
    )
    .orderBy(desc(vbtSessions.recordedAt))
    .limit(filter.limit ?? 50);

  return rows.map((r) => toSessionSummary(r.session, r.exerciseName));
}

export async function getVbtSession(id: string): Promise<VbtSessionDetail | null> {
  await initializeDatabase();
  const [row] = await db
    .select({ session: vbtSessions, exerciseName: exercises.name })
    .from(vbtSessions)
    .innerJoin(exercises, eq(vbtSessions.exerciseId, exercises.id))
    .where(eq(vbtSessions.id, id))
    .limit(1);
  if (!row) return null;

  const repRows = await db
    .select()
    .from(vbtReps)
    .where(eq(vbtReps.vbtSessionId, id))
    .orderBy(vbtReps.repIndex);

  return {
    ...toSessionSummary(row.session, row.exerciseName),
    reps: repRows.map(mapRepRowToDomain),
  };
}

export async function recomputeStoredVbtSession(
  id: string,
  calibrationInput: CalibrationInput,
  config: VbtExerciseConfig,
  manualBoundaries?: readonly ManualRepBoundary[],
  options?: VbtAnalysisOptions,
): Promise<VbtSessionAnalysis | null> {
  const detail = await getVbtSession(id);
  if (!detail) return null;
  const rawTrack = await readVbtTrackJson(detail.trackFileName);
  if (!rawTrack) return null;

  const effectiveOptions: VbtAnalysisOptions = {
    trimStartMs: options && 'trimStartMs' in options ? options.trimStartMs : detail.trimStartMs,
    trimEndMs: options && 'trimEndMs' in options ? options.trimEndMs : detail.trimEndMs,
    referenceRepIndex: options?.referenceRepIndex,
    clusterPauseThresholdSec: options?.clusterPauseThresholdSec,
  };
  const analysis = analyzeVbtTrack(rawTrack, calibrationInput, config, manualBoundaries, effectiveOptions);

  await db.transaction(async (tx) => {
    await tx
      .update(vbtSessions)
      .set({
        archetype: analysis.archetype,
        trackedPoint: analysis.trackedPoint,
        calibrationMode: analysis.calibration.mode,
        pixelsPerMeter: analysis.calibration.pixelsPerMeter,
        calibrationValidity: analysis.calibration.validity,
        filterMethod: analysis.filterMethod,
        qualityScore: analysis.quality.score,
        qualityFlagsJson: JSON.stringify(analysis.quality.flags),
        strictRepCount: analysis.strictRepCount,
        partialRepCount: analysis.partialRepCount,
        failedRepCount: analysis.failedRepCount,
        uncertainRepCount: analysis.uncertainRepCount,
        excludedRepCount: analysis.excludedRepCount,
        trimStartMs: analysis.trimStartMs,
        trimEndMs: analysis.trimEndMs,
        fastestMeanVelocityMs: analysis.fastestMeanVelocityMs,
        fastestMeanVelocityNorm: analysis.fastestMeanVelocityNorm,
        velocityLossPct: analysis.setVelocityLossPct,
      })
      .where(eq(vbtSessions.id, id));
    await tx.delete(vbtReps).where(eq(vbtReps.vbtSessionId, id));
    const repRows = buildRepInsertRows(id, analysis.reps);
    if (repRows.length > 0) await tx.insert(vbtReps).values(repRows);
  });

  return analysis;
}

export async function deleteVbtSession(id: string): Promise<void> {
  await initializeDatabase();
  const [row] = await db
    .select({ trackFileName: vbtSessions.trackFileName, videoFileName: vbtSessions.videoFileName })
    .from(vbtSessions)
    .where(eq(vbtSessions.id, id))
    .limit(1);
  await db.delete(vbtSessions).where(eq(vbtSessions.id, id));
  if (row) deleteVbtFiles(row.trackFileName, row.videoFileName);
}

/**
 * Deletes only the recorded `.mp4` video file for a session while preserving all
 * database metrics, rep rows, and lightweight pose track JSON (skeleton replay stays intact).
 */
export async function deleteVbtSessionVideoOnly(id: string): Promise<number> {
  await initializeDatabase();
  const [row] = await db
    .select({ videoFileName: vbtSessions.videoFileName })
    .from(vbtSessions)
    .where(eq(vbtSessions.id, id))
    .limit(1);
  if (!row?.videoFileName) return 0;
  const freedBytes = getVbtFileSizeBytes('video', row.videoFileName);
  await db
    .update(vbtSessions)
    .set({ videoFileName: null })
    .where(eq(vbtSessions.id, id));
  deleteVbtFiles(null, row.videoFileName);
  return freedBytes;
}

/** Strips `.mp4` video files for sessions older than `days` days while preserving metrics & pose tracks. */
export async function deleteVbtVideosOlderThan(days: number): Promise<{ strippedCount: number; freedBytes: number }> {
  await initializeDatabase();
  const cutoffMs = Date.now() - Math.max(0, days) * 86_400_000;
  const rows = await db
    .select({ id: vbtSessions.id, videoFileName: vbtSessions.videoFileName, recordedAt: vbtSessions.recordedAt })
    .from(vbtSessions);

  let strippedCount = 0;
  let freedBytes = 0;
  for (const r of rows) {
    if (!r.videoFileName) continue;
    if (r.recordedAt.getTime() > cutoffMs) continue;
    const sz = getVbtFileSizeBytes('video', r.videoFileName);
    await db
      .update(vbtSessions)
      .set({ videoFileName: null })
      .where(eq(vbtSessions.id, r.id));
    deleteVbtFiles(null, r.videoFileName);
    strippedCount += 1;
    freedBytes += sz;
  }
  return { strippedCount, freedBytes };
}

/** Replaces the stored raw pose track after re-running native video inference and recomputes all session metrics. */
export async function replaceVbtSessionTrackAndRecompute(
  id: string,
  rawTrack: VbtRawTrack,
  calibrationInput: CalibrationInput,
  config: VbtExerciseConfig,
): Promise<VbtSessionAnalysis | null> {
  const detail = await getVbtSession(id);
  if (!detail) return null;
  await writeVbtTrackJson(detail.trackFileName, rawTrack);
  const analysis = analyzeVbtTrack(rawTrack, calibrationInput, config);

  await db.transaction(async (tx) => {
    await tx
      .update(vbtSessions)
      .set({
        archetype: analysis.archetype,
        trackedPoint: analysis.trackedPoint,
        calibrationMode: analysis.calibration.mode,
        pixelsPerMeter: analysis.calibration.pixelsPerMeter,
        calibrationValidity: analysis.calibration.validity,
        filterMethod: analysis.filterMethod,
        fpsMeasured: analysis.quality.avgFps,
        isVariableFrameRate: analysis.quality.isVariableFrameRate,
        qualityScore: analysis.quality.score,
        qualityFlagsJson: JSON.stringify(analysis.quality.flags),
        strictRepCount: analysis.strictRepCount,
        partialRepCount: analysis.partialRepCount,
        failedRepCount: analysis.failedRepCount,
        uncertainRepCount: analysis.uncertainRepCount,
        excludedRepCount: analysis.excludedRepCount,
        trimStartMs: analysis.trimStartMs,
        trimEndMs: analysis.trimEndMs,
        fastestMeanVelocityMs: analysis.fastestMeanVelocityMs,
        fastestMeanVelocityNorm: analysis.fastestMeanVelocityNorm,
        velocityLossPct: analysis.setVelocityLossPct,
        durationMs: Math.round(rawTrack.durationMs),
      })
      .where(eq(vbtSessions.id, id));
    await tx.delete(vbtReps).where(eq(vbtReps.vbtSessionId, id));
    const repRows = buildRepInsertRows(id, analysis.reps);
    if (repRows.length > 0) await tx.insert(vbtReps).values(repRows);
  });

  return analysis;
}

export async function listVbtMediaSessions(limit = 500): Promise<VbtSessionMediaItem[]> {
  const list = await listVbtSessions({ limit });
  return list.map((s) => ({
    ...s,
    videoExists: vbtVideoExists(s.videoFileName),
    videoSizeBytes: getVbtFileSizeBytes('video', s.videoFileName),
    trackSizeBytes: getVbtFileSizeBytes('track', s.trackFileName),
  }));
}

export async function getVbtStorageOverview(): Promise<VbtStorageSummary> {
  await initializeDatabase();
  const rows = await db
    .select({ trackFileName: vbtSessions.trackFileName, videoFileName: vbtSessions.videoFileName })
    .from(vbtSessions);
  const tracks = new Set(rows.map((r) => r.trackFileName));
  const videos = new Set(rows.map((r) => r.videoFileName).filter((v): v is string => Boolean(v)));
  return getVbtStorageSummary(tracks, videos);
}

export async function cleanOrphanVbtStorage(): Promise<{ removedCount: number; freedBytes: number }> {
  await initializeDatabase();
  const rows = await db
    .select({ trackFileName: vbtSessions.trackFileName, videoFileName: vbtSessions.videoFileName })
    .from(vbtSessions);
  const tracks = new Set(rows.map((r) => r.trackFileName));
  const videos = new Set(rows.map((r) => r.videoFileName).filter((v): v is string => Boolean(v)));
  const cleaned = cleanOrphanVbtFiles(tracks, videos);
  cleanVbtPreviewCache();
  return cleaned;
}

export async function getVbtBadgesForSetIds(setIds: readonly string[]): Promise<Map<string, SetVbtBadge>> {
  const map = new Map<string, SetVbtBadge>();
  if (setIds.length === 0) return map;
  await initializeDatabase();
  const rows = await db
    .select()
    .from(vbtSessions)
    .where(inArray(vbtSessions.setId, [...setIds]))
    .orderBy(desc(vbtSessions.recordedAt));

  for (const r of rows) {
    if (!r.setId || map.has(r.setId)) continue;
    map.set(r.setId, {
      sessionId: r.id,
      strictReps: r.strictRepCount,
      totalReps: r.strictRepCount + r.partialRepCount + r.failedRepCount + r.uncertainRepCount,
      fastestMeanVelocityMs: r.fastestMeanVelocityMs,
      fastestMeanVelocityNorm: r.fastestMeanVelocityNorm,
      velocityLossPct: r.velocityLossPct,
    });
  }
  return map;
}

export interface SetVbtContext {
  setId: string;
  workoutId: string;
  exerciseId: string;
  exerciseName: string;
  apparatusId: string | null;
  addedLoadKg: number;
  bodyweightKg: number | null;
  assistKg: number | null;
  netLoadKg: number | null;
}

export async function getSetVbtContext(setId: string): Promise<SetVbtContext | null> {
  await initializeDatabase();
  const [row] = await db
    .select({
      setId: trainingSets.id,
      workoutId: workouts.id,
      exerciseId: exercises.id,
      exerciseName: exercises.name,
      apparatusId: exerciseEntries.apparatusId,
      addedLoadKg: trainingSets.addedLoadKg,
      assistKg: trainingSets.assistKg,
      bodyweightKg: workouts.bodyweightKg,
    })
    .from(trainingSets)
    .innerJoin(exerciseEntries, eq(trainingSets.entryId, exerciseEntries.id))
    .innerJoin(workouts, eq(exerciseEntries.workoutId, workouts.id))
    .innerJoin(exercises, eq(exerciseEntries.exerciseId, exercises.id))
    .where(eq(trainingSets.id, setId))
    .limit(1);
  if (!row) return null;
  const bw = row.bodyweightKg ?? null;
  const net = (bw ?? 0) + row.addedLoadKg - (row.assistKg ?? 0);
  return {
    ...row,
    netLoadKg: bw !== null || row.addedLoadKg > 0 ? net : null,
  };
}

export async function applyVbtResultToSet(
  setId: string,
  repsCount: number,
  summaryNote: string,
  cluster?: ClusterSetData | null,
): Promise<void> {
  await initializeDatabase();
  const [existing] = await db
    .select({ note: trainingSets.note })
    .from(trainingSets)
    .where(eq(trainingSets.id, setId))
    .limit(1);
  if (!existing) return;
  const nextNote = existing.note && !existing.note.includes('VBT:')
    ? `${existing.note} · ${summaryNote}`
    : summaryNote;
  const patch: Partial<typeof trainingSets.$inferInsert> = {
    reps: Math.max(0, Math.round(repsCount)),
    note: nextNote,
  };
  if (cluster !== undefined) {
    patch.cluster = serializeClusterSet(cluster);
  }
  await db
    .update(trainingSets)
    .set(patch)
    .where(eq(trainingSets.id, setId));
}

export async function getVbtLoadVelocityPoints(
  exerciseId: string,
  apparatusId?: string | null,
): Promise<LoadVelocityPoint[]> {
  await initializeDatabase();
  const rows = await db
    .select()
    .from(vbtSessions)
    .where(eq(vbtSessions.exerciseId, exerciseId))
    .orderBy(desc(vbtSessions.recordedAt));

  const points: LoadVelocityPoint[] = [];
  for (const r of rows) {
    if (apparatusId !== undefined && r.apparatusId !== apparatusId) continue;
    if (r.calibrationValidity === 'invalid' || r.calibrationValidity === 'uncalibrated') continue;
    if (r.fastestMeanVelocityMs === null || r.netLoadKg === null) continue;
    points.push({
      sessionId: r.id,
      recordedAtMs: r.recordedAt.getTime(),
      netLoadKg: r.netLoadKg,
      fastestMeanVelocityMs: r.fastestMeanVelocityMs,
      meanVelocityMs: r.fastestMeanVelocityMs,
    });
  }
  return points;
}
