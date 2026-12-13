import { migrateDatabase } from '../../../db/migrations';
import { seedCatalogIfEmpty } from '../../../db/seed/import';
import { buildClusterSet, formatClusterNotation, logClusterMiniSet } from '../../../domain/clusterSet';
import { extractActionableClusterPlan } from '../../../domain/clusterProgression';
import { evaluateExerciseRule } from '../../../domain/progressionMethods';
import {
  addExerciseToWorkout,
  addSet,
  applyClusterSuggestionToEntry,
  finishWorkout,
  getActiveWorkout,
  getPreviousPerformance,
  repeatWorkout,
  startWorkout,
  updateSet,
  updateSetCluster,
  updateSetRpe,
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
  await seedCatalogIfEmpty(real.db);
});

describe('cluster progression persistence and workout application', () => {
  it('loads previous cluster sets, resets repeated clusters, and applies auto-suggested progressions to open working sets', async () => {
    const w1 = await startWorkout('Strength Clusters');
    const entry1 = await addExerciseToWorkout(w1, 'pull-up');
    const active1 = await getActiveWorkout();
    const set1 = active1!.exercises[0].sets[0];
    const set2Id = await addSet(entry1);

    let doneCluster = buildClusterSet({ miniSets: [2, 2, 2], intraRestSec: 15 }, 'reps');
    doneCluster = logClusterMiniSet(doneCluster, 0, 2, 'reps', 1000);
    doneCluster = logClusterMiniSet(doneCluster, 1, 2, 'reps', 17000);
    doneCluster = logClusterMiniSet(doneCluster, 2, 2, 'reps', 33000);

    await updateSetCluster(set1.id, doneCluster, { mode: 'reps', complete: true });
    await updateSetRpe(set1.id, 8);
    await updateSetCluster(set2Id, doneCluster, { mode: 'reps', complete: true });
    await updateSetRpe(set2Id, 8);
    await finishWorkout(w1);

    // Repeating the workout must reset mini-set completion flags while keeping targets.
    const w2 = await repeatWorkout(w1);
    const active2 = await getActiveWorkout();
    expect(active2?.id).toBe(w2);
    const repeatedSets = active2!.exercises[0].sets;
    expect(repeatedSets).toHaveLength(2);
    expect(repeatedSets[0].cluster).not.toBeNull();
    expect(repeatedSets[0].cluster!.miniSets.every((m) => m.completedAtMs === null && m.reps === null && m.targetReps === 2)).toBe(true);

    // Previous performance must include parsed cluster data.
    const prev = (await getPreviousPerformance(['pull-up'], w2)).get('pull-up');
    expect(prev?.sets).toHaveLength(2);
    expect(prev?.sets[0].cluster && formatClusterNotation(prev.sets[0].cluster)).toBe('2+2+2 · 15s');

    // Auto-progression on 2+2+2 · 15s bodyweight @ RPE 8 recommends density -> 2+2+2 · 10s.
    const suggestion = evaluateExerciseRule(
      { method: 'auto' },
      {
        metric: 'reps',
        sets: prev!.sets.map((s) => ({
          reps: s.reps ?? undefined,
          addedLoadKg: s.addedLoadKg ?? 0,
          rpe: s.rpe,
          formRating: s.formRating,
          cluster: s.cluster,
        })),
      },
    );
    expect(suggestion?.kind).toBe('cluster_density');
    const plan = extractActionableClusterPlan(suggestion);
    expect(plan).not.toBeNull();

    // Mark first set done, then apply suggestion: only the open set updates.
    await updateSet(repeatedSets[0].id, 'reps', 6);
    real.sqlite.prepare('UPDATE training_set SET completed_at = 10 WHERE id = ?').run(repeatedSets[0].id);

    const updatedCount = await applyClusterSuggestionToEntry(active2!.exercises[0].entryId, plan!);
    expect(updatedCount).toBe(1);

    const refreshed = await getActiveWorkout();
    expect(refreshed!.exercises[0].sets[0].cluster!.intraRestSec).toBe(15);
    expect(refreshed!.exercises[0].sets[1].cluster!.intraRestSec).toBe(10);
    expect(formatClusterNotation(refreshed!.exercises[0].sets[1].cluster!)).toBe('2+2+2 · 10s');

    // Also test merging back into straight sets.
    const mergeCount = await applyClusterSuggestionToEntry(active2!.exercises[0].entryId, {
      cluster: null,
      straightTarget: 6,
      addedLoadKg: null,
      mode: 'reps',
    });
    expect(mergeCount).toBe(1);
    const merged = await getActiveWorkout();
    expect(merged!.exercises[0].sets[1].cluster).toBeNull();
    expect(merged!.exercises[0].sets[1].reps).toBe(6);
  });
});
