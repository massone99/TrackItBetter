import { and, asc, desc, eq, isNotNull } from 'drizzle-orm';
import { cachedUntilHistoryChange } from '../../db/cache';
import { db, initializeDatabase } from '../../db/client';
import { bodyMeasurements, exerciseEntries, exercises, trainingSets, workouts } from '../../db/schema';
import {
  computeAcwr,
  computeEffectiveSets,
  computeIsometricPrilepinTargets,
  computeProgressionCoach,
  computeReadinessCorrelations,
  computeRelativeStrength,
  computeRpeNormalizedIndex,
  computeSkillDropoff,
  computeStructuralBalance,
  computeTendonGuardrails,
  computeUnilateralAsymmetry,
  detectPlateaus,
  type AcwrGroupResult,
  type EffectiveSetsGroup,
  type ExerciseSessionSummary,
  type PerfSetInput,
  type PlateauDiagnosis,
  type PrilepinTarget,
  type ProgressionCoachHint,
  type ReadinessCorrelation,
  type RelativeStrengthEntry,
  type RpeNormalizedSummary,
  type SkillDropoffSummary,
  type StructuralBalanceMatrix,
  type TendonGuardrailSummary,
  type UnilateralAsymmetrySummary,
  type WorkoutReadinessInput,
} from '../../domain/performanceAnalytics';
import { exerciseMovementTags } from '../exercises/movementCatalog';

export interface PerformanceLabSnapshot {
  prilepinTargets: PrilepinTarget[];
  tendonGuardrails: TendonGuardrailSummary;
  structuralBalance: StructuralBalanceMatrix;
  progressionCoach: ProgressionCoachHint[];
  effectiveSets: EffectiveSetsGroup[];
  rpeNormalized: RpeNormalizedSummary[];
  acwr: AcwrGroupResult[];
  relativeStrength: RelativeStrengthEntry[];
  plateaus: PlateauDiagnosis[];
  skillDropoff: SkillDropoffSummary[];
  unilateralAsymmetry: UnilateralAsymmetrySummary[];
  readinessCorrelations: ReadinessCorrelation[];
  bodyweightKg: number | null;
  totalCompletedSets: number;
}

export const getPerformanceLabSnapshot = cachedUntilHistoryChange(async (): Promise<PerformanceLabSnapshot> => {
  await initializeDatabase();
    const [rows, bwRows, workoutRows] = await Promise.all([
      db
        .select({
          workoutId: workouts.id,
          startedAt: workouts.startedAt,
          exerciseId: exercises.id,
          exerciseName: exercises.name,
          metric: exercises.metric,
          category: exercises.category,
          movementGroup: exercises.movementGroup,
          movementTag: exercises.movementTag,
          movementTags: exercises.movementTags,
          setIndex: trainingSets.index,
          kind: trainingSets.kind,
          reps: trainingSets.reps,
          durationSec: trainingSets.durationSec,
          addedLoadKg: trainingSets.addedLoadKg,
          assistKg: trainingSets.assistKg,
          rpe: trainingSets.rpe,
          rir: trainingSets.rir,
          formRating: trainingSets.formRating,
          romRating: trainingSets.romRating,
          restSec: trainingSets.restSec,
          side: trainingSets.side,
          pairId: trainingSets.pairId,
        })
        .from(trainingSets)
        .innerJoin(exerciseEntries, eq(trainingSets.entryId, exerciseEntries.id))
        .innerJoin(workouts, eq(exerciseEntries.workoutId, workouts.id))
        .innerJoin(exercises, eq(exerciseEntries.exerciseId, exercises.id))
        .where(and(isNotNull(workouts.endedAt), isNotNull(trainingSets.completedAt)))
        .orderBy(asc(workouts.startedAt), asc(trainingSets.index)),
      db
        .select({ value: bodyMeasurements.value, unit: bodyMeasurements.unit })
        .from(bodyMeasurements)
        .where(eq(bodyMeasurements.kind, 'bodyweight'))
        .orderBy(desc(bodyMeasurements.measuredAt))
        .limit(1),
      db
        .select({
          workoutId: workouts.id,
          startedAt: workouts.startedAt,
          sleep: workouts.sleep,
          energy: workouts.energy,
          soreness: workouts.soreness,
          sessionRpe: workouts.sessionRpe,
        })
        .from(workouts)
        .where(isNotNull(workouts.endedAt))
        .orderBy(asc(workouts.startedAt)),
    ]);

    const readinessWorkouts: WorkoutReadinessInput[] = workoutRows.map((w) => ({
      workoutId: w.workoutId,
      startedAtMs: w.startedAt.getTime(),
      sleep: w.sleep,
      energy: w.energy,
      soreness: w.soreness,
      sessionRpe: w.sessionRpe,
    }));

    const bwRow = bwRows[0];
    const bodyweightKg = bwRow
      ? bwRow.unit === 'lb' ? Number((bwRow.value * 0.453592).toFixed(1)) : bwRow.value
      : null;

    const perfSets: PerfSetInput[] = rows.map((row) => ({
      workoutId: row.workoutId,
      startedAtMs: row.startedAt.getTime(),
      exerciseId: row.exerciseId,
      exerciseName: row.exerciseName,
      metric: row.metric,
      category: row.category,
      movementGroup: row.movementGroup,
      movementTags: exerciseMovementTags(row),
      setIndex: row.setIndex,
      kind: row.kind === 'warmup' ? 'warmup' : 'working',
      reps: row.reps,
      durationSec: row.durationSec,
      addedLoadKg: row.addedLoadKg,
      assistKg: row.assistKg,
      rpe: row.rpe,
      rir: row.rir,
      formRating: row.formRating,
      romRating: row.romRating,
      restSec: row.restSec,
      side: row.side,
      pairId: row.pairId,
    }));

    const sessionMap = new Map<string, ExerciseSessionSummary>();
    for (const s of perfSets) {
      const key = `${s.workoutId}:${s.exerciseId}`;
      const existing = sessionMap.get(key);
      if (existing) {
        (existing.sets as PerfSetInput[]).push(s);
      } else {
        sessionMap.set(key, {
          workoutId: s.workoutId,
          startedAtMs: s.startedAtMs,
          exerciseId: s.exerciseId,
          exerciseName: s.exerciseName,
          metric: s.metric,
          movementGroup: s.movementGroup,
          sets: [s],
        });
      }
    }
    const sessions = [...sessionMap.values()];
    const nowMs = Date.now();
    const effectiveBw = bodyweightKg ?? 70;

    return {
      prilepinTargets: computeIsometricPrilepinTargets(perfSets),
      tendonGuardrails: computeTendonGuardrails(perfSets, nowMs),
      structuralBalance: computeStructuralBalance(perfSets, nowMs),
      progressionCoach: computeProgressionCoach(sessions),
      effectiveSets: computeEffectiveSets(perfSets, nowMs),
      rpeNormalized: computeRpeNormalizedIndex(sessions, effectiveBw),
      acwr: computeAcwr(perfSets, nowMs),
      relativeStrength: computeRelativeStrength(sessions, bodyweightKg),
      plateaus: detectPlateaus(sessions, effectiveBw),
      skillDropoff: computeSkillDropoff(sessions),
      unilateralAsymmetry: computeUnilateralAsymmetry(perfSets),
      readinessCorrelations: computeReadinessCorrelations(readinessWorkouts, perfSets, effectiveBw),
      bodyweightKg,
      totalCompletedSets: perfSets.length,
    };
});
