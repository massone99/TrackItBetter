import { isRepsPlan, pendingTimedPairs, timedHolds, timedRestAfter, timedRounds, timedSideAt, timedSidesFor, type TimedMethodPlan } from '../../domain/timedMethod';
import { isValidFormRating } from '../../domain/formRating';
import { readHardRpe, readCompareMode } from '../../shared/settings/preferences';
import { isMobilityExercise } from '../exercises/categories';
import { and, asc, count, desc, eq, gt, gte, inArray, isNotNull, isNull, like, lt, max, ne, or, sql } from 'drizzle-orm';
import * as Crypto from 'expo-crypto';
import { db, initializeDatabase } from '../../db/client';
import { bumpFinishedVersion } from '../../db/cache';
import { bodyMeasurements, exerciseEntries, exercises, formCheckVideos, poseCaptures, settings, trainingSets, vbtSessions, workouts } from '../../db/schema';
import { deleteFormCheckVideosForSets, deleteClipFilesIfUnused, releaseClipFiles, retainClipFiles } from '../media/formVideos';
import { countPoseCapturesBySet } from '../pose/repository';
import { isValidRpe } from '../../domain/rpe';
import { isLoadMetric, measureOf } from '../../domain/userProgram';
import { hasTempo } from '../../domain/progressionMethods';
import { cleanTempo } from '../../domain/tempo';
import { readExerciseTempo } from '../tempo/exerciseTempo';
import type { SetKind } from './restDefaults';
import { formatSupersetType, type SupersetRest } from './superset';
import { groupSets, completedSetCount, validatePairs } from '../../domain/setPairs';
import { countHardSets, type HardSetCount } from '../../domain/hardSets';
import { legacyWorkoutGroups, parseWorkoutGroupLayout, type WorkoutGroupLayout } from './workoutGroups';
import { blockAfterMove, blockOf, sortByBlock, type Block } from '../../domain/blocks';
import { noteSwitches, switchesOf } from './exerciseSwitches';
import { passMaxTest, passRecordedMax, readMaxNotes, restoreMaxNotes, type MaxNotes } from '../programs/maxes';
import { effectiveApparatus, parseIdList, parseSetBands, setAssistKg, type Band, type SetBand } from '../../domain/equipment';
import type { ActionableClusterPlan } from '../../domain/clusterProgression';
import {
  clusterTargetDurationSec,
  clusterTargetReps,
  clusterTotalDurationSec,
  clusterTotalReps,
  parseClusterSet,
  resetClusterForNextSet,
  serializeClusterSet,
  type ClusterSetData,
} from '../../domain/clusterSet';

export interface SessionSet {
  pairId?: string | null;
  side?: string;
  id: string;
  index: number;
  /** Warm-ups stay out of statistics, records and previous values, and use their own rest. */
  kind: SetKind;
  reps: number | null;
  durationSec: number | null;
  distanceM: number | null;
  addedLoadKg: number;
  restSec: number | null;
  /** Rate of perceived exertion, 6–10 in half steps. */
  rpe: number | null;
  /** RPE the program planned for this set, if any. */
  targetRpe: number | null;
  /** How each rep of this set is done, "30X0"; null when free. */
  tempo?: string | null;
  /** How clean the form of this set was, 1–5; null when not rated. */
  formRating: number | null;
  /** Range of motion of this set, 1–5 in half steps; null when not rated. */
  romRating: number | null;
  note: string | null;
  /** Resistance bands that helped this set, with how far each was stretched. */
  bands: SetBand[];
  /** Their assistance in kg; null without bands or when a band's kg are unknown. */
  assistKg: number | null;
  /** Structured mini-sets + intra-set rest when modeled as a single cluster set; null for straight sets. */
  cluster?: ClusterSetData | null;
  /** Number of form-check clips the user attached to this set. */
  clipCount: number;
  /** Number of pose analyses linked to this set. */
  poseCount?: number;
  completedAt: Date | null;
}

export interface SessionExercise {
  /** Apparatus used here: the one chosen in this workout, else the exercise default; null for none. */
  apparatusId?: string | null;
  /** Finished workout chosen by hand as the comparison; null for the default one. */
  compareWorkoutId?: string | null;
  /** Apparatus this exercise can be done on. */
  apparatusIds?: string[];
  /** When true, comparisons only use sessions on the same apparatus. */
  apparatusAffectsDifficulty?: boolean;
  unilateral?: boolean;
  /** Mobility is one of the exercise's categories; a workout of only these can be narrated. */
  mobility?: boolean;
  /** Its main category (push, pull, legs…): where to look for another one to take its place. */
  category?: string;
  /** Finished workouts: the exercise this one took the place of. */
  switchedFrom?: string | null;
  unilateralRestMode?: 'side' | 'pair';
  unilateralRestOverride?: 'side' | 'pair' | null;
  /** Part of the workout this exercise belongs to. */
  block: Block;
  workoutGroupId?: string | null;
  entryId: string;
  exerciseId: string;
  name: string;
  metric: string;
  /** Link to a reference video showing good form, if one was attached to the exercise. */
  demoUrl: string | null;
  /** Free-text note for this exercise within the workout. */
  notes: string | null;
  /** Exercises sharing a group id form a superset; the type holds its rest mode (see superset.ts). */
  groupId: string | null;
  groupType: string | null;
  /** A total to reach in as many sets as it takes (reps, seconds or meters); null for ordinary sets. */
  totalTarget?: number | null;
  sets: SessionSet[];
}

export interface ActiveWorkout {
  id: string;
  name: string;
  /** Free-text note for the whole workout; starts as the prescribed workout's note. */
  notes: string | null;
  groupLayout?: WorkoutGroupLayout | null;
  startedAt: Date;
  sleep: number | null;
  energy: number | null;
  soreness: number | null;
  exercises: SessionExercise[];
}

export interface WorkoutHistoryItem {
  id: string;
  name: string;
  startedAt: Date;
  endedAt: Date;
  setCount: number;
  /** Hard sets (RPE at or above the user's threshold) and how many sets carry an RPE. */
  hardSets?: HardSetCount;
}

export interface CompletedWorkout extends ActiveWorkout {
  endedAt: Date;
}

const id = () => Crypto.randomUUID();

async function pairCondition(setId: string) {
  const [set] = await db.select().from(trainingSets).where(eq(trainingSets.id, setId));
  return set?.pairId ? eq(trainingSets.pairId, set.pairId) : eq(trainingSets.id, setId);
}

async function assertSetWorkout(setId: string, workoutId: string) {
  const [row] = await db.select({ workoutId: exerciseEntries.workoutId }).from(trainingSets)
    .innerJoin(exerciseEntries, eq(trainingSets.entryId, exerciseEntries.id)).where(eq(trainingSets.id, setId));
  if (row?.workoutId !== workoutId) throw new Error('Set does not belong to workout');
}

type WriteTarget = { workoutId: string } | { entryId: string } | { setId: string };

/** Whether the workout a row belongs to is finished; false when the row does not exist. */
async function isFinished(target: WriteTarget): Promise<boolean> {
  if ('workoutId' in target) {
    const [row] = await db.select({ endedAt: workouts.endedAt }).from(workouts).where(eq(workouts.id, target.workoutId)).limit(1);
    return Boolean(row?.endedAt);
  }
  if ('entryId' in target) {
    const [row] = await db.select({ endedAt: workouts.endedAt }).from(exerciseEntries)
      .innerJoin(workouts, eq(exerciseEntries.workoutId, workouts.id)).where(eq(exerciseEntries.id, target.entryId)).limit(1);
    return Boolean(row?.endedAt);
  }
  const [row] = await db.select({ endedAt: workouts.endedAt }).from(trainingSets)
    .innerJoin(exerciseEntries, eq(trainingSets.entryId, exerciseEntries.id))
    .innerJoin(workouts, eq(exerciseEntries.workoutId, workouts.id)).where(eq(trainingSets.id, target.setId)).limit(1);
  return Boolean(row?.endedAt);
}

/**
 * Call after a write that may have changed a finished workout: history caches (records, analytics)
 * reload only then, so logging sets in the workout in progress does not rescan the whole history.
 */
async function bumpIfFinished(target: WriteTarget): Promise<void> {
  if (await isFinished(target)) bumpFinishedVersion();
}

async function requireActiveSet(setId: string) {
  const [row] = await db.select({ endedAt: workouts.endedAt }).from(trainingSets)
    .innerJoin(exerciseEntries, eq(trainingSets.entryId, exerciseEntries.id))
    .innerJoin(workouts, eq(exerciseEntries.workoutId, workouts.id)).where(eq(trainingSets.id, setId));
  if (!row || row.endedAt) throw new Error('Use the completed workout editor');
}

export async function setUnilateralRest(entryId: string, mode: 'side' | 'pair' | null, habitual = false): Promise<void> {
  await initializeDatabase();
  const [entry] = await db.select().from(exerciseEntries).where(eq(exerciseEntries.id, entryId));
  if (!entry) throw new Error('Exercise not found');
  if (mode !== null && mode !== 'side' && mode !== 'pair') throw new Error('Invalid rest mode');
  await db.transaction(async (tx) => {
    if (habitual && mode) await tx.update(exercises).set({ unilateralRestMode: mode }).where(eq(exercises.id, entry.exerciseId));
    await tx.update(exerciseEntries).set({ unilateralRestMode: habitual ? null : mode }).where(eq(exerciseEntries.id, entryId));
  });
}

export type PairEditValues = Pick<SessionSet, 'reps' | 'durationSec' | 'distanceM' | 'addedLoadKg' | 'rpe'>;

type SetValueField = 'reps' | 'durationSec' | 'distanceM' | 'addedLoadKg';
const SET_VALUE_FIELDS = ['reps', 'durationSec', 'distanceM', 'addedLoadKg'] as const;

/** Reps and seconds are whole and not negative, distance is not negative; load may be negative (assistance). */
function isValidSetValue(field: SetValueField, value: number): boolean {
  return Number.isFinite(value) && (field === 'addedLoadKg' || value >= 0) && ((field !== 'reps' && field !== 'durationSec') || Number.isInteger(value));
}

function validatePairValues(left: PairEditValues, right: PairEditValues) {
  for (const values of [left, right]) {
    for (const field of SET_VALUE_FIELDS) {
      const v = values[field];
      if (v !== null && !isValidSetValue(field, v)) throw new Error('Invalid set value');
    }
    if (values.rpe !== null && !isValidRpe(values.rpe)) throw new Error('Invalid RPE');
  }
}

/** Writes one value column of a set (already validated). */
async function writeSetValue(setId: string, field: SetValueField | 'restSec', value: number): Promise<void> {
  await db.update(trainingSets).set({ [field]: value }).where(eq(trainingSets.id, setId));
}

/**
 * Updates a set's cluster structure and keeps `reps` / `durationSec` equal to the total
 * across mini-sets so volume, totals, and legacy queries remain backwards-compatible.
 */
export async function updateSetCluster(
  setId: string,
  cluster: ClusterSetData | null,
  options?: { mode?: 'reps' | 'time'; complete?: boolean },
): Promise<void> {
  await initializeDatabase();
  const mode = options?.mode ?? 'reps';
  const patch: Partial<typeof trainingSets.$inferInsert> = {
    cluster: serializeClusterSet(cluster),
  };
  if (cluster) {
    if (mode === 'time') {
      const total = clusterTotalDurationSec(cluster);
      patch.durationSec = total > 0 ? total : clusterTargetDurationSec(cluster);
    } else {
      const total = clusterTotalReps(cluster);
      patch.reps = total > 0 ? total : clusterTargetReps(cluster);
    }
  }
  if (options?.complete === true) {
    patch.completedAt = new Date();
  } else if (options?.complete === false) {
    patch.completedAt = null;
  }
  await db.update(trainingSets).set(patch).where(eq(trainingSets.id, setId));
  await bumpIfFinished({ setId });
}

/**
 * Applies a cluster progression suggestion (or merge-to-straight-set plan) to every
 * uncompleted working set of an exercise entry in a single transaction.
 * Returns the number of updated sets.
 */
export async function applyClusterSuggestionToEntry(
  entryId: string,
  plan: ActionableClusterPlan,
): Promise<number> {
  await initializeDatabase();
  const openWorking = await db
    .select({ id: trainingSets.id })
    .from(trainingSets)
    .where(and(eq(trainingSets.entryId, entryId), eq(trainingSets.kind, 'working'), isNull(trainingSets.completedAt)));
  if (openWorking.length === 0) return 0;

  const patch: Partial<typeof trainingSets.$inferInsert> = {};
  if (plan.cluster) {
    const fresh = resetClusterForNextSet(plan.cluster, plan.mode);
    patch.cluster = serializeClusterSet(fresh);
    if (plan.mode === 'time') {
      patch.durationSec = clusterTargetDurationSec(fresh);
    } else {
      patch.reps = clusterTargetReps(fresh);
    }
  } else {
    patch.cluster = null;
    if (plan.straightTarget !== null && plan.straightTarget > 0) {
      if (plan.mode === 'time') {
        patch.durationSec = Math.round(plan.straightTarget);
      } else {
        patch.reps = Math.round(plan.straightTarget);
      }
    }
  }
  if (plan.addedLoadKg !== null && Number.isFinite(plan.addedLoadKg)) {
    patch.addedLoadKg = plan.addedLoadKg;
  }

  await db.transaction(async (tx) => {
    await tx
      .update(trainingSets)
      .set(patch)
      .where(inArray(trainingSets.id, openWorking.map((row) => row.id)));
  });
  await bumpIfFinished({ entryId });
  return openWorking.length;
}

export async function addCompletedPair(workoutId: string, entryId: string, left: PairEditValues, right: PairEditValues): Promise<string> {
  await initializeDatabase();
  await completedWorkoutEnd(workoutId);
  const [entry] = await db.select().from(exerciseEntries).where(eq(exerciseEntries.id, entryId));
  if (entry?.workoutId !== workoutId) throw new Error('Exercise does not belong to workout');
  validatePairValues(left, right);
  return addSet(entryId, { left, right });
}

/** Explicit conversion preserves the original row id (and therefore its note and videos). */
export async function saveCompletedPair(workoutId: string, setId: string, originalSide: 'left' | 'right', left: PairEditValues, right: PairEditValues, otherSetId?: string): Promise<void> {
  await initializeDatabase();
  const endedAt = await completedWorkoutEnd(workoutId);
  await assertSetWorkout(setId, workoutId);
  validatePairValues(left, right);
  await db.transaction(async (tx) => {
    const [original] = await tx.select().from(trainingSets).where(eq(trainingSets.id, setId));
    const pairId = original.pairId ?? id();
    const side = original.pairId ? original.side : originalSide;
    const other = original.pairId ? (await tx.select().from(trainingSets).where(eq(trainingSets.pairId, pairId))).find((s) => s.id !== setId)
      : otherSetId ? (await tx.select().from(trainingSets).where(eq(trainingSets.id, otherSetId)))[0] : null;
    if (otherSetId && (!other || other.id === original.id || other.entryId !== original.entryId || other.kind !== original.kind || other.pairId)) throw new Error('Invalid legacy pair association');
    await tx.update(trainingSets).set({ ...(side === 'left' ? left : right), side, pairId, completedAt: endedAt }).where(eq(trainingSets.id, setId));
    const values = { ...(side === 'left' ? right : left), side: side === 'left' ? 'right' : 'left', pairId, index: original.index, completedAt: endedAt };
    if (other) await tx.update(trainingSets).set(values).where(eq(trainingSets.id, other.id));
    else await tx.insert(trainingSets).values({ ...original, ...values, id: id(), pairId, note: null });
    if (otherSetId) {
      const rows = await tx.select().from(trainingSets).where(eq(trainingSets.entryId, original.entryId)).orderBy(asc(trainingSets.index));
      for (const [position, group] of groupSets(rows).entries()) {
        for (const row of group) await tx.update(trainingSets).set({ index: position + 1 }).where(eq(trainingSets.id, row.id));
      }
    }
  });
  bumpFinishedVersion();
}

/** The latest logged bodyweight in kg, which a new workout keeps for bodyweight-relative loads. */
async function latestBodyweightKg(): Promise<number | null> {
  const [latest] = await db
    .select({ value: bodyMeasurements.value, unit: bodyMeasurements.unit })
    .from(bodyMeasurements)
    .where(eq(bodyMeasurements.kind, 'weight'))
    .orderBy(desc(bodyMeasurements.measuredAt))
    .limit(1);
  return latest ? latest.unit === 'lb' ? latest.value * 0.45359237 : latest.value : null;
}

const DEFAULT_WORKOUT_NAME = 'Workout';

export async function startWorkout(name = DEFAULT_WORKOUT_NAME, notes?: string | null): Promise<string> {
  await initializeDatabase();
  const workoutId = id();
  await db.insert(workouts).values({ id: workoutId, name, notes: notes?.trim() || null, startedAt: new Date(), bodyweightKg: await latestBodyweightKg() });
  return workoutId;
}

/** Renames the workout being done and edits its notes; the prescribed workout in the program is untouched. */
export async function updateWorkoutDetails(workoutId: string, details: { name: string; notes: string }): Promise<void> {
  await initializeDatabase();
  const name = details.name.trim();
  if (!name) throw new Error('A workout needs a name.');
  await db.update(workouts).set({ name, notes: details.notes.trim().slice(0, 1000) || null }).where(eq(workouts.id, workoutId));
  await bumpIfFinished({ workoutId });
}

export async function updateWorkoutNote(workoutId: string, note: string): Promise<void> {
  await initializeDatabase();
  await db.update(workouts).set({ notes: note.trim().slice(0, 1000) || null }).where(eq(workouts.id, workoutId));
  await bumpIfFinished({ workoutId });
}

export async function getActiveWorkout(id?: string): Promise<ActiveWorkout | null> {
  await initializeDatabase();
  const [workout] = await db
    .select()
    .from(workouts)
    .where(id ? eq(workouts.id, id) : isNull(workouts.endedAt))
    .orderBy(desc(workouts.startedAt))
    .limit(1);
  if (!workout || workout.endedAt) return null;

  const sessionExercises = await loadSessionExercises(workout.id);

  return {
    id: workout.id,
    name: workout.name,
    notes: workout.notes,
    groupLayout: parseWorkoutGroupLayout(workout.groupLayout),
    startedAt: workout.startedAt,
    sleep: workout.sleep,
    energy: workout.energy,
    soreness: workout.soreness,
    exercises: sessionExercises,
  };
}

/** How long after its last activity a workout in progress still reopens by itself when the app starts. */
const RESUME_WINDOW_MS = 3 * 3_600_000;

/**
 * The workout to go straight back to after the app was closed or restarted by Android: the one in progress, if it
 * was started or had a set logged in the last three hours. An older one waits on Today instead.
 */
export async function findResumableWorkout(now: number): Promise<string | null> {
  await initializeDatabase();
  const [workout] = await db.select({ id: workouts.id, startedAt: workouts.startedAt }).from(workouts)
    .where(isNull(workouts.endedAt)).orderBy(desc(workouts.startedAt)).limit(1);
  if (!workout) return null;
  const [last] = await db.select({ at: trainingSets.completedAt }).from(trainingSets)
    .innerJoin(exerciseEntries, eq(trainingSets.entryId, exerciseEntries.id))
    .where(and(eq(exerciseEntries.workoutId, workout.id), isNotNull(trainingSets.completedAt)))
    .orderBy(desc(trainingSets.completedAt)).limit(1);
  const active = Math.max(workout.startedAt.getTime(), last?.at?.getTime() ?? 0);
  return now - active <= RESUME_WINDOW_MS ? workout.id : null;
}

export async function updateWorkoutReadiness(
  workoutId: string,
  field: 'sleep' | 'energy' | 'soreness',
  value: number,
): Promise<void> {
  await initializeDatabase();
  if (!Number.isInteger(value) || value < 1 || value > 5) {
    throw new RangeError('Readiness ratings must be integers from 1 to 5');
  }
  await db.update(workouts).set({ [field]: value }).where(and(eq(workouts.id, workoutId), isNull(workouts.endedAt)));
}

async function loadSessionExercises(workoutId: string): Promise<SessionExercise[]> {
  const entries = await db
    .select({ entry: exerciseEntries, exercise: exercises })
    .from(exerciseEntries)
    .innerJoin(exercises, eq(exerciseEntries.exerciseId, exercises.id))
    .where(eq(exerciseEntries.workoutId, workoutId))
    .orderBy(asc(exerciseEntries.order));
  const clipRows = await db
    .select({ setId: formCheckVideos.setId, value: count(formCheckVideos.id) })
    .from(formCheckVideos)
    .where(eq(formCheckVideos.workoutId, workoutId))
    .groupBy(formCheckVideos.setId);
  const clipsBySet = new Map(clipRows.map((row) => [row.setId, row.value]));
  const posesBySet = await countPoseCapturesBySet(workoutId);

  // One query for every set of the workout, grouped by entry, instead of one query per exercise.
  const setRows = entries.length === 0 ? [] : await db.select().from(trainingSets)
    .where(inArray(trainingSets.entryId, entries.map(({ entry }) => entry.id))).orderBy(asc(trainingSets.index));
  const setsByEntry = new Map<string, (typeof setRows)[number][]>();
  for (const set of setRows) {
    const list = setsByEntry.get(set.entryId);
    if (list) list.push(set);
    else setsByEntry.set(set.entryId, [set]);
  }

  return entries.map(({ entry, exercise }) => {
    const sets = setsByEntry.get(entry.id) ?? [];
    return {
      entryId: entry.id,
      exerciseId: exercise.id,
      name: exercise.name,
      metric: exercise.metric,
      unilateral: exercise.unilateral,
      mobility: isMobilityExercise(exercise),
      category: exercise.category,
      unilateralRestMode: entry.unilateralRestMode ?? exercise.unilateralRestMode,
      unilateralRestOverride: entry.unilateralRestMode,
      demoUrl: exercise.demoUrl,
      apparatusId: effectiveApparatus(entry.apparatusId, exercise.defaultApparatusId),
      apparatusIds: parseIdList(exercise.apparatusIds),
      apparatusAffectsDifficulty: exercise.apparatusAffectsDifficulty,
      notes: entry.notes,
      block: blockOf(entry.block),
      workoutGroupId: entry.workoutGroupId,
      groupId: entry.groupId,
      groupType: entry.groupType,
      totalTarget: entry.totalTarget ?? null,
      compareWorkoutId: entry.compareWorkoutId ?? null,
      sets: sets.map((set) => ({
        id: set.id,
        pairId: set.pairId,
        side: set.side,
        index: set.index,
        kind: set.kind === 'warmup' ? 'warmup' as const : 'working' as const,
        reps: set.reps,
        durationSec: set.durationSec,
        distanceM: set.distanceM,
        addedLoadKg: set.addedLoadKg,
        restSec: set.restSec,
        rpe: set.rpe,
        targetRpe: set.targetRpe,
        tempo: cleanTempo(set.tempo),
        formRating: set.formRating,
        romRating: set.romRating,
        note: set.note,
        bands: parseSetBands(set.bands),
        assistKg: set.assistKg,
        cluster: parseClusterSet(set.cluster),
        clipCount: clipsBySet.get(set.id) ?? 0,
        poseCount: posesBySet.get(set.id) ?? 0,
        completedAt: set.completedAt,
      })),
    };
  });
}

/** Read a finished workout for review/editing without reopening its lifecycle. */
export async function getCompletedWorkout(workoutId: string): Promise<CompletedWorkout | null> {
  await initializeDatabase();
  const [workout] = await db.select().from(workouts).where(eq(workouts.id, workoutId)).limit(1);
  if (!workout?.endedAt) return null;

  const [loaded, switches] = await Promise.all([loadSessionExercises(workout.id), switchesOf(workout.id)]);
  const sessionExercises = switches.size === 0 ? loaded : loaded.map((exercise) => ({ ...exercise, switchedFrom: switches.get(exercise.entryId) ?? null }));

  return {
    id: workout.id,
    name: workout.name,
    notes: workout.notes,
    groupLayout: parseWorkoutGroupLayout(workout.groupLayout),
    startedAt: workout.startedAt,
    endedAt: workout.endedAt,
    sleep: workout.sleep,
    energy: workout.energy,
    soreness: workout.soreness,
    exercises: sessionExercises,
  };
}

/** Update a set only when it belongs to a finished workout. Its completion time and
 * workout endedAt are deliberately untouched, so an edit cannot resume a session. */
export async function updateCompletedWorkoutSet(
  workoutId: string,
  setId: string,
  field: 'reps' | 'durationSec' | 'distanceM' | 'addedLoadKg',
  value: number,
): Promise<void> {
  await initializeDatabase();
  if (!isValidSetValue(field, value)) throw new Error('Invalid workout set value');
  const [row] = await db.select({ workoutId: exerciseEntries.workoutId, endedAt: workouts.endedAt })
    .from(trainingSets)
    .innerJoin(exerciseEntries, eq(trainingSets.entryId, exerciseEntries.id))
    .innerJoin(workouts, eq(exerciseEntries.workoutId, workouts.id))
    .where(eq(trainingSets.id, setId)).limit(1);
  if (!row || row.workoutId !== workoutId || !row.endedAt) {
    throw new Error('Set does not belong to a completed workout');
  }
  await writeSetValue(setId, field, field === 'distanceM' ? Math.round(value * 100) / 100 : value);
  bumpFinishedVersion();
}

export async function addExerciseToWorkout(
  workoutId: string,
  exerciseId: string,
  prefill = true,
): Promise<string> {
  await initializeDatabase();
  const [lastOrder] = await db
    .select({ value: max(exerciseEntries.order) })
    .from(exerciseEntries)
    .where(eq(exerciseEntries.workoutId, workoutId));
  const entryId = id();
  // A mobility exercise joining a workout of other exercises goes to the mobility block (changeable in its options).
  const [added] = await db.select({ category: exercises.category, extra: exercises.extraCategories }).from(exercises).where(eq(exercises.id, exerciseId)).limit(1);
  const others = await db.select({ category: exercises.category, extra: exercises.extraCategories }).from(exerciseEntries)
    .innerJoin(exercises, eq(exerciseEntries.exerciseId, exercises.id)).where(eq(exerciseEntries.workoutId, workoutId));
  const isMobility = (row?: { category: string; extra: string }) => !!row && (row.category === 'mobility' || row.extra.includes('"mobility"'));
  const block: Block | null = isMobility(added) && others.some((row) => !isMobility(row)) ? 'mobility' : null;
  await db.insert(exerciseEntries).values({
    id: entryId,
    workoutId,
    exerciseId,
    order: (lastOrder?.value ?? 0) + 1,
    block,
  });
  await normalizeBlockOrder(workoutId);
  if (!(prefill && await prefillFromLastTime(entryId, workoutId, exerciseId))) await addSet(entryId);
  return entryId;
}

/**
 * Gives a new exercise in a workout in progress the sets of its latest finished workout: warm-ups
 * first, then working sets, with the same values, rest and bands (not RPE or notes), still open.
 * Returns false, adding nothing, when there is no history or the workout is already finished.
 */
async function prefillFromLastTime(entryId: string, workoutId: string, exerciseId: string): Promise<boolean> {
  const [workout] = await db.select({ endedAt: workouts.endedAt }).from(workouts).where(eq(workouts.id, workoutId)).limit(1);
  if (!workout || workout.endedAt) return false;
  const [exercise] = await db.select({ unilateral: exercises.unilateral, apparatusId: exercises.defaultApparatusId }).from(exercises).where(eq(exercises.id, exerciseId)).limit(1);
  const last = (await getPreviousPerformance([exerciseId], workoutId, new Map([[exerciseId, exercise?.apparatusId ?? null]]))).get(exerciseId);
  const source = [...(last?.warmups ?? []).map((set) => ({ set, kind: 'warmup' as const })), ...(last?.sets ?? []).map((set) => ({ set, kind: 'working' as const }))];
  if (source.length === 0) return false;
  const rows: (typeof trainingSets.$inferInsert)[] = [];
  const pairs = new Map<string, string>();
  let index = 0;
  for (const { set, kind } of source) {
    const bands = set.bands && set.bands.length > 0 ? JSON.stringify(set.bands) : null;
    const base = { entryId, kind, reps: set.reps, durationSec: set.durationSec, distanceM: set.distanceM, addedLoadKg: set.addedLoadKg, restSec: set.restSec ?? null, tempo: set.tempo ?? (kind === 'working' ? readExerciseTempo(exerciseId) : null), band: null, bands, assistKg: bands ? set.assistKg ?? null : null, rpe: null, targetRpe: null, note: null, completedAt: null };
    if (set.pairId) {
      const known = pairs.get(set.pairId);
      if (!known) { index += 1; pairs.set(set.pairId, id()); }
      rows.push({ ...base, id: id(), index, side: set.side, pairId: pairs.get(set.pairId) });
    } else if (exercise?.unilateral) {
      index += 1;
      const pairId = id();
      for (const side of ['left', 'right']) rows.push({ ...base, id: id(), index, side, pairId });
    } else {
      index += 1;
      rows.push({ ...base, id: id(), index, side: 'both', pairId: null });
    }
  }
  await db.insert(trainingSets).values(rows);
  return true;
}

/** Renumbers a workout's exercises so every block is contiguous (warm-up, main work, mobility). */
async function normalizeBlockOrder(workoutId: string): Promise<void> {
  const [workout] = await db.select({ layout: workouts.groupLayout }).from(workouts).where(eq(workouts.id, workoutId));
  if (parseWorkoutGroupLayout(workout?.layout ?? null)) return;
  const entries = await db.select().from(exerciseEntries).where(eq(exerciseEntries.workoutId, workoutId)).orderBy(asc(exerciseEntries.order));
  const sorted = sortByBlock(entries);
  await db.transaction(async (tx) => {
    for (const [position, entry] of sorted.entries()) {
      if (entry.order !== position + 1) await tx.update(exerciseEntries).set({ order: position + 1 }).where(eq(exerciseEntries.id, entry.id));
    }
  });
}

/** Sets or clears (null) an exercise's total goal in a workout. */
export async function setEntryTotalTarget(entryId: string, totalTarget: number | null): Promise<void> {
  await initializeDatabase();
  if (totalTarget !== null && (!Number.isFinite(totalTarget) || totalTarget <= 0 || totalTarget > 100_000)) throw new RangeError('Invalid total goal');
  await db.update(exerciseEntries).set({ totalTarget }).where(eq(exerciseEntries.id, entryId));
  await bumpIfFinished({ entryId });
}

/** Puts an exercise in a block of its workout; the exercises are kept grouped by block. */
export async function setEntryBlock(entryId: string, block: Block): Promise<void> {
  await initializeDatabase();
  const [entry] = await db.select().from(exerciseEntries).where(eq(exerciseEntries.id, entryId));
  if (!entry) throw new Error('Exercise not found');
  const stored = block === 'main' ? null : block;
  if ((entry.block ?? null) === stored) return;
  await db.update(exerciseEntries).set({ block: stored }).where(eq(exerciseEntries.id, entryId));
  await normalizeBlockOrder(entry.workoutId);
  await splitBrokenSuperset(entry.workoutId, entryId);
  await bumpIfFinished({ workoutId: entry.workoutId });
}

/** A superset must stay contiguous: an exercise moved out of its run leaves the superset. */
async function splitBrokenSuperset(workoutId: string, movedId: string): Promise<void> {
  const entries = await db.select().from(exerciseEntries).where(eq(exerciseEntries.workoutId, workoutId)).orderBy(asc(exerciseEntries.order));
  const moved = entries.find((entry) => entry.id === movedId);
  if (!moved?.groupId) return;
  const members = entries.filter((entry) => entry.groupId === moved.groupId);
  const positions = members.map((entry) => entries.indexOf(entry));
  if (positions[positions.length - 1] - positions[0] === members.length - 1) return;
  await db.update(exerciseEntries).set({ groupId: null, groupType: null }).where(eq(exerciseEntries.id, movedId));
  const rest = members.filter((entry) => entry.id !== movedId);
  if (rest.length === 1) await db.update(exerciseEntries).set({ groupId: null, groupType: null }).where(eq(exerciseEntries.id, rest[0].id));
}

export async function addSet(entryId: string, pairValues?: { left: PairEditValues; right: PairEditValues }, count = 1): Promise<string> {
  if (!Number.isInteger(count) || count < 1 || count > 99) throw new RangeError("Invalid set count");
  await initializeDatabase();
  if (pairValues) validatePairValues(pairValues.left, pairValues.right);
  const [entryExercise] = await db
    .select({ exerciseId: exercises.id, metric: exercises.metric, unilateral: exercises.unilateral, endedAt: workouts.endedAt })
    .from(exerciseEntries)
    .innerJoin(exercises, eq(exerciseEntries.exerciseId, exercises.id))
    .innerJoin(workouts, eq(exerciseEntries.workoutId, workouts.id))
    .where(eq(exerciseEntries.id, entryId))
    .limit(1);
  const setId = id();
  await db.transaction(async (tx) => {
    const [previous] = await tx
      .select()
      .from(trainingSets)
      .where(eq(trainingSets.entryId, entryId))
      .orderBy(desc(trainingSets.index))
      .limit(1);
    const initialValue = entryExercise?.metric === 'time' || entryExercise?.metric === 'time_load'
      ? { durationSec: 10 }
      : entryExercise?.metric === 'distance'
        ? { distanceM: 10 }
        : { reps: 8 };
    const values = {
      id: setId,
      entryId,
      index: (previous?.index ?? 0) + 1,
      kind: previous?.kind ?? 'working',
      reps: previous?.reps ?? ('reps' in initialValue ? initialValue.reps : null),
      durationSec: previous?.durationSec ?? ('durationSec' in initialValue ? initialValue.durationSec : null),
      distanceM: previous?.distanceM ?? ('distanceM' in initialValue ? initialValue.distanceM : null),
      addedLoadKg: previous?.addedLoadKg ?? 0,
      restSec: previous?.restSec ?? null,
      band: previous?.band ?? null,
      bands: previous?.bands ?? null,
      assistKg: previous?.assistKg ?? null,
      rpe: previous?.rpe ?? null,
      targetRpe: previous?.targetRpe ?? null,
      tempo: previous ? previous.tempo : entryExercise && hasTempo(entryExercise.metric) ? readExerciseTempo(entryExercise.exerciseId) : null,
      side: 'both',
      note: previous?.note ?? null,
      completedAt: entryExercise?.endedAt ?? null,
    };
    const prior = previous?.pairId ? await tx.select().from(trainingSets).where(eq(trainingSets.pairId, previous.pairId)) : [];
    for (let offset = 0; offset < count; offset++) {
      const copy = { ...values, id: offset === 0 ? setId : id(), index: values.index + offset };
      if (entryExercise?.unilateral || pairValues || prior.length > 0) {
        const pairId = id();
        await tx.insert(trainingSets).values(['left', 'right'].map((side, position) => {
          const source = prior.find((s) => s.side === side);
          return { ...copy, ...(source ? { reps: source.reps, durationSec: source.durationSec, distanceM: source.distanceM, addedLoadKg: source.addedLoadKg, bands: source.bands, band: source.band, assistKg: source.assistKg, restSec: source.restSec, targetRpe: source.targetRpe, tempo: source.tempo, rpe: source.rpe, note: source.note } : {}), ...(pairValues ? pairValues[side as 'left' | 'right'] : {}), id: position === 0 ? copy.id : id(), side, pairId };
        }));
      } else await tx.insert(trainingSets).values(copy);
    }
  });
  if (entryExercise?.endedAt) bumpFinishedVersion();
  return setId;
}

export async function updateSet(
  setId: string,
  field: 'reps' | 'durationSec' | 'distanceM' | 'addedLoadKg' | 'restSec',
  value: number,
): Promise<void> {
  await initializeDatabase();
  if (field === 'restSec' && (!Number.isInteger(value) || value < 0 || value > 3600)) {
    throw new RangeError('Rest time must be an integer between 0 and 3600 seconds.');
  }
  if (field !== 'restSec' && !isValidSetValue(field, value)) throw new Error('Invalid workout set value');
  await writeSetValue(setId, field, value);
  await bumpIfFinished({ setId });
}

/** Chooses the apparatus of a workout exercise; null goes back to the exercise default. */
export async function setEntryApparatus(entryId: string, apparatusId: string | null): Promise<void> {
  await initializeDatabase();
  await db.update(exerciseEntries).set({ apparatusId }).where(eq(exerciseEntries.id, entryId));
  await bumpIfFinished({ entryId });
}

/**
 * Saves the bands of a set and their assistance in kg, worked out now so later edits of a band leave
 * history as it was. Both sides of an L/R pair get them: the same bands help each side.
 */
export async function setSetBands(setId: string, bands: readonly SetBand[], catalog: ReadonlyMap<string, Band>): Promise<void> {
  await initializeDatabase();
  await db.update(trainingSets).set({
    bands: bands.length > 0 ? JSON.stringify(bands) : null,
    assistKg: setAssistKg(bands, catalog),
  }).where(await pairCondition(setId));
  await bumpIfFinished({ setId });
}

/**
 * Gives every set of an exercise in a workout (in progress or finished, warm-ups included) the same
 * bands, with the assistance worked out now. An empty list clears them.
 */
export async function setEntryBands(entryId: string, bands: readonly SetBand[], catalog: ReadonlyMap<string, Band>): Promise<void> {
  await initializeDatabase();
  await db.update(trainingSets).set({
    bands: bands.length > 0 ? JSON.stringify(bands) : null,
    assistKg: setAssistKg(bands, catalog),
  }).where(eq(trainingSets.entryId, entryId));
  await bumpIfFinished({ entryId });
}

/** Marks a set done, now or at `at` (a narrated session saves each set with the time it was done). */
export async function completeSet(setId: string, at: Date = new Date(), values?: { reps?: number; durationSec?: number }): Promise<void> {
  if ((values?.reps !== undefined && !isValidSetValue('reps', values.reps))
    || (values?.durationSec !== undefined && !isValidSetValue('durationSec', values.durationSec))) {
    throw new Error('Invalid workout set value');
  }
  await initializeDatabase();
  await requireActiveSet(setId);
  await db.update(trainingSets).set({ ...values, completedAt: at }).where(eq(trainingSets.id, setId));
}

/** Rounds of an EMOM already recorded: completed working sets of the entry since round 1 began (a pair counts once). */
export async function countEmomRounds(entryId: string, since: Date): Promise<number> {
  await initializeDatabase();
  const rows = await db.select({ id: trainingSets.id, pairId: trainingSets.pairId }).from(trainingSets)
    .where(and(eq(trainingSets.entryId, entryId), eq(trainingSets.kind, 'working'), gte(trainingSets.completedAt, since)));
  return new Set(rows.map((row) => row.pairId ?? row.id)).size;
}

/**
 * Records one EMOM round as a completed working set at the round's end: the next planned set of the
 * exercise not done yet is used first, otherwise a new set (a left/right pair when unilateral) is added.
 */
export async function recordEmomRound(entryId: string, field: 'reps' | 'durationSec', value: number, at: Date, note?: string): Promise<void> {
  await initializeDatabase();
  if (!Number.isInteger(value) || value < 0) throw new Error('Invalid workout set value');
  const [entry] = await db.select({ endedAt: workouts.endedAt }).from(exerciseEntries)
    .innerJoin(workouts, eq(exerciseEntries.workoutId, workouts.id)).where(eq(exerciseEntries.id, entryId));
  if (!entry || entry.endedAt) throw new Error('Use the completed workout editor');
  const sets = await db.select().from(trainingSets).where(eq(trainingSets.entryId, entryId)).orderBy(asc(trainingSets.index));
  // Only sets after the last completed one: a gap left by hand is never filled with a later round.
  const groups = groupSets(sets);
  const lastDone = groups.reduce((last, group, index) => (group.some((set) => set.completedAt) ? index : last), -1);
  const open = groups.slice(lastDone + 1).find((group) => group[0].kind === 'working' && group.every((set) => !set.completedAt));
  const ids = open ? open.map((set) => set.id) : await (async () => {
    const created = await addSet(entryId);
    const [first] = await db.select({ pairId: trainingSets.pairId }).from(trainingSets).where(eq(trainingSets.id, created));
    return first?.pairId
      ? (await db.select({ id: trainingSets.id }).from(trainingSets).where(eq(trainingSets.pairId, first.pairId))).map((row) => row.id)
      : [created];
  })();
  await db.update(trainingSets)
    .set({ ...(field === 'reps' ? { reps: value } : { durationSec: value }), kind: 'working', completedAt: at })
    .where(inArray(trainingSets.id, ids));
  // The timed method names its sets, so the history says which was the block and which the final hold.
  if (note) await db.update(trainingSets).set({ note }).where(inArray(trainingSets.id, ids));
}

const timedSavePrefix = (workoutId: string) => `workout.timedSaved.${workoutId}.`;

function timedPairWriter(tx: SetTx, entryId: string, rows: (typeof trainingSets.$inferSelect)[]) {
  const pending = pendingTimedPairs(rows).map((pair) => pair.filter((set) => !set.completedAt));
  const previous = rows.filter((set) => set.kind === 'working' && set.pairId).reverse();
  const latest = {
    left: previous.find((set) => set.side === 'left'),
    right: previous.find((set) => set.side === 'right'),
  };
  let index = rows.at(-1)?.index ?? 0;
  return (side: 'left' | 'right', values: Pick<typeof trainingSets.$inferInsert, 'reps' | 'durationSec' | 'restSec' | 'completedAt' | 'note'>, keepNote = false): string => {
    if (pending.length === 0) {
      const pairId = id();
      index += 1;
      const other = side === 'left' ? 'right' : 'left';
      const pair = ([side, other] as const).map((member) => {
        const template = latest[member];
        const row = {
          id: id(), entryId, index, pairId, side: member,
          reps: values.reps === undefined ? template?.reps : template?.reps ?? values.reps,
          durationSec: values.durationSec === undefined ? template?.durationSec : template?.durationSec ?? values.durationSec,
          addedLoadKg: template?.addedLoadKg, band: template?.band, bands: template?.bands,
          assistKg: template?.assistKg, targetRpe: template?.targetRpe, tempo: template?.tempo,
        };
        return tx.insert(trainingSets).values(row).returning().get();
      });
      pending.push(pair);
    }
    const pair = pending[0];
    const position = pair.findIndex((set) => set.side === side);
    if (position < 0) throw new Error('Timed interval side no longer matches the planned pair');
    const [planned] = pair.splice(position, 1);
    if (pair.length === 0) pending.shift();
    tx.update(trainingSets).set({ ...values, note: keepNote ? planned.note ?? values.note : values.note }).where(eq(trainingSets.id, planned.id)).run();
    latest[side] = planned;
    return planned.id;
  };
}

/** The sets and the saved position commit together, so a stopped plan can retry after reopening. */
export async function recordTimedMethod(plan: TimedMethodPlan, until: number, finish: boolean): Promise<void> {
  const holds = timedHolds(plan, until, finish);
  if (holds.length === 0) return;
  await initializeDatabase();
  // Expo's Drizzle driver is synchronous. Keep the reads, sets and checkpoint in one transaction.
  db.transaction((tx) => {
    const key = `${timedSavePrefix(plan.workoutId)}${plan.entryId}.${plan.startedAt}`;
    const saved = tx.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).get()?.value;
    const recorded = Number(saved ?? 0);
    const pending = holds.slice(recorded);
    if (pending.length === 0) return;
    const entry = tx.select({ endedAt: workouts.endedAt }).from(exerciseEntries)
      .innerJoin(workouts, eq(exerciseEntries.workoutId, workouts.id))
      .where(and(eq(exerciseEntries.id, plan.entryId), eq(exerciseEntries.workoutId, plan.workoutId))).get();
    if (!entry || entry.endedAt) throw new Error('Use the completed workout editor');
    const rows = tx.select().from(trainingSets).where(eq(trainingSets.entryId, plan.entryId)).orderBy(asc(trainingSets.index)).all();
    const groups = groupSets(rows);
    const lastDone = groups.reduce((last, group, index) => (group.some((set) => set.completedAt) ? index : last), -1);
    // Legacy plans without side information keep planned L/R pairs intact.
    const open = groups.slice(lastDone + 1).flatMap(([set]) => set.kind === 'working' && !set.pairId ? [set] : []);
    const writePair = plan.sides ? timedPairWriter(tx, plan.entryId, rows) : null;
    let template = rows.at(-1);
    let index = template?.index ?? 0;
    for (const [position, hold] of pending.entries()) {
      const planned = open[position];
      // A reps plan saves the reps of the interval; the set has no duration.
      const values = hold.reps !== undefined
        ? { reps: hold.reps, durationSec: null, restSec: hold.restSec, completedAt: hold.completedAt }
        : { durationSec: hold.seconds, restSec: hold.restSec, completedAt: hold.completedAt };
      const final = hold.restSec === null ? (isRepsPlan(plan) ? 'Timed · max reps' : `Timed · final hold target ${plan.testSec}″`) : null;
      const note = final ?? `Timed · ${recorded + position + 1}/${timedRounds(plan)}`;
      const side = timedSideAt(plan.sides, final ? timedRounds(plan) + 1 : recorded + position + 1);
      if (side && writePair) {
        writePair(side, { ...values, note }, true);
        continue;
      }
      if (planned) {
        tx.update(trainingSets).set({ ...values, note: planned.note ?? note }).where(eq(trainingSets.id, planned.id)).run();
        template = planned;
      } else {
        index += 1;
        tx.insert(trainingSets).values({
          ...values, entryId: plan.entryId, id: id(), index, note,
          addedLoadKg: template?.addedLoadKg, band: template?.band, bands: template?.bands, assistKg: template?.assistKg,
          targetRpe: template?.targetRpe, tempo: template?.tempo,
        }).run();
      }
    }
    const value = String(holds.length);
    tx.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } }).run();
  });
}

/**
 * Lays out a reps plan as open sets for the narrated session: one set per interval with `repsPerRound` reps, then
 * the max set when it is on. The narration starts each rest when the user says the reps are done, so a set rests
 * the whole interval plus the extra break; the last interval rests the recovery before the max set. Open working sets
 * already planned are reused first, like the timed stage does. Returns the set ids in order.
 */
export async function planTimedRepsSets(workoutId: string, entryId: string, plan: Pick<TimedMethodPlan, 'blockSec' | 'holdSec' | 'restSec' | 'recoverySec' | 'repsPerRound' | 'maxSet'> & { maxReps: number }): Promise<string[]> {
  await initializeDatabase();
  const rounds = timedRounds(plan);
  const ids: string[] = [];
  db.transaction((tx) => {
    const entry = tx.select({
      endedAt: workouts.endedAt, unilateral: exercises.unilateral,
      entryRest: exerciseEntries.unilateralRestMode, exerciseRest: exercises.unilateralRestMode,
    }).from(exerciseEntries)
      .innerJoin(workouts, eq(exerciseEntries.workoutId, workouts.id))
      .innerJoin(exercises, eq(exerciseEntries.exerciseId, exercises.id))
      .where(and(eq(exerciseEntries.id, entryId), eq(exerciseEntries.workoutId, workoutId))).get();
    if (!entry || entry.endedAt) throw new Error('Use the completed workout editor');
    const rows = tx.select().from(trainingSets).where(eq(trainingSets.entryId, entryId)).orderBy(asc(trainingSets.index)).all();
    const sides = timedSidesFor(rows, entry.unilateral, entry.entryRest ?? entry.exerciseRest);
    const writePair = sides ? timedPairWriter(tx, entryId, rows) : null;
    const groups = groupSets(rows);
    const lastDone = groups.reduce((last, group, index) => (group.some((set) => set.completedAt) ? index : last), -1);
    const open = groups.slice(lastDone + 1).flatMap(([set]) => set.kind === 'working' && !set.pairId ? [set] : []);
    let template = rows.at(-1);
    let index = template?.index ?? 0;
    const interval = plan.holdSec + plan.restSec;
    const wanted = Array.from({ length: rounds }, (_, round) => ({
      reps: plan.repsPerRound ?? 1,
      restSec: round === rounds - 1 && plan.maxSet ? plan.recoverySec : timedRestAfter(sides, round + 1, interval),
      note: `Timed · ${round + 1}/${rounds}`,
    }));
    if (plan.maxSet) wanted.push({ reps: Math.max(1, plan.maxReps), restSec: timedRestAfter(sides, rounds + 1, interval), note: 'Timed · max reps' });
    for (const [position, values] of wanted.entries()) {
      const side = timedSideAt(sides, position + 1);
      if (side && writePair) {
        ids.push(writePair(side, { ...values, durationSec: null }));
        continue;
      }
      const planned = open[position];
      if (planned) {
        tx.update(trainingSets).set({ reps: values.reps, durationSec: null, restSec: values.restSec, note: values.note }).where(eq(trainingSets.id, planned.id)).run();
        template = planned;
        ids.push(planned.id);
      } else {
        index += 1;
        const setId = id();
        tx.insert(trainingSets).values({
          ...values, entryId, id: setId, index,
          addedLoadKg: template?.addedLoadKg, band: template?.band, bands: template?.bands, assistKg: template?.assistKg,
          targetRpe: template?.targetRpe, tempo: template?.tempo,
        }).run();
        ids.push(setId);
      }
    }
  });
  return ids;
}

/** A workout cannot finish with one side of an L/R pair done and the other not; the UI words it. */
export class IncompletePairError extends Error {
  constructor(readonly exerciseName: string, readonly setIndex: number, readonly side: 'left' | 'right') {
    super(`${exerciseName} · set ${setIndex}: ${side} side missing`);
    this.name = 'IncompletePairError';
  }
}

export async function finishWorkout(workoutId: string): Promise<void> {
  await initializeDatabase();
  const session = await loadSessionExercises(workoutId);
  for (const exercise of session) {
    validatePairs(exercise.sets);
    for (const pair of groupSets(exercise.sets)) {
      if (pair[0].pairId && pair.some((s) => s.completedAt) && !pair.every((s) => s.completedAt)) {
        const missing = pair.find((s) => !s.completedAt)!;
        throw new IncompletePairError(exercise.name, pair[0].index, missing.side === 'left' ? 'left' : 'right');
      }
    }
  }
  await db
    .update(workouts)
    .set({ endedAt: new Date() })
    .where(and(eq(workouts.id, workoutId), isNull(workouts.endedAt)));
  bumpFinishedVersion();
}

/**
 * Deletes a workout (in progress or finished) with its exercises, sets and form-check clips. Used
 * both to discard a session that should not count and to remove a logged one from history.
 */
export async function deleteWorkout(workoutId: string): Promise<void> {
  await initializeDatabase();
  const sets = await db.select({ id: trainingSets.id })
    .from(trainingSets)
    .innerJoin(exerciseEntries, eq(trainingSets.entryId, exerciseEntries.id))
    .where(eq(exerciseEntries.workoutId, workoutId));
  await deleteFormCheckVideosForSets(sets.map((set) => set.id));
  await db.transaction(async (tx) => {
    const entries = await tx.select({ id: exerciseEntries.id }).from(exerciseEntries).where(eq(exerciseEntries.workoutId, workoutId));
    if (entries.length > 0) await tx.delete(trainingSets).where(inArray(trainingSets.entryId, entries.map((entry) => entry.id)));
    await tx.delete(exerciseEntries).where(eq(exerciseEntries.workoutId, workoutId));
    await tx.delete(workouts).where(eq(workouts.id, workoutId));
    await tx.delete(settings).where(like(settings.key, `${timedSavePrefix(workoutId)}%`));
  });
  bumpFinishedVersion();
}

/**
 * Whether a workout holds something worth asking about before it is thrown away: a logged set, a note, a check-in
 * or a clip. Exercises alone do not count: nothing was recorded in them yet.
 */
export async function workoutHasContent(workoutId: string): Promise<boolean> {
  await initializeDatabase();
  const [workout] = await db.select().from(workouts).where(eq(workouts.id, workoutId)).limit(1);
  if (!workout) return false;
  if (workout.notes || workout.sleep !== null || workout.energy !== null || workout.soreness !== null) return true;
  const entries = await db.select({ id: exerciseEntries.id, notes: exerciseEntries.notes }).from(exerciseEntries).where(eq(exerciseEntries.workoutId, workoutId));
  if (entries.some((entry) => entry.notes)) return true;
  if (entries.length === 0) return false;
  const sets = await db.select({ id: trainingSets.id, completedAt: trainingSets.completedAt, note: trainingSets.note })
    .from(trainingSets).where(inArray(trainingSets.entryId, entries.map((entry) => entry.id)));
  if (sets.some((set) => set.completedAt || set.note)) return true;
  if (sets.length === 0) return false;
  const [clip] = await db.select({ id: formCheckVideos.id }).from(formCheckVideos).where(inArray(formCheckVideos.setId, sets.map((set) => set.id))).limit(1);
  return clip !== undefined;
}

/** Removes a workout in progress that was opened and left as it was (no exercises, no content, default name). */
export async function deleteWorkoutIfEmpty(workoutId: string): Promise<boolean> {
  await initializeDatabase();
  const [workout] = await db.select({ name: workouts.name, endedAt: workouts.endedAt }).from(workouts).where(eq(workouts.id, workoutId)).limit(1);
  if (!workout || workout.endedAt || workout.name !== DEFAULT_WORKOUT_NAME) return false;
  const [entry] = await db.select({ id: exerciseEntries.id }).from(exerciseEntries).where(eq(exerciseEntries.workoutId, workoutId)).limit(1);
  if (entry || await workoutHasContent(workoutId)) return false;
  await deleteWorkout(workoutId);
  return true;
}

export const WORKOUT_NAME_MAX = 60;

/** Edits a finished workout without changing its completion status. */
export async function updateCompletedWorkoutDetails(
  workoutId: string,
  details: { name: string; notes?: string; startedAt: Date; endedAt: Date },
): Promise<void> {
  const name = details.name.trim();
  if (!name || name.length > WORKOUT_NAME_MAX) throw new RangeError('Workout name must be 1–60 characters');
  const start = details.startedAt.getTime();
  const end = details.endedAt.getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) throw new RangeError('A workout must end after it starts');
  if (start > Date.now()) throw new RangeError('A finished workout cannot start in the future');
  await initializeDatabase();
  await db.update(workouts)
    .set({ name, notes: details.notes === undefined ? undefined : details.notes.trim().slice(0, 1000) || null, startedAt: details.startedAt, endedAt: details.endedAt })
    .where(and(eq(workouts.id, workoutId), isNotNull(workouts.endedAt)));
  bumpFinishedVersion();
}

/**
 * Creates an empty, already finished workout in the past (a forgotten or untracked session), to be
 * filled in with the history editor.
 */
export async function createPastWorkout(input: { name: string; startedAt: Date; minutes: number }): Promise<string> {
  const name = input.name.trim();
  if (!name || name.length > WORKOUT_NAME_MAX) throw new RangeError('Workout name must be 1–60 characters');
  const start = input.startedAt.getTime();
  if (!Number.isFinite(start) || start > Date.now()) throw new RangeError('A past workout cannot start in the future');
  const minutes = Math.min(600, Math.max(1, Math.round(input.minutes)));
  await initializeDatabase();
  const workoutId = id();
  await db.insert(workouts).values({ id: workoutId, name, startedAt: input.startedAt, endedAt: new Date(start + minutes * 60_000) });
  bumpFinishedVersion();
  return workoutId;
}

/**
 * Turns a workout just built from a template into a finished one in the past: it gets its start
 * and end, and every set counts as done at the end. Used to log a program workout after the fact.
 */
export async function convertToPastWorkout(workoutId: string, startedAt: Date, minutes: number): Promise<void> {
  const start = startedAt.getTime();
  if (!Number.isFinite(start) || start > Date.now()) throw new RangeError('A past workout cannot start in the future');
  const endedAt = new Date(start + Math.min(600, Math.max(1, Math.round(minutes))) * 60_000);
  await initializeDatabase();
  await db.transaction(async (tx) => {
    const entries = await tx.select({ id: exerciseEntries.id }).from(exerciseEntries).where(eq(exerciseEntries.workoutId, workoutId));
    if (entries.length > 0) {
      const sets = await tx.select().from(trainingSets).where(inArray(trainingSets.entryId, entries.map((entry) => entry.id)));
      validatePairs(sets);
      await tx.update(trainingSets).set({ completedAt: endedAt }).where(inArray(trainingSets.entryId, entries.map((entry) => entry.id)));
    }
    await tx.update(workouts).set({ startedAt, endedAt }).where(eq(workouts.id, workoutId));
  });
  bumpFinishedVersion();
}

async function completedWorkoutEnd(workoutId: string): Promise<Date> {
  const [workout] = await db.select({ endedAt: workouts.endedAt }).from(workouts).where(eq(workouts.id, workoutId)).limit(1);
  if (!workout?.endedAt) throw new Error('Workout is not finished');
  return workout.endedAt;
}

/** Adds a set to an exercise of a finished workout, already marked as done. */
export async function addSetToCompletedWorkout(workoutId: string, entryId: string): Promise<string> {
  await initializeDatabase();
  await completedWorkoutEnd(workoutId);
  const [entry] = await db.select().from(exerciseEntries).where(eq(exerciseEntries.id, entryId));
  if (entry?.workoutId !== workoutId) throw new Error('Exercise does not belong to workout');
  const setId = await addSet(entryId);
  return setId;
}

/** Adds an exercise with one completed set to a finished workout. */
export async function addExerciseToCompletedWorkout(workoutId: string, exerciseId: string): Promise<string> {
  await initializeDatabase();
  const endedAt = await completedWorkoutEnd(workoutId);
  const entryId = await addExerciseToWorkout(workoutId, exerciseId);
  await db.update(trainingSets).set({ completedAt: endedAt }).where(eq(trainingSets.entryId, entryId));
  bumpFinishedVersion();
  return entryId;
}

/** Marks a set of a finished workout as done (at the workout's end) or not done. */
export async function setCompletedWorkoutSetDone(workoutId: string, setId: string, done: boolean): Promise<void> {
  await initializeDatabase();
  const endedAt = await completedWorkoutEnd(workoutId);
  await assertSetWorkout(setId, workoutId);
  await db.update(trainingSets).set({ completedAt: done ? endedAt : null }).where(await pairCondition(setId));
  bumpFinishedVersion();
}

/** Names of finished workouts, newest first; programs use them to know which session comes next. */
export async function listRecentWorkoutNames(limit = 200): Promise<string[]> {
  await initializeDatabase();
  const rows = await db.select({ name: workouts.name }).from(workouts)
    .where(isNotNull(workouts.endedAt)).orderBy(desc(workouts.startedAt)).limit(limit);
  return rows.map((row) => row.name);
}

export async function listRecentWorkouts(limit = 365): Promise<WorkoutHistoryItem[]> {
  await initializeDatabase();
  const rows = await db
    .select(historyColumns)
    .from(workouts)
    .where(isNotNull(workouts.endedAt))
    .orderBy(desc(workouts.startedAt))
    .limit(limit);
  return withSetCounts(rows);
}

/**
 * One page of finished workouts, newest first. `after` is the last workout of the previous page:
 * the page continues strictly after it (start time, then id, so equal start times are not skipped).
 */
export async function listWorkoutsPage(limit: number, after?: { startedAt: Date; id: string }): Promise<WorkoutHistoryItem[]> {
  await initializeDatabase();
  const rows = await db
    .select(historyColumns)
    .from(workouts)
    .where(and(
      isNotNull(workouts.endedAt),
      after ? or(lt(workouts.startedAt, after.startedAt), and(eq(workouts.startedAt, after.startedAt), lt(workouts.id, after.id))) : undefined,
    ))
    .orderBy(desc(workouts.startedAt), desc(workouts.id))
    .limit(limit);
  return withSetCounts(rows);
}

/** Finished workouts started in [from, to), newest first: one day of the Log, for instance. */
export async function listWorkoutsBetween(from: Date, to: Date): Promise<WorkoutHistoryItem[]> {
  await initializeDatabase();
  const rows = await db
    .select(historyColumns)
    .from(workouts)
    .where(and(isNotNull(workouts.endedAt), gte(workouts.startedAt, from), lt(workouts.startedAt, to)))
    .orderBy(desc(workouts.startedAt), desc(workouts.id));
  return withSetCounts(rows);
}

/** Start times of the finished workouts in [from, to), for the calendar's dots. */
export async function listWorkoutStarts(from: Date, to: Date): Promise<Date[]> {
  await initializeDatabase();
  const rows = await db
    .select({ startedAt: workouts.startedAt })
    .from(workouts)
    .where(and(isNotNull(workouts.endedAt), gte(workouts.startedAt, from), lt(workouts.startedAt, to)));
  return rows.map((row) => row.startedAt);
}

const historyColumns = { id: workouts.id, name: workouts.name, startedAt: workouts.startedAt, endedAt: workouts.endedAt };

/** Adds the completed set count (an L/R pair counts once) to each workout, in one query. */
async function withSetCounts(rows: { id: string; name: string; startedAt: Date; endedAt: Date | null }[]): Promise<WorkoutHistoryItem[]> {
  const setCounts = rows.length === 0 ? [] : await db
    .select({ workoutId: exerciseEntries.workoutId, pairId: trainingSets.pairId, side: trainingSets.side, completedAt: trainingSets.completedAt, kind: trainingSets.kind, rpe: trainingSets.rpe })
    .from(trainingSets)
    .innerJoin(exerciseEntries, eq(trainingSets.entryId, exerciseEntries.id))
    .where(and(inArray(exerciseEntries.workoutId, rows.map((workout) => workout.id)), isNotNull(trainingSets.completedAt)));
  const hardRpe = readHardRpe();
  const setsOf = new Map<string, typeof setCounts>();
  for (const set of setCounts) {
    const list = setsOf.get(set.workoutId);
    if (list) list.push(set);
    else setsOf.set(set.workoutId, [set]);
  }
  return rows.map((workout) => ({
    ...workout,
    endedAt: workout.endedAt!,
    setCount: completedSetCount(setsOf.get(workout.id) ?? []),
    hardSets: countHardSets(setsOf.get(workout.id) ?? [], hardRpe),
  }));
}

/**
 * Lets an exercise measured in reps or time carry added load (or assistance): reps becomes
 * reps_load and time becomes time_load. Loaded metrics count everything the plain ones do, so
 * past sets keep their records. Returns true when the metric changed.
 */
export async function enableExerciseLoad(exerciseId: string): Promise<boolean> {
  await initializeDatabase();
  const [exercise] = await db.select({ metric: exercises.metric }).from(exercises).where(eq(exercises.id, exerciseId));
  const next = exercise?.metric === 'reps' ? 'reps_load' : exercise?.metric === 'time' ? 'time_load' : null;
  if (!next) return false;
  await db.update(exercises).set({ metric: next }).where(eq(exercises.id, exerciseId));
  bumpFinishedVersion();
  return true;
}

/** Rates the form of one set, 1–5 in half steps; null clears it. */
export async function setSetFormRating(setId: string, rating: number | null): Promise<void> {
  await initializeDatabase();
  if (rating !== null && !isValidFormRating(rating)) throw new RangeError('Form ratings go from 1 to 5 in half steps');
  await db.update(trainingSets).set({ formRating: rating }).where(eq(trainingSets.id, setId));
  await bumpIfFinished({ setId });
}

/** Rates the range of motion of one set, 1–5 in half steps like form; null clears it. */
export async function setSetRomRating(setId: string, rating: number | null): Promise<void> {
  await initializeDatabase();
  if (rating !== null && !isValidFormRating(rating)) throw new RangeError('ROM ratings go from 1 to 5 in half steps');
  await db.update(trainingSets).set({ romRating: rating }).where(eq(trainingSets.id, setId));
  await bumpIfFinished({ setId });
}

/**
 * Sets the average RPE, form or ROM of an exercise in a workout by giving that value to every completed
 * working set (the averages are computed from the sets everywhere else); null clears it.
 */
export async function setEntryAverages(entryId: string, values: { rpe?: number | null; formRating?: number | null; romRating?: number | null }): Promise<void> {
  await initializeDatabase();
  if (values.rpe != null && !isValidRpe(values.rpe)) throw new RangeError('RPE must be between 1 and 10 in half steps');
  if (values.formRating != null && !isValidFormRating(values.formRating)) throw new RangeError('Form ratings go from 1 to 5 in half steps');
  if (values.romRating != null && !isValidFormRating(values.romRating)) throw new RangeError('ROM ratings go from 1 to 5 in half steps');
  const patch = { ...(values.romRating !== undefined ? { romRating: values.romRating } : {}), ...(values.rpe !== undefined ? { rpe: values.rpe } : {}), ...(values.formRating !== undefined ? { formRating: values.formRating } : {}) };
  if (Object.keys(patch).length === 0) return;
  await db.update(trainingSets).set(patch)
    .where(and(eq(trainingSets.entryId, entryId), eq(trainingSets.kind, 'working'), isNotNull(trainingSets.completedAt)));
  await bumpIfFinished({ entryId });
}

/** Chooses the finished workout an exercise of a workout is compared with; null goes back to the default. */
export async function setEntryCompareWorkout(entryId: string, workoutId: string | null): Promise<void> {
  await initializeDatabase();
  await db.update(exerciseEntries).set({ compareWorkoutId: workoutId }).where(eq(exerciseEntries.id, entryId));
}

export interface ComparableWorkout { workoutId: string; name: string; startedAt: Date }

/** Finished workouts with completed working sets of an exercise, newest first, to pick a comparison from. */
export async function listComparableWorkouts(exerciseId: string, excludeWorkoutId: string, limit = 30): Promise<ComparableWorkout[]> {
  await initializeDatabase();
  return db.selectDistinct({ workoutId: workouts.id, name: workouts.name, startedAt: workouts.startedAt })
    .from(trainingSets)
    .innerJoin(exerciseEntries, eq(trainingSets.entryId, exerciseEntries.id))
    .innerJoin(workouts, eq(exerciseEntries.workoutId, workouts.id))
    .where(and(eq(exerciseEntries.exerciseId, exerciseId), isNotNull(workouts.endedAt), isNotNull(trainingSets.completedAt), eq(trainingSets.kind, 'working'), ne(workouts.id, excludeWorkoutId)))
    .orderBy(desc(workouts.startedAt)).limit(limit);
}

/** Sets the RPE the program planned for a set; null clears it. */
export async function setSetTargetRpe(setId: string, rpe: number | null): Promise<void> {
  await initializeDatabase();
  if (rpe !== null && !isValidRpe(rpe)) throw new RangeError('Invalid target RPE');
  await db.update(trainingSets).set({ targetRpe: rpe }).where(eq(trainingSets.id, setId));
}

/** Saves an optional free-text note on a set; blank text clears it. */
export async function updateSetNote(setId: string, note: string): Promise<void> {
  await initializeDatabase();
  const trimmed = note.trim().slice(0, 500);
  await db.update(trainingSets).set({ note: trimmed || null }).where(eq(trainingSets.id, setId));
}

/** Saves an optional free-text note on an exercise within a workout; blank text clears it. */
export async function updateEntryNote(entryId: string, note: string): Promise<void> {
  await initializeDatabase();
  const trimmed = note.trim().slice(0, 1000);
  await db.update(exerciseEntries).set({ notes: trimmed || null }).where(eq(exerciseEntries.id, entryId));
}

/** Switches a set between warm-up and working; its own rest is cleared so the kind's rest applies. */
export async function setSetKind(setId: string, kind: SetKind): Promise<void> {
  await initializeDatabase();
  await db.update(trainingSets).set({ kind, restSec: null }).where(await pairCondition(setId));
  await bumpIfFinished({ setId });
}

/**
 * Adds a warm-up set (a left/right pair for unilateral exercises) after the warm-ups the exercise already
 * has and before its first working set, which is where warm-ups are done. It starts from the values of the
 * set it follows, like any new set, and its own rest is left to the warm-up default.
 */
export async function addWarmupSet(entryId: string): Promise<string> {
  const created = await addSet(entryId);
  const rows = await db.select().from(trainingSets).where(eq(trainingSets.entryId, entryId)).orderBy(asc(trainingSets.index));
  const added = rows.find((row) => row.id === created);
  const groups = groupSets(rows);
  const newGroup = groups.find((group) => group.some((row) => row.id === created));
  if (!added || !newGroup) return created;
  const others = groups.filter((group) => group !== newGroup);
  const leading = others.findIndex((group) => group[0].kind !== 'warmup');
  const position = leading < 0 ? others.length : leading;
  const ordered = [...others.slice(0, position), newGroup, ...others.slice(position)];
  await db.transaction(async (tx) => {
    for (const [position2, group] of ordered.entries()) {
      for (const row of group) {
        await tx.update(trainingSets).set({ index: position2 + 1, ...(group === newGroup ? { kind: 'warmup', restSec: null, tempo: null } : {}) }).where(eq(trainingSets.id, row.id));
      }
    }
  });
  await bumpIfFinished({ entryId });
  return created;
}

/**
 * "Copy last time to all sets" also brings the warm-ups: those of last time that this exercise does not have yet
 * (by position) are added in front of the working sets, with last time's values.
 */
export async function addWarmupsFromLastTime(entryId: string, warmups: readonly PreviousSetValues[]): Promise<number> {
  await initializeDatabase();
  const rows = await db.select().from(trainingSets).where(eq(trainingSets.entryId, entryId)).orderBy(asc(trainingSets.index));
  const missing = groupSets(warmups).slice(groupSets(rows.filter((row) => row.kind === 'warmup')).length);
  for (const group of missing) {
    const created = await addWarmupSet(entryId);
    const [first] = await db.select().from(trainingSets).where(eq(trainingSets.id, created));
    const added = first?.pairId ? await db.select().from(trainingSets).where(eq(trainingSets.pairId, first.pairId)) : first ? [first] : [];
    for (const row of added) await copyValuesToSet(row.id, group.find((item) => item.side === row.side) ?? group[0]);
  }
  return missing.length;
}

/**
 * Appends any working sets from last time that this exercise does not have yet (by position),
 * preserving L/R unilateral pairs and copying their values, notes, and bands.
 */
export async function addWorkingSetsFromLastTime(entryId: string, workingSets: readonly PreviousSetValues[]): Promise<number> {
  await initializeDatabase();
  const [entryExercise] = await db
    .select({ unilateral: exercises.unilateral, endedAt: workouts.endedAt })
    .from(exerciseEntries)
    .innerJoin(exercises, eq(exerciseEntries.exerciseId, exercises.id))
    .innerJoin(workouts, eq(exerciseEntries.workoutId, workouts.id))
    .where(eq(exerciseEntries.id, entryId))
    .limit(1);
  const rows = await db.select().from(trainingSets).where(eq(trainingSets.entryId, entryId)).orderBy(asc(trainingSets.index));
  const existingWorkingCount = groupSets(rows.filter((row) => row.kind === 'working')).length;
  const missing = groupSets(workingSets).slice(existingWorkingCount);
  if (missing.length === 0) return 0;

  let nextIndex = rows.reduce((max, row) => Math.max(max, row.index), 0) + 1;
  await db.transaction(async (tx) => {
    for (const group of missing) {
      const isPair = Boolean(
        entryExercise?.unilateral ||
          group.length > 1 ||
          group.some((item) => item.pairId || item.side === 'left' || item.side === 'right'),
      );
      if (isPair) {
        const pairId = id();
        for (const side of ['left', 'right'] as const) {
          const source = group.find((item) => item.side === side) ?? group[0];
          const bandsJson = source.bands && source.bands.length > 0 ? JSON.stringify(source.bands) : null;
          await tx.insert(trainingSets).values({
            id: id(),
            entryId,
            index: nextIndex,
            kind: 'working',
            reps: source.reps ?? null,
            durationSec: source.durationSec ?? null,
            distanceM: source.distanceM ?? null,
            addedLoadKg: source.addedLoadKg ?? 0,
            bands: bandsJson,
            assistKg: bandsJson ? (source.assistKg ?? null) : null,
            note: source.note ?? null,
            tempo: source.tempo ?? null,
            side,
            pairId,
            completedAt: entryExercise?.endedAt ?? null,
          });
        }
      } else {
        const source = group[0];
        const bandsJson = source.bands && source.bands.length > 0 ? JSON.stringify(source.bands) : null;
        await tx.insert(trainingSets).values({
          id: id(),
          entryId,
          index: nextIndex,
          kind: 'working',
          reps: source.reps ?? null,
          durationSec: source.durationSec ?? null,
          distanceM: source.distanceM ?? null,
          addedLoadKg: source.addedLoadKg ?? 0,
          bands: bandsJson,
          assistKg: bandsJson ? (source.assistKg ?? null) : null,
          note: source.note ?? null,
          tempo: source.tempo ?? null,
          side: 'both',
          pairId: null,
          completedAt: entryExercise?.endedAt ?? null,
        });
      }
      nextIndex += 1;
    }
  });
  await bumpIfFinished({ entryId });
  return missing.length;
}

/** Sets the rest after every not-yet-completed set of one kind in an exercise. */
export async function setEntryRest(entryId: string, kind: SetKind, seconds: number): Promise<void> {
  await initializeDatabase();
  await db.update(trainingSets).set({ restSec: seconds })
    .where(and(eq(trainingSets.entryId, entryId), eq(trainingSets.kind, kind), isNull(trainingSets.completedAt)));
}

/**
 * Sets (or clears, with null) how reps are done: on one set with its other side, or on every working set of the
 * exercise still to do (all of them in a finished workout). Returns how many sets changed.
 */
export async function setTempo(target: { setId: string } | { entryId: string }, tempo: string | null): Promise<number> {
  const value = cleanTempo(tempo);
  if (tempo !== null && value === null) throw new RangeError('Invalid tempo');
  await initializeDatabase();
  const changed = await db.update(trainingSets).set({ tempo: value }).where('setId' in target ? await pairCondition(target.setId)
    : and(eq(trainingSets.entryId, target.entryId), eq(trainingSets.kind, 'working'), await entryFinished(target.entryId) ? undefined : isNull(trainingSets.completedAt)))
    .returning({ id: trainingSets.id });
  await bumpIfFinished(target);
  return changed.length;
}

async function entryFinished(entryId: string): Promise<boolean> {
  const [row] = await db.select({ endedAt: workouts.endedAt }).from(exerciseEntries).innerJoin(workouts, eq(exerciseEntries.workoutId, workouts.id)).where(eq(exerciseEntries.id, entryId)).limit(1);
  return Boolean(row?.endedAt);
}

/** Saves (or clears, with null) the RPE of a set. */
export async function updateSetRpe(setId: string, rpe: number | null): Promise<void> {
  if (rpe !== null && !isValidRpe(rpe)) throw new RangeError('RPE must be between 1 and 10 in half steps');
  await initializeDatabase();
  await db.update(trainingSets).set({ rpe }).where(eq(trainingSets.id, setId));
  await bumpIfFinished({ setId });
}

/** Removes a set with its clips, then renumbers the remaining sets of that exercise from 1. */
export async function removeSet(setId: string): Promise<void> {
  await initializeDatabase();
  const [set] = await db.select({ entryId: trainingSets.entryId }).from(trainingSets).where(eq(trainingSets.id, setId)).limit(1);
  if (!set) return;
  const finished = await isFinished({ setId });
  const condition = await pairCondition(setId);
  const removed = await db.select({ id: trainingSets.id }).from(trainingSets).where(condition);
  await deleteFormCheckVideosForSets(removed.map((s) => s.id));
  await db.transaction(async (tx) => {
  await tx.delete(trainingSets).where(condition);
  const remaining = await tx.select().from(trainingSets)
    .where(eq(trainingSets.entryId, set.entryId)).orderBy(asc(trainingSets.index));
  for (const [position, group] of groupSets(remaining).entries()) {
    for (const row of group) await tx.update(trainingSets).set({ index: position + 1 }).where(eq(trainingSets.id, row.id));
  }
  });
  if (finished) bumpFinishedVersion();
}

/** Removes an exercise from a workout together with its sets and their clips. */
export async function removeExerciseEntry(entryId: string): Promise<void> {
  await initializeDatabase();
  const finished = await isFinished({ entryId });
  const sets = await db.select({ id: trainingSets.id }).from(trainingSets).where(eq(trainingSets.entryId, entryId));
  await deleteFormCheckVideosForSets(sets.map((set) => set.id));
  await db.delete(exerciseEntries).where(eq(exerciseEntries.id, entryId));
  if (finished) bumpFinishedVersion();
}

/** What a removal took away, kept briefly so it can be put back ("Restore" in the undo toast). */
export interface RemovedRows {
  videos?: (typeof formCheckVideos.$inferSelect)[];
  entry: typeof exerciseEntries.$inferSelect | null;
  sets: (typeof trainingSets.$inferSelect)[];
}

/**
 * Removes a whole set group, retaining its clips on disk and their metadata for undo. Once the undo is
 * no longer offered, `discardRemoved` deletes the kept files.
 */
export async function removeSetWithUndo(setId: string): Promise<RemovedRows | null> {
  await initializeDatabase();
  const [row] = await db.select().from(trainingSets).where(eq(trainingSets.id, setId)).limit(1);
  if (!row) return null;
  const finished = await isFinished({ setId });
  const sets = await db.select().from(trainingSets).where(await pairCondition(setId));
  const videos = await db.select().from(formCheckVideos).where(inArray(formCheckVideos.setId, sets.map((s) => s.id)));
  retainClipFiles(videos.map((video) => video.fileName));
  await db.transaction(async (tx) => {
    await tx.delete(formCheckVideos).where(inArray(formCheckVideos.setId, sets.map((s) => s.id)));
    await tx.delete(trainingSets).where(inArray(trainingSets.id, sets.map((s) => s.id)));
    const remaining = await tx.select().from(trainingSets).where(eq(trainingSets.entryId, row.entryId)).orderBy(asc(trainingSets.index));
    for (const [position, group] of groupSets(remaining).entries()) for (const s of group) await tx.update(trainingSets).set({ index: position + 1 }).where(eq(trainingSets.id, s.id));
  });
  if (finished) bumpFinishedVersion();
  return { entry: null, sets, videos };
}

/**
 * Removes every set of an exercise (or of a whole workout) and keeps the exercises, so a workout can start over.
 * Returns a snapshot for `restoreRemoved`; clips stay on disk until `discardRemoved`.
 */
export async function clearSetsWithUndo(scope: { entryId: string } | { workoutId: string }): Promise<RemovedRows | null> {
  await initializeDatabase();
  const entryIds = 'entryId' in scope
    ? [scope.entryId]
    : (await db.select({ id: exerciseEntries.id }).from(exerciseEntries).where(eq(exerciseEntries.workoutId, scope.workoutId))).map((row) => row.id);
  if (entryIds.length === 0) return null;
  const sets = await db.select().from(trainingSets).where(inArray(trainingSets.entryId, entryIds)).orderBy(asc(trainingSets.entryId), asc(trainingSets.index));
  if (sets.length === 0) return null;
  const finished = await isFinished('entryId' in scope ? { entryId: scope.entryId } : { entryId: entryIds[0] });
  const videos = await db.select().from(formCheckVideos).where(inArray(formCheckVideos.setId, sets.map((set) => set.id)));
  retainClipFiles(videos.map((video) => video.fileName));
  await db.transaction(async (tx) => {
    if (videos.length > 0) await tx.delete(formCheckVideos).where(inArray(formCheckVideos.id, videos.map((video) => video.id)));
    await tx.delete(trainingSets).where(inArray(trainingSets.id, sets.map((set) => set.id)));
  });
  if (finished) bumpFinishedVersion();
  return { entry: null, sets, videos };
}

/**
 * Removes the sets of an exercise that are not logged yet and keeps the logged ones, renumbered. A left / right
 * pair with one side logged stays whole. Returns a snapshot for `restoreRemoved`, or null with nothing to remove.
 */
export async function removeOpenSetsWithUndo(entryId: string): Promise<RemovedRows | null> {
  await initializeDatabase();
  const all = await db.select().from(trainingSets).where(eq(trainingSets.entryId, entryId)).orderBy(asc(trainingSets.index));
  const groups = groupSets(all);
  const kept = groups.filter((group) => group.some((set) => set.completedAt));
  const sets = groups.filter((group) => !group.some((set) => set.completedAt)).flat();
  if (sets.length === 0) return null;
  const videos = await db.select().from(formCheckVideos).where(inArray(formCheckVideos.setId, sets.map((set) => set.id)));
  retainClipFiles(videos.map((video) => video.fileName));
  await db.transaction(async (tx) => {
    if (videos.length > 0) await tx.delete(formCheckVideos).where(inArray(formCheckVideos.id, videos.map((video) => video.id)));
    await tx.delete(trainingSets).where(inArray(trainingSets.id, sets.map((set) => set.id)));
    for (const [position, group] of kept.entries()) for (const set of group) {
      if (set.index !== position + 1) await tx.update(trainingSets).set({ index: position + 1 }).where(eq(trainingSets.id, set.id));
    }
  });
  await bumpIfFinished({ entryId });
  return { entry: null, sets, videos };
}

/**
 * Removes an exercise with its sets and returns a snapshot that `restoreRemoved` can put back. Like
 * `removeSetWithUndo`, its clips stay on disk until `discardRemoved`.
 */
export async function removeExerciseEntryWithUndo(entryId: string): Promise<RemovedRows | null> {
  await initializeDatabase();
  const [entry] = await db.select().from(exerciseEntries).where(eq(exerciseEntries.id, entryId)).limit(1);
  if (!entry) return null;
  const finished = await isFinished({ entryId });
  const sets = await db.select().from(trainingSets).where(eq(trainingSets.entryId, entryId)).orderBy(asc(trainingSets.index));
  const videos = sets.length === 0 ? [] : await db.select().from(formCheckVideos).where(inArray(formCheckVideos.setId, sets.map((s) => s.id)));
  retainClipFiles(videos.map((video) => video.fileName));
  await db.transaction(async (tx) => {
    if (videos.length > 0) await tx.delete(formCheckVideos).where(inArray(formCheckVideos.id, videos.map((video) => video.id)));
    await tx.delete(trainingSets).where(eq(trainingSets.entryId, entryId));
    await tx.delete(exerciseEntries).where(eq(exerciseEntries.id, entryId));
  });
  if (finished) bumpFinishedVersion();
  return { entry, sets, videos };
}

/**
 * Ends the undo of a removal: deletes the clip files it kept on disk. Files a restore put back in use
 * are kept, so calling it after "Restore" (e.g. whenever the undo toast hides) is safe.
 */
export async function discardRemoved(removed: RemovedRows | null): Promise<void> {
  const fileNames = removed?.videos?.map((video) => video.fileName) ?? [];
  if (fileNames.length === 0) return;
  releaseClipFiles(fileNames);
  await deleteClipFilesIfUnused(fileNames);
}

/**
 * Puts removed rows back. A single restored set takes its old number again and the sets after it
 * move down one, so the order is what it was before the removal.
 */
export async function restoreRemoved(removed: RemovedRows): Promise<void> {
  await initializeDatabase();
  const entryId = removed.entry?.id ?? removed.sets[0]?.entryId;
  await db.transaction(async (tx) => {
    if (removed.entry) {
      await tx.insert(exerciseEntries).values(removed.entry);
      if (removed.sets.length > 0) await tx.insert(trainingSets).values(removed.sets);
      if (removed.videos?.length) await tx.insert(formCheckVideos).values(removed.videos);
      return;
    }
    for (const group of groupSets(removed.sets)) {
      const set = group[0];
      const later = await tx.select({ id: trainingSets.id, index: trainingSets.index }).from(trainingSets)
        .where(eq(trainingSets.entryId, set.entryId)).orderBy(desc(trainingSets.index));
      for (const row of later) {
        if (row.index >= set.index) await tx.update(trainingSets).set({ index: row.index + 1 }).where(eq(trainingSets.id, row.id));
      }
      await tx.insert(trainingSets).values(group);
    }
    if (removed.videos?.length) await tx.insert(formCheckVideos).values(removed.videos);
  });
  releaseClipFiles(removed.videos?.map((video) => video.fileName) ?? []);
  if (entryId) await bumpIfFinished({ entryId });
}

export interface PreviousPerformance {
  workoutStartedAt: Date;
  /** Working sets only. */
  sets: PreviousSetValues[];
  /** Warm-up sets, matched with the warm-ups of the current workout by position. */
  warmups: PreviousSetValues[];
}

export type PreviousSetValues = Pick<SessionSet, 'reps' | 'durationSec' | 'distanceM' | 'addedLoadKg' | 'rpe' | 'note' | 'side' | 'pairId'> & { kind?: SetKind; restSec?: number | null; formRating?: number | null; romRating?: number | null; bands?: SetBand[]; assistKg?: number | null; cluster?: ClusterSetData | null; tempo?: string | null };

/** Fills an open set with the values of a set from last time, note, tempo, bands and cluster structure included, but not RPE, form or ROM. */
export async function copyValuesToSet(setId: string, values: PreviousSetValues): Promise<void> {
  await initializeDatabase();
  const { reps, durationSec, distanceM, addedLoadKg, note } = values;
  const bands = values.bands && values.bands.length > 0 ? { bands: JSON.stringify(values.bands), assistKg: values.assistKg ?? null } : {};
  const clusterMode: 'reps' | 'time' = values.durationSec != null && values.reps == null ? 'time' : 'reps';
  const cluster = values.cluster ? { cluster: serializeClusterSet(resetClusterForNextSet(values.cluster, clusterMode)) } : {};
  await db.update(trainingSets).set({ reps, durationSec, distanceM, addedLoadKg, note, ...bands, ...cluster, ...(values.tempo ? { tempo: values.tempo } : {}) }).where(eq(trainingSets.id, setId));
  await bumpIfFinished({ setId });
}

/** Repeats a finished workout unless another one is in progress, whose name is returned instead. */
export async function repeatWorkoutIfIdle(sourceId: string): Promise<{ workoutId: string } | { active: { id: string; name: string } }> {
  const active = await getActiveWorkout();
  if (active) return { active: { id: active.id, name: active.name } };
  return { workoutId: await repeatWorkout(sourceId) };
}

/**
 * Starts a new workout with the same name, exercises and completed sets (kind, values, rest, notes) as
 * a finished one. Exercises without completed sets are left out. Returns the new workout id.
 */
export async function repeatWorkout(sourceId: string): Promise<string> {
  await initializeDatabase();
  const [source] = await db.select({ name: workouts.name, groupLayout: workouts.groupLayout }).from(workouts).where(eq(workouts.id, sourceId)).limit(1);
  if (!source) throw new Error('Workout not found');
  const entries = await db.select().from(exerciseEntries).where(eq(exerciseEntries.workoutId, sourceId)).orderBy(asc(exerciseEntries.order));
  const sourceSets = entries.length === 0 ? [] : await db.select().from(trainingSets)
    .where(and(inArray(trainingSets.entryId, entries.map((entry) => entry.id)), isNotNull(trainingSets.completedAt))).orderBy(asc(trainingSets.index));
  const workoutId = id();
  const newEntries: (typeof exerciseEntries.$inferInsert)[] = [];
  const supersetIds = new Map(entries.flatMap((entry) => entry.groupId ? [entry.groupId] : []).map((groupId) => [groupId, id()]));
  const layout = parseWorkoutGroupLayout(source.groupLayout);
  if (layout) layout.supersets = layout.supersets.flatMap((group) => {
    const newId = supersetIds.get(group.id);
    return newId ? [{ ...group, id: newId }] : [];
  });
  const newSets: (typeof trainingSets.$inferInsert)[] = [];
  for (const entry of entries) {
    const sets = sourceSets.filter((set) => set.entryId === entry.id);
    if (sets.length === 0) continue;
    validatePairs(sets, true);
    const entryId = id();
    newEntries.push({ id: entryId, workoutId, exerciseId: entry.exerciseId, order: newEntries.length + 1, notes: entry.notes, groupId: entry.groupId ? supersetIds.get(entry.groupId) : null, groupType: entry.groupType, workoutGroupId: entry.workoutGroupId, unilateralRestMode: entry.unilateralRestMode, block: entry.block, apparatusId: entry.apparatusId, totalTarget: entry.totalTarget });
    const pairIds = new Map(sets.filter((s) => s.pairId).map((s) => [s.pairId, id()]));
    newSets.push(...sets.map((set) => {
      const parsedCluster = parseClusterSet(set.cluster);
      const clusterMode: 'reps' | 'time' = set.durationSec != null && set.reps == null ? 'time' : 'reps';
      return {
        // How hard and how clean it was belong to that day: the copy starts without them.
        ...set,
        id: id(),
        pairId: set.pairId ? pairIds.get(set.pairId)! : null,
        entryId,
        cluster: parsedCluster ? serializeClusterSet(resetClusterForNextSet(parsedCluster, clusterMode)) : null,
        completedAt: null,
        rpe: null,
        formRating: null,
        romRating: null,
      };
    }));
  }
  const bodyweightKg = await latestBodyweightKg();
  // One transaction: a failure part-way leaves no half-copied workout open.
  await db.transaction(async (tx) => {
    await tx.insert(workouts).values({ id: workoutId, name: source.name, groupLayout: layout ? JSON.stringify(layout) : null, startedAt: new Date(), bodyweightKg });
    if (newEntries.length > 0) await tx.insert(exerciseEntries).values(newEntries);
    for (let start = 0; start < newSets.length; start += INSERT_CHUNK) await tx.insert(trainingSets).values(newSets.slice(start, start + INSERT_CHUNK));
  });
  return workoutId;
}

/** Rows per multi-row insert, well under SQLite's limit on bound parameters. */
const INSERT_CHUNK = 100;

/** One set (one row, or the two rows of an L/R pair) planned before the workout starts. */
export type PlannedSet = {
  side: 'both' | 'left' | 'right';
  reps: number | null;
  durationSec: number | null;
  distanceM: number | null;
  addedLoadKg: number;
  restSec: number | null;
  targetRpe: number | null;
  tempo?: string | null;
  /** Defaults to a working set. */
  kind?: SetKind;
  bands?: SetBand[];
  assistKg?: number | null;
  cluster?: ClusterSetData | null;
}[];

export interface PlannedEntry {
  exerciseId: string;
  notes?: string | null;
  totalTarget?: number | null;
  /** The part of the workout chosen in the program; without it a mobility exercise after other work goes to the mobility block. */
  block?: Block | null;
  /** Neighbours with the same mark become a superset, with this rest between them. */
  superset?: string | null;
  supersetRestSec?: number;
  /** The rest between them in the first round, when it differs. */
  supersetFirstRestSec?: number;
  sets: PlannedSet[];
}

/**
 * Adds exercises with their planned sets to a workout in progress, in one transaction, in the same
 * shape `addExerciseToWorkout` and `addSet` build one by one: a mobility exercise after other work
 * goes to the mobility block, and an L/R pair shares its index and a pair id. Returns the entry ids.
 */
export async function addPlannedEntries(workoutId: string, planned: readonly PlannedEntry[]): Promise<string[]> {
  await initializeDatabase();
  if (planned.length === 0) return [];
  for (const entry of planned) {
    for (const set of entry.sets) {
      if (set.length === 0 || set.length > 2 || (set.length === 2) !== set.every((row) => row.side !== 'both')) throw new Error('Invalid planned set');
      for (const row of set) {
        for (const field of SET_VALUE_FIELDS) {
          const v = row[field];
          if (v !== null && !isValidSetValue(field, v)) throw new Error('Invalid workout set value');
        }
        if (row.restSec !== null && (!Number.isInteger(row.restSec) || row.restSec < 0 || row.restSec > 3600)) throw new RangeError('Rest time must be an integer between 0 and 3600 seconds.');
        if (row.targetRpe !== null && !isValidRpe(row.targetRpe)) throw new RangeError('Invalid target RPE');
      }
    }
  }
  const existing = await db.select({ id: exerciseEntries.id, order: exerciseEntries.order, block: exerciseEntries.block, category: exercises.category, extra: exercises.extraCategories })
    .from(exerciseEntries).innerJoin(exercises, eq(exerciseEntries.exerciseId, exercises.id)).where(eq(exerciseEntries.workoutId, workoutId));
  const added = await db.select({ id: exercises.id, category: exercises.category, extra: exercises.extraCategories }).from(exercises)
    .where(inArray(exercises.id, [...new Set(planned.map((entry) => entry.exerciseId))]));
  const kindOf = new Map(added.map((row) => [row.id, row]));
  const isMobility = (row?: { category: string; extra: string }) => !!row && (row.category === 'mobility' || row.extra.includes('"mobility"'));
  let anyOther = existing.some((row) => !isMobility(row));
  let order = existing.reduce((last, row) => Math.max(last, row.order), 0);
  const newEntries: (typeof exerciseEntries.$inferInsert & { order: number; block: string | null })[] = [];
  const newSets: (typeof trainingSets.$inferInsert)[] = [];
  let superset = null as { mark: string; id: string; type: string } | null;
  for (const [place, entry] of planned.entries()) {
    const mark = entry.superset ?? null;
    if (mark === null) superset = null;
    else if (superset?.mark !== mark) {
      // One exercise alone is no superset.
      const rest = entry.supersetRestSec ?? 0;
      superset = planned[place + 1]?.superset === mark ? { mark, id: id(), type: formatSupersetType({ mode: rest > 0 ? 'between' : 'round', betweenSec: rest, firstSec: entry.supersetFirstRestSec }) } : null;
    }
    const exercise = kindOf.get(entry.exerciseId);
    if (!exercise) throw new Error('Exercise not found');
    const mobility = isMobility(exercise);
    const entryId = id();
    order += 1;
    newEntries.push({ id: entryId, workoutId, exerciseId: entry.exerciseId, order, block: entry.block && entry.block !== 'main' ? entry.block : entry.block === undefined && mobility && anyOther ? 'mobility' : null, notes: entry.notes?.trim().slice(0, 1000) || null, totalTarget: entry.totalTarget != null && entry.totalTarget > 0 ? entry.totalTarget : null, groupId: superset?.id ?? null, groupType: superset?.type ?? null });
    if (!mobility) anyOther = true;
    for (const [position, set] of entry.sets.entries()) {
      const pairId = set.length === 2 ? id() : null;
      for (const { bands, assistKg, kind, cluster, ...row } of set) {
        const hasBands = !!bands && bands.length > 0;
        newSets.push({ ...row, id: id(), entryId, index: position + 1, kind: kind ?? 'working', pairId, band: null, bands: hasBands ? JSON.stringify(bands) : null, assistKg: hasBands ? assistKg ?? null : null, cluster: serializeClusterSet(cluster), rpe: null, note: null, completedAt: null });
      }
    }
  }
  // Every block stays contiguous, as normalizeBlockOrder keeps it.
  const ordered = sortByBlock([...existing, ...newEntries]);
  await db.transaction(async (tx) => {
    for (const [position, row] of ordered.entries()) {
      const fresh = newEntries.find((entry) => entry.id === row.id);
      if (fresh) fresh.order = position + 1;
      else if (row.order !== position + 1) await tx.update(exerciseEntries).set({ order: position + 1 }).where(eq(exerciseEntries.id, row.id));
    }
    await tx.insert(exerciseEntries).values(newEntries);
    for (let start = 0; start < newSets.length; start += INSERT_CHUNK) await tx.insert(trainingSets).values(newSets.slice(start, start + INSERT_CHUNK));
  });
  await bumpIfFinished({ workoutId });
  return newEntries.map((entry) => entry.id!);
}

/**
 * Completed sets from the most recent finished workout that included each exercise. With
 * `apparatusOf`, an exercise whose apparatus changes the difficulty only looks at workouts done on
 * the apparatus given for it (a past workout without one counts as the exercise default).
 */
/**
 * The done sets (warm-ups and working, told apart by `kind`) of the latest finished workout with this name (a program day is recognised
 * by its name), by exercise, in the order they were logged; empty when it was never done.
 */
export async function getLastSameWorkoutSets(name: string, excludeWorkoutId: string): Promise<Map<string, PreviousSetValues[]>> {
  await initializeDatabase();
  const result = new Map<string, PreviousSetValues[]>();
  const [last] = await db.select({ id: workouts.id }).from(workouts)
    .where(and(eq(workouts.name, name), isNotNull(workouts.endedAt), ne(workouts.id, excludeWorkoutId)))
    .orderBy(desc(workouts.startedAt)).limit(1);
  if (!last) return result;
  const rows = await db
    .select({
      exerciseId: exerciseEntries.exerciseId, kind: trainingSets.kind, bands: trainingSets.bands, assistKg: trainingSets.assistKg, cluster: trainingSets.cluster, side: trainingSets.side, pairId: trainingSets.pairId, reps: trainingSets.reps,
      durationSec: trainingSets.durationSec, distanceM: trainingSets.distanceM, addedLoadKg: trainingSets.addedLoadKg,
      rpe: trainingSets.rpe, note: trainingSets.note, restSec: trainingSets.restSec, tempo: trainingSets.tempo,
    })
    .from(trainingSets)
    .innerJoin(exerciseEntries, eq(trainingSets.entryId, exerciseEntries.id))
    .where(and(eq(exerciseEntries.workoutId, last.id), isNotNull(trainingSets.completedAt)))
    .orderBy(asc(exerciseEntries.order), asc(trainingSets.index));
  for (const row of rows) {
    const sets = result.get(row.exerciseId) ?? [];
    sets.push({ kind: row.kind as SetKind, side: row.side, pairId: row.pairId, reps: row.reps, durationSec: row.durationSec, distanceM: row.distanceM, addedLoadKg: row.addedLoadKg, rpe: row.rpe, note: row.note, restSec: row.restSec, bands: parseSetBands(row.bands), assistKg: row.assistKg, cluster: parseClusterSet(row.cluster), tempo: cleanTempo(row.tempo) });
    result.set(row.exerciseId, sets);
  }
  return result;
}

export async function getPreviousPerformance(exerciseIds: string[], excludeWorkoutId: string, apparatusOf?: ReadonlyMap<string, string | null>): Promise<Map<string, PreviousPerformance>> {
  await initializeDatabase();
  const result = new Map<string, PreviousPerformance>();
  if (exerciseIds.length === 0) return result;
  const done = and(isNotNull(workouts.endedAt), isNotNull(trainingSets.completedAt), eq(trainingSets.kind, 'working'));
  // First the latest finished workout of each exercise (SQLite takes the bare workout id from the
  // row holding the max), then only the sets of those workouts.
  const latestOf = async (ids: string[], apparatusId?: string | null, session?: { name: string; before: Date }) => ids.length === 0 ? [] : db
    .select({ exerciseId: exerciseEntries.exerciseId, workoutId: workouts.id, startedAt: max(workouts.startedAt) })
    .from(trainingSets)
    .innerJoin(exerciseEntries, eq(trainingSets.entryId, exerciseEntries.id))
    .innerJoin(exercises, eq(exerciseEntries.exerciseId, exercises.id))
    .innerJoin(workouts, eq(exerciseEntries.workoutId, workouts.id))
    .where(and(
      inArray(exerciseEntries.exerciseId, ids), done, ne(workouts.id, excludeWorkoutId),
      session ? and(eq(workouts.name, session.name), lt(workouts.startedAt, session.before)) : undefined,
      apparatusId === undefined ? undefined
        : apparatusId === null ? sql`coalesce(${exerciseEntries.apparatusId}, ${exercises.defaultApparatusId}) IS NULL`
          : sql`coalesce(${exerciseEntries.apparatusId}, ${exercises.defaultApparatusId}) = ${apparatusId}`,
    ))
    .groupBy(exerciseEntries.exerciseId);
  const strict = apparatusOf ? (await db.select({ id: exercises.id }).from(exercises)
    .where(and(inArray(exercises.id, exerciseIds), eq(exercises.apparatusAffectsDifficulty, true)))).map((row) => row.id) : [];
  const find = async (ids: string[], session?: { name: string; before: Date }) => [
    ...await latestOf(ids.filter((exerciseId) => !strict.includes(exerciseId)), undefined, session),
    ...(await Promise.all(ids.filter((exerciseId) => strict.includes(exerciseId)).map((exerciseId) => latestOf([exerciseId], apparatusOf?.get(exerciseId) ?? null, session)))).flat(),
  ];
  // What each exercise is compared with: the workout chosen by hand, else (by default) its latest time
  // in the same session (a workout of the same name, such as a program day), else its latest time anywhere.
  const [current] = await db.select({ name: workouts.name, startedAt: workouts.startedAt }).from(workouts).where(eq(workouts.id, excludeWorkoutId)).limit(1);
  const entries = current ? await db.select({ exerciseId: exerciseEntries.exerciseId, compareWorkoutId: exerciseEntries.compareWorkoutId }).from(exerciseEntries)
    .where(and(eq(exerciseEntries.workoutId, excludeWorkoutId), isNotNull(exerciseEntries.compareWorkoutId))) : [];
  // '@session' / '@any' pick the mode for one exercise; any other value is a workout chosen by hand (older builds).
  const modeOf = new Map(entries.filter((entry) => entry.compareWorkoutId!.startsWith('@')).map((entry) => [entry.exerciseId, entry.compareWorkoutId!.slice(1)] as const));
  const pinnedTo = new Map(entries.filter((entry) => !entry.compareWorkoutId!.startsWith('@')).map((entry) => [entry.exerciseId, entry.compareWorkoutId!] as const));
  const pinned = pinnedTo.size === 0 ? [] : (await db.selectDistinct({ exerciseId: exerciseEntries.exerciseId, workoutId: workouts.id, startedAt: workouts.startedAt })
    .from(trainingSets)
    .innerJoin(exerciseEntries, eq(trainingSets.entryId, exerciseEntries.id))
    .innerJoin(workouts, eq(exerciseEntries.workoutId, workouts.id))
    .where(and(inArray(exerciseEntries.exerciseId, [...pinnedTo.keys()]), inArray(workouts.id, [...new Set(pinnedTo.values())]), done, ne(workouts.id, excludeWorkoutId))))
    .filter((row) => pinnedTo.get(row.exerciseId) === row.workoutId);
  const unpinned = exerciseIds.filter((exerciseId) => !pinned.some((row) => row.exerciseId === exerciseId));
  const fallback = readCompareMode();
  const bySession = unpinned.filter((exerciseId) => (modeOf.get(exerciseId) ?? fallback) === 'session');
  const sameSession = current ? await find(bySession, { name: current.name, before: current.startedAt }) : [];
  const anywhere = unpinned.filter((exerciseId) => !sameSession.some((row) => row.exerciseId === exerciseId));
  const latest = [...pinned, ...sameSession, ...await find(anywhere)];
  if (latest.length === 0) return result;
  const latestWorkout = new Map(latest.map((row) => [row.exerciseId, row.workoutId]));
  const rows = await db
    .select({
      exerciseId: exerciseEntries.exerciseId,
      workoutId: workouts.id,
      startedAt: workouts.startedAt,
      kind: trainingSets.kind,
      side: trainingSets.side,
      pairId: trainingSets.pairId,
      reps: trainingSets.reps,
      durationSec: trainingSets.durationSec,
      distanceM: trainingSets.distanceM,
      addedLoadKg: trainingSets.addedLoadKg,
      rpe: trainingSets.rpe,
      note: trainingSets.note,
      restSec: trainingSets.restSec,
      formRating: trainingSets.formRating,
      romRating: trainingSets.romRating,
      bands: trainingSets.bands,
      assistKg: trainingSets.assistKg,
      cluster: trainingSets.cluster,
      tempo: trainingSets.tempo,
    })
    .from(trainingSets)
    .innerJoin(exerciseEntries, eq(trainingSets.entryId, exerciseEntries.id))
    .innerJoin(workouts, eq(exerciseEntries.workoutId, workouts.id))
    .where(and(inArray(exerciseEntries.exerciseId, [...latestWorkout.keys()]), inArray(workouts.id, [...new Set(latestWorkout.values())]), isNotNull(workouts.endedAt), isNotNull(trainingSets.completedAt)))
    .orderBy(desc(workouts.startedAt), asc(trainingSets.index));
  for (const row of rows) {
    if (latestWorkout.get(row.exerciseId) !== row.workoutId) continue;
    const entry: PreviousPerformance = result.get(row.exerciseId) ?? { workoutStartedAt: row.startedAt, sets: [], warmups: [] };
    (row.kind === 'warmup' ? entry.warmups : entry.sets).push({ side: row.side, pairId: row.pairId, reps: row.reps, durationSec: row.durationSec, distanceM: row.distanceM, addedLoadKg: row.addedLoadKg, rpe: row.rpe, note: row.note, restSec: row.restSec, formRating: row.formRating, romRating: row.romRating, bands: parseSetBands(row.bands), assistKg: row.assistKg, cluster: parseClusterSet(row.cluster), tempo: cleanTempo(row.tempo) });
    result.set(row.exerciseId, entry);
  }
  return result;
}

/** Marks a completed set as not done again, e.g. after tapping complete by mistake. */
export async function uncompleteSet(setId: string): Promise<void> {
  await initializeDatabase();
  await requireActiveSet(setId);
  await db.update(trainingSets).set({ completedAt: null }).where(eq(trainingSets.id, setId));
}

export interface LoggedSetInput {
  pairId?: string | null;
  reps?: number | null;
  durationSec?: number | null;
  side?: 'left' | 'right' | 'both';
  completedAt: Date;
}

/**
 * Records an already-finished session (e.g. a guided mobility routine) in one transaction, with
 * its real start and end times, so it counts toward history, streaks and progress like any workout.
 */
export async function logCompletedWorkout(input: {
  name: string;
  startedAt: Date;
  endedAt: Date;
  entries: { exerciseId: string; sets: LoggedSetInput[] }[];
}): Promise<string> {
  await initializeDatabase();
  if (!Number.isFinite(input.startedAt.getTime()) || !Number.isFinite(input.endedAt.getTime()) || input.endedAt < input.startedAt) throw new Error('Invalid workout times');
  const workoutId = id();
  const entries = input.entries.filter((entry) => entry.sets.length > 0);
  for (const entry of entries) {
    const [exercise] = await db.select().from(exercises).where(eq(exercises.id, entry.exerciseId));
    if (!exercise) throw new Error('Exercise not found');
    entry.sets = entry.sets.flatMap((set) => {
      if (!Number.isFinite(set.completedAt.getTime()) || (set.reps != null && (!Number.isInteger(set.reps) || set.reps < 0)) || (set.durationSec != null && (!Number.isInteger(set.durationSec) || set.durationSec < 0))) throw new Error('Invalid logged set');
      if (set.side && set.side !== 'both' && !set.pairId) throw new Error('Unilateral sets require an explicit pair');
      if (exercise.unilateral && !set.pairId && (!set.side || set.side === 'both')) {
        const pairId = id();
        return [{ ...set, pairId, side: 'left' as const }, { ...set, pairId, side: 'right' as const }];
      }
      return [set];
    });
    validatePairs(entry.sets, true);
  }
  await db.transaction(async (tx) => {
    await tx.insert(workouts).values({ id: workoutId, name: input.name, startedAt: input.startedAt, endedAt: input.endedAt });
    for (const [order, entry] of entries.entries()) {
      const entryId = id();
      const pairIds = new Map(entry.sets.filter((s) => s.pairId).map((s) => [s.pairId!, id()]));
      await tx.insert(exerciseEntries).values({ id: entryId, workoutId, exerciseId: entry.exerciseId, order: order + 1 });
      const indexes = new Map(groupSets(entry.sets).flatMap((group, position) => group.map((set) => [set, position + 1] as const)));
      for (const set of entry.sets) {
        await tx.insert(trainingSets).values({
          id: id(),
          entryId,
          index: indexes.get(set)!,
          reps: set.reps ?? null,
          durationSec: set.durationSec ?? null,
          side: set.side ?? 'both',
          pairId: set.pairId ? pairIds.get(set.pairId)! : null,
          completedAt: set.completedAt,
        });
      }
    }
  });
  bumpFinishedVersion();
  return workoutId;
}

/**
 * Swaps the exercise of an entry, keeping its sets, notes and superset. Sets keep their values when the
 * new exercise is measured the same way (reps, hold or distance); otherwise they restart at that
 * measure's default. The load is kept only when the new exercise carries one.
 */
export async function replaceEntryExercise(entryId: string, exerciseId: string): Promise<void> {
  await initializeDatabase();
  const [current] = await db.select({ metric: exercises.metric }).from(exerciseEntries)
    .innerJoin(exercises, eq(exerciseEntries.exerciseId, exercises.id)).where(eq(exerciseEntries.id, entryId)).limit(1);
  const [next] = await db.select({ metric: exercises.metric }).from(exercises).where(eq(exercises.id, exerciseId)).limit(1);
  if (!current || !next) throw new Error('Exercise not found');
  // The note and apparatus belonged to the exercise being replaced (its prescription in the program), not to the new one.
  await db.update(exerciseEntries).set({ exerciseId, notes: null, apparatusId: null }).where(eq(exerciseEntries.id, entryId));
  if (measureOf(current.metric) !== measureOf(next.metric)) {
    const measure = measureOf(next.metric);
    await db.update(trainingSets).set({
      reps: measure === 'reps' ? 8 : null,
      durationSec: measure === 'time' ? 10 : null,
      distanceM: measure === 'distance' ? 10 : null,
      tempo: null,
    }).where(eq(trainingSets.entryId, entryId));
  }
  if (!isLoadMetric(next.metric)) await db.update(trainingSets).set({ addedLoadKg: 0 }).where(eq(trainingSets.entryId, entryId));
  await bumpIfFinished({ entryId });
}

/** What `switchEntryExercise` changed, so `undoSwitch` can put it back. */
export interface SwitchSnapshot {
  entry: typeof exerciseEntries.$inferSelect;
  sets: (typeof trainingSets.$inferSelect)[];
  /** The entry made for the exercise left behind, holding the sets already done; null when none were done. */
  keptEntryId: string | null;
  /** The maxes and tests as they were. */
  maxes: MaxNotes;
  /** The exercise the entry had begun as, when it was not this one already. */
  switchedFrom: string | null;
}

/**
 * Switches an exercise of a workout in progress to another one. Sets already done stay with the exercise
 * they were done on (a new entry right before, so its history and records do not change); the sets still
 * to do go on with the new exercise, adapted as in `replaceEntryExercise`, or start from its last time
 * when none were left. With nothing done yet this is a plain replacement.
 */
export async function switchEntryExercise(entryId: string, exerciseId: string): Promise<SwitchSnapshot> {
  await initializeDatabase();
  const [entry] = await db.select().from(exerciseEntries).where(eq(exerciseEntries.id, entryId)).limit(1);
  if (!entry) throw new Error('Exercise not found');
  const sets = await db.select().from(trainingSets).where(eq(trainingSets.entryId, entryId)).orderBy(asc(trainingSets.index));
  const done = sets.filter((set) => set.completedAt !== null);
  const maxes = await readMaxNotes();
  const switchedFrom = (await switchesOf(entry.workoutId)).get(entryId) ?? null;
  let keptEntryId: string | null = null;
  if (done.length > 0 && exerciseId !== entry.exerciseId) {
    keptEntryId = id();
    await db.transaction(async (tx) => {
      await tx.update(exerciseEntries).set({ order: sql`${exerciseEntries.order} + 1` })
        .where(and(eq(exerciseEntries.workoutId, entry.workoutId), gte(exerciseEntries.order, entry.order)));
      await tx.insert(exerciseEntries).values({
        id: keptEntryId!, workoutId: entry.workoutId, exerciseId: entry.exerciseId, order: entry.order, block: entry.block,
        notes: entry.notes, apparatusId: entry.apparatusId, unilateralRestMode: entry.unilateralRestMode,
      });
      await tx.update(trainingSets).set({ entryId: keptEntryId! }).where(inArray(trainingSets.id, done.map((set) => set.id)));
      await renumberSets(tx, keptEntryId!);
      await renumberSets(tx, entryId);
    });
  }
  await replaceEntryExercise(entryId, exerciseId);
  // The all-out set was still to do: the new exercise does it, and starts empty as any max test.
  if (exerciseId !== entry.exerciseId && !done.some((set) => set.kind === 'working') && await passMaxTest(entry.workoutId, entryId, entry.exerciseId, exerciseId, keptEntryId)) {
    await db.update(trainingSets).set({ reps: null, durationSec: null }).where(and(eq(trainingSets.entryId, entryId), eq(trainingSets.kind, 'working')));
  }
  const [left] = await db.select({ n: count() }).from(trainingSets).where(eq(trainingSets.entryId, entryId));
  if ((left?.n ?? 0) === 0 && !(await prefillFromLastTime(entryId, entry.workoutId, exerciseId))) await addSet(entryId);
  const began = switchedFrom ?? entry.exerciseId;
  await noteSwitches(entry.workoutId, { [entryId]: began === exerciseId ? null : began, ...(keptEntryId ? { [keptEntryId]: switchedFrom } : {}) });
  return { entry, sets, keptEntryId, maxes, switchedFrom };
}

/**
 * Changes which exercise was done in a finished workout: its sets, note and clips stay as logged, and so does the max it
 * set, for the new exercise. Only for one that can hold what was logged (`canHoldSets`): anything else would make it up.
 */
export async function replaceCompletedExercise(entryId: string, exerciseId: string): Promise<SwitchSnapshot> {
  await initializeDatabase();
  const [entry] = await db.select().from(exerciseEntries).where(eq(exerciseEntries.id, entryId)).limit(1);
  const known = new Map((await db.select({ id: exercises.id, metric: exercises.metric }).from(exercises).where(inArray(exercises.id, [entry?.exerciseId ?? '', exerciseId]))).map((row) => [row.id, row.metric]));
  const [was, next] = [known.get(entry?.exerciseId ?? ''), known.get(exerciseId)];
  if (!entry || !was || !next) throw new Error('Exercise not found');
  const sets = await db.select().from(trainingSets).where(eq(trainingSets.entryId, entryId)).orderBy(asc(trainingSets.index));
  if (!canHoldSets(next, was, sets)) throw new Error('The two exercises are measured differently');
  const maxes = await readMaxNotes();
  const switchedFrom = (await switchesOf(entry.workoutId)).get(entryId) ?? null;
  if (exerciseId !== entry.exerciseId) {
    await db.transaction(async (tx) => {
      await tx.update(exerciseEntries).set({ exerciseId, apparatusId: null }).where(eq(exerciseEntries.id, entryId));
      await moveRecordings(tx, sets.map((set) => set.id), exerciseId);
    });
    await passRecordedMax(entry.workoutId, entry.exerciseId, exerciseId);
    const began = switchedFrom ?? entry.exerciseId;
    await noteSwitches(entry.workoutId, { [entryId]: began === exerciseId ? null : began });
    await bumpIfFinished({ entryId });
  }
  return { entry, sets, keptEntryId: null, maxes, switchedFrom };
}

/** Whether an exercise can take over sets logged on another: same measure, and a place for their load if they have one. */
export function canHoldSets(metric: string, loggedMetric: string, sets: readonly { addedLoadKg: number }[]): boolean {
  return measureOf(metric) === measureOf(loggedMetric) && (isLoadMetric(metric) || !isLoadMetric(loggedMetric) || sets.every((set) => set.addedLoadKg === 0));
}

/** Clips and measurements of some sets follow them to their exercise. */
async function moveRecordings(tx: SetTx, setIds: string[], exerciseId: string): Promise<void> {
  if (setIds.length === 0) return;
  for (const table of [formCheckVideos, poseCaptures, vbtSessions]) await tx.update(table).set({ exerciseId }).where(inArray(table.setId, setIds));
}

type SetTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Numbers an entry's sets 1, 2, … again, keeping a pair together. */
async function renumberSets(tx: SetTx, entryId: string): Promise<void> {
  const rows = await tx.select().from(trainingSets).where(eq(trainingSets.entryId, entryId)).orderBy(asc(trainingSets.index));
  // Moved out of the way first, so a number is never held by two sets at once.
  for (const [position, group] of groupSets(rows).entries()) {
    for (const row of group) await tx.update(trainingSets).set({ index: 1000 + position + 1 }).where(eq(trainingSets.id, row.id));
  }
  for (const [position, group] of groupSets(rows).entries()) {
    for (const row of group) await tx.update(trainingSets).set({ index: position + 1 }).where(eq(trainingSets.id, row.id));
  }
}

/** Puts a switch back: the sets return to their entry as they were, and the entry made for the old exercise goes. */
export async function undoSwitch(snapshot: SwitchSnapshot): Promise<void> {
  await initializeDatabase();
  const { entry, sets, keptEntryId } = snapshot;
  await db.transaction(async (tx) => {
    const keep = new Set(sets.map((set) => set.id));
    const now = await tx.select({ id: trainingSets.id }).from(trainingSets).where(inArray(trainingSets.entryId, keptEntryId ? [entry.id, keptEntryId] : [entry.id]));
    const extra = now.map((row) => row.id).filter((setId) => !keep.has(setId));
    if (extra.length) await tx.delete(trainingSets).where(inArray(trainingSets.id, extra));
    await tx.update(exerciseEntries).set({ exerciseId: entry.exerciseId, notes: entry.notes, apparatusId: entry.apparatusId }).where(eq(exerciseEntries.id, entry.id));
    await moveRecordings(tx, [...keep], entry.exerciseId);
    const present = new Set(now.map((row) => row.id));
    for (const set of sets) {
      if (present.has(set.id)) await tx.update(trainingSets).set({ ...set }).where(eq(trainingSets.id, set.id));
      else await tx.insert(trainingSets).values(set);
    }
    if (keptEntryId) {
      await tx.delete(exerciseEntries).where(eq(exerciseEntries.id, keptEntryId));
      await tx.update(exerciseEntries).set({ order: sql`${exerciseEntries.order} - 1` })
        .where(and(eq(exerciseEntries.workoutId, entry.workoutId), gt(exerciseEntries.order, entry.order)));
    }
  });
  await restoreMaxNotes(snapshot.maxes);
  await noteSwitches(entry.workoutId, { [entry.id]: snapshot.switchedFrom });
  await bumpIfFinished({ entryId: entry.id });
}

/** Puts an exercise in a superset with the one after it, joining whichever superset either is in. */
export async function linkWithNext(entryId: string): Promise<void> {
  await initializeDatabase();
  const [current] = await db.select().from(exerciseEntries).where(eq(exerciseEntries.id, entryId)).limit(1);
  if (!current) return;
  const [next] = await db.select().from(exerciseEntries)
    .where(and(eq(exerciseEntries.workoutId, current.workoutId), gt(exerciseEntries.order, current.order)))
    .orderBy(asc(exerciseEntries.order)).limit(1);
  if (!next) return;
  const [workout] = await db.select({ layout: workouts.groupLayout }).from(workouts).where(eq(workouts.id, current.workoutId));
  const layout = parseWorkoutGroupLayout(workout?.layout ?? null);
  if (layout ? current.workoutGroupId !== next.workoutGroupId : blockOf(current.block) !== blockOf(next.block)) return;
  const groupId = current.groupId ?? next.groupId ?? id();
  const groupType = current.groupType ?? next.groupType ?? formatSupersetType({ mode: 'round', betweenSec: 0 });
  const oldGroups = [current.groupId, next.groupId].filter((value): value is string => value !== null);
  await db.update(exerciseEntries).set({ groupId, groupType }).where(or(
    inArray(exerciseEntries.id, [current.id, next.id]),
    oldGroups.length ? and(eq(exerciseEntries.workoutId, current.workoutId), inArray(exerciseEntries.groupId, oldGroups)) : undefined,
  ));
}

/** Takes an exercise out of its superset; a superset left with one exercise is dissolved. */
export async function unlinkEntry(entryId: string): Promise<void> {
  await initializeDatabase();
  const [current] = await db.select().from(exerciseEntries).where(eq(exerciseEntries.id, entryId)).limit(1);
  if (!current?.groupId) return;
  await db.update(exerciseEntries).set({ groupId: null, groupType: null }).where(eq(exerciseEntries.id, entryId));
  const rest = await db.select({ id: exerciseEntries.id }).from(exerciseEntries)
    .where(and(eq(exerciseEntries.workoutId, current.workoutId), eq(exerciseEntries.groupId, current.groupId)));
  if (rest.length === 1) await db.update(exerciseEntries).set({ groupId: null, groupType: null }).where(eq(exerciseEntries.id, rest[0].id));
}

export async function setSupersetRest(groupId: string, rest: SupersetRest): Promise<void> {
  await initializeDatabase();
  await db.update(exerciseEntries).set({ groupType: formatSupersetType(rest) }).where(eq(exerciseEntries.groupId, groupId));
}

/**
 * Moves an exercise of a workout (in progress or finished) to another position. Positions are
 * rewritten as 1..n. A superset member that ends up away from its group leaves it, and a group left
 * with a single exercise dissolves, so a superset is always made of neighbours.
 */
export async function moveExerciseEntry(workoutId: string, entryId: string, toIndex: number): Promise<void> {
  await initializeDatabase();
  const entries = await db.select().from(exerciseEntries).where(eq(exerciseEntries.workoutId, workoutId)).orderBy(asc(exerciseEntries.order));
  const from = entries.findIndex((entry) => entry.id === entryId);
  if (from < 0) return;
  const target = Math.min(entries.length - 1, Math.max(0, toIndex));
  if (target === from) return;
  const reordered = [...entries];
  const [moved] = reordered.splice(from, 1);
  reordered.splice(target, 0, moved);
  // Dropped between two blocks, the exercise joins the block above it (the one below when it became first).
  const movedBlock = blockAfterMove(reordered, target);
  await db.transaction(async (tx) => {
    for (const [position, entry] of reordered.entries()) {
      if (entry.order !== position + 1) await tx.update(exerciseEntries).set({ order: position + 1 }).where(eq(exerciseEntries.id, entry.id));
    }
    if (blockOf(moved.block) !== movedBlock) await tx.update(exerciseEntries).set({ block: movedBlock === 'main' ? null : movedBlock }).where(eq(exerciseEntries.id, moved.id));
    if (!moved.groupId) return;
    const members = reordered.filter((entry) => entry.groupId === moved.groupId);
    const positions = members.map((entry) => reordered.indexOf(entry));
    const contiguous = positions[positions.length - 1] - positions[0] === members.length - 1;
    if (contiguous) return;
    await tx.update(exerciseEntries).set({ groupId: null, groupType: null }).where(eq(exerciseEntries.id, moved.id));
    const rest = members.filter((entry) => entry.id !== moved.id);
    if (rest.length === 1) await tx.update(exerciseEntries).set({ groupId: null, groupType: null }).where(eq(exerciseEntries.id, rest[0].id));
  });
  await bumpIfFinished({ workoutId });
}

export type WorkoutGroupChange =
  | { type: 'group'; id?: string; name: string; entryIds: string[] }
  | { type: 'superset'; id?: string; parentId: string | null; name: string; entryIds: string[] }
  | { type: 'deleteGroup' | 'deleteSuperset'; id: string }
  | { type: 'moveGroup'; id: string; offset: -1 | 1 }
  | { type: 'moveExercise'; id: string; offset: -1 | 1 }
  | { type: 'dropExercise'; id: string; targetId: string };

/** Update visual grouping and real exercise order together. Sets and notes keep their original ids. */
export async function changeWorkoutGroups(workoutId: string, change: WorkoutGroupChange): Promise<void> {
  await initializeDatabase();
  await db.transaction(async (tx) => {
    const [workout] = await tx.select({ layout: workouts.groupLayout }).from(workouts)
      .where(and(eq(workouts.id, workoutId), isNull(workouts.endedAt)));
    if (!workout) throw new Error('Active workout not found');
    const before = await tx.select().from(exerciseEntries).where(eq(exerciseEntries.workoutId, workoutId))
      .orderBy(asc(exerciseEntries.order));
    const saved = parseWorkoutGroupLayout(workout.layout);
    const layout = saved ?? { groups: legacyWorkoutGroups(before), supersets: [] };
    const entries = before.map((entry) => ({ ...entry, workoutGroupId: saved ? saved.groups.find((group) => group.id === entry.workoutGroupId)?.id ?? null : blockOf(entry.block) }));
    const detach = (entry: (typeof entries)[number]) => { entry.groupId = null; entry.groupType = null; };

    if (change.type === 'group' || change.type === 'superset') {
      const name = change.name.trim().slice(0, 80);
      if (!name) throw new Error('Group name is required');
      const groupId = change.id ?? id();
      const selected = new Set(change.entryIds);
      if (change.type === 'group') {
        const existing = layout.groups.find((group) => group.id === groupId);
        if (change.id && !existing) throw new Error('Group not found');
        if (existing) existing.name = name;
        else layout.groups.push({ id: groupId, name });
        for (const entry of entries) {
          if (selected.has(entry.id)) entry.workoutGroupId = groupId;
          else if (entry.workoutGroupId === groupId) entry.workoutGroupId = null;
        }
      } else {
        if (change.parentId !== null && !layout.groups.some((group) => group.id === change.parentId)) throw new Error('Group not found');
        const members = entries.filter((entry) => selected.has(entry.id));
        if (members.length < 2) throw new Error('A superset needs at least two exercises');
        const rest = entries.find((entry) => entry.groupId === groupId)?.groupType ?? formatSupersetType({ mode: 'round', betweenSec: 0 });
        layout.supersets = [...layout.supersets.filter((group) => group.id !== groupId), { id: groupId, name }];
        for (const entry of entries) {
          if (members.includes(entry)) {
            entry.workoutGroupId = change.parentId;
            entry.groupId = groupId;
            entry.groupType = rest;
          } else if (entry.groupId === groupId) detach(entry);
        }
      }
    } else if (change.type === 'deleteGroup') {
      layout.groups = layout.groups.filter((group) => group.id !== change.id);
      for (const entry of entries) {
        if (entry.workoutGroupId !== change.id) continue;
        entry.workoutGroupId = null;
        detach(entry);
      }
    } else if (change.type === 'deleteSuperset') {
      for (const entry of entries) if (entry.groupId === change.id) detach(entry);
    } else if (change.type === 'moveGroup') {
      const from = layout.groups.findIndex((group) => group.id === change.id);
      const to = from + change.offset;
      if (from >= 0 && to >= 0 && to < layout.groups.length) {
        [layout.groups[from], layout.groups[to]] = [layout.groups[to], layout.groups[from]];
      }
    } else if (change.type === 'moveExercise' || change.type === 'dropExercise') {
      const from = entries.findIndex((entry) => entry.id === change.id);
      const to = change.type === 'dropExercise' ? entries.findIndex((entry) => entry.id === change.targetId) : from + change.offset;
      if (entries[from] && entries[to] && entries.slice(Math.min(from, to), Math.max(from, to) + 1).every((entry) =>
        entry.workoutGroupId === entries[from].workoutGroupId && entry.groupId === entries[from].groupId)) {
        const [moved] = entries.splice(from, 1);
        entries.splice(to, 0, moved);
      }
    }

    // Keep any superset that moves together. If split, keep the members that stay in its original
    // group, when at least two remain there.
    const supersetIds = new Set(entries.flatMap((entry) => entry.groupId ? [entry.groupId] : []));
    for (const groupId of supersetIds) {
      const members = entries.filter((entry) => entry.groupId === groupId);
      if (members.length >= 2 && members.every((entry) => entry.workoutGroupId === members[0].workoutGroupId)) continue;
      const original = before.find((entry) => entry.groupId === groupId);
      const parent = saved ? original?.workoutGroupId : blockOf(original?.block);
      const remaining = members.filter((entry) => entry.workoutGroupId === parent);
      for (const entry of members) if (remaining.length < 2 || !remaining.includes(entry)) detach(entry);
    }
    layout.supersets = layout.supersets.filter(({ id }) => entries.some((entry) => entry.groupId === id));

    const ordered = [...layout.groups.map((group) => group.id), null].flatMap((groupId) => {
      const group = entries.filter((entry) => entry.workoutGroupId === groupId);
      const seen = new Set<string>();
      return group.flatMap((entry) => {
        if (!entry.groupId) return [entry];
        if (seen.has(entry.groupId)) return [];
        seen.add(entry.groupId);
        return group.filter((member) => member.groupId === entry.groupId);
      });
    });
    await tx.update(workouts).set({ groupLayout: JSON.stringify(layout) }).where(eq(workouts.id, workoutId));
    const originalById = new Map(before.map((entry) => [entry.id, entry]));
    for (const [position, entry] of ordered.entries()) {
      const original = originalById.get(entry.id);
      if (original?.order === position + 1 && original.workoutGroupId === entry.workoutGroupId
        && original.groupId === entry.groupId && original.groupType === entry.groupType) continue;
      await tx.update(exerciseEntries).set({
        order: position + 1, workoutGroupId: entry.workoutGroupId, groupId: entry.groupId, groupType: entry.groupType,
      }).where(eq(exerciseEntries.id, entry.id));
    }
  });
}
