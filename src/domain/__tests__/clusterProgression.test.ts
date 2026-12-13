import {
  evaluateClusterStrategy,
  extractActionableClusterPlan,
  suggestClusterNextStep,
} from '../clusterProgression';
import {
  buildClusterSet,
  formatClusterNotation,
  logClusterMiniSet,
  resetClusterForNextSet,
} from '../clusterSet';
import { evaluateExerciseRule, sanitizeExerciseRule } from '../progressionMethods';

function completedCluster(
  miniSets: number[],
  intraRestSec: number,
  mode: 'reps' | 'time' = 'reps',
  loggedOverride?: number[],
) {
  let c = buildClusterSet({ miniSets, intraRestSec }, mode);
  miniSets.forEach((target, i) => {
    c = logClusterMiniSet(c, i, loggedOverride ? loggedOverride[i] : target, mode, 1000 + i * 1000);
  });
  return c;
}

describe('cluster progression strategies & auto-progression', () => {
  it('auto-progression consolidates incomplete mini-sets before advancing', () => {
    const missed = completedCluster([2, 2, 2], 10, 'reps', [2, 2, 1]);
    const suggestion = evaluateExerciseRule(
      { method: 'auto' },
      { metric: 'reps', sets: [{ reps: 5, rpe: 8, formRating: 4, cluster: missed }] },
    );
    expect(suggestion?.kind).toBe('cluster_consolidate');
    if (suggestion?.kind === 'cluster_consolidate') {
      expect(suggestion.reason).toBe('incomplete_mini_sets');
      expect(formatClusterNotation(suggestion.nextCluster)).toBe('2+2+2 · 10s');
    }
  });

  it('auto-progression consolidates uneven sets across the session', () => {
    const s1 = completedCluster([3, 2, 2], 10);
    const s2 = completedCluster([2, 2, 2], 10);
    const suggestion = suggestClusterNextStep({
      metric: 'reps',
      sets: [
        { reps: 7, rpe: 8, cluster: s1 },
        { reps: 6, rpe: 8.5, cluster: s2 },
      ],
    });
    expect(suggestion?.kind).toBe('cluster_consolidate');
    if (suggestion?.kind === 'cluster_consolidate') {
      expect(suggestion.reason).toBe('uneven_sets');
      expect(formatClusterNotation(suggestion.nextCluster)).toBe('3+2+2 · 10s');
    }
  });

  it('auto-progression respects form and RPE quality gates and band assistance', () => {
    const c = completedCluster([2, 2, 2], 10);
    expect(
      evaluateExerciseRule({ method: 'auto' }, { metric: 'reps', sets: [{ reps: 6, formRating: 3, rpe: 8, cluster: c }] }),
    ).toEqual({ kind: 'consolidate_form', avgForm: 3 });

    expect(
      evaluateExerciseRule({ method: 'auto' }, { metric: 'reps', sets: [{ reps: 6, formRating: 4, rpe: 9.5, cluster: c }] }),
    ).toEqual({ kind: 'consolidate_rpe', avgRpe: 9.5 });

    expect(
      evaluateExerciseRule({ method: 'auto' }, { metric: 'reps', sets: [{ reps: 6, formRating: 4, rpe: 7.5, assisted: true, cluster: c }] }),
    ).toEqual({ kind: 'less_assistance' });
  });

  it('auto-progression selects load bump for loaded controlled clusters, density for long intra-rest, merge for <=5s, and reps otherwise', () => {
    // Loaded + controlled RPE <= 8 -> add load preserving cluster
    const loaded = completedCluster([2, 2, 2], 15);
    const loadSug = suggestClusterNextStep({
      metric: 'reps_load',
      sets: [{ reps: 6, addedLoadKg: 20, rpe: 7.5, cluster: loaded }],
    });
    expect(loadSug?.kind).toBe('cluster_load');
    if (loadSug?.kind === 'cluster_load') {
      expect(loadSug.nextLoadKg).toBe(22.5);
      expect(formatClusterNotation(loadSug.nextCluster)).toBe('2+2+2 · 15s');
    }

    // Bodyweight + 15s intra-rest -> trim intra-rest to 10s (cluster_density)
    const bwLong = completedCluster([2, 2, 2], 15);
    const densSug = suggestClusterNextStep({
      metric: 'reps',
      sets: [{ reps: 6, rpe: 8, cluster: bwLong }],
    });
    expect(densSug?.kind).toBe('cluster_density');
    if (densSug?.kind === 'cluster_density') {
      expect(formatClusterNotation(densSug.nextCluster)).toBe('2+2+2 · 10s');
    }

    // Tight 10s intra-rest + moderate RPE -> add +1 rep to first mini-set (3+2+2 · 10s)
    const bwTight = completedCluster([2, 2, 2], 10);
    const repSug = suggestClusterNextStep({
      metric: 'reps',
      sets: [{ reps: 6, rpe: 8, cluster: bwTight }],
    });
    expect(repSug?.kind).toBe('cluster_reps');
    if (repSug?.kind === 'cluster_reps') {
      expect(formatClusterNotation(repSug.nextCluster)).toBe('3+2+2 · 10s');
      expect(repSug.allMiniSets).toBe(false);
    }

    // Uneven mini-sets (3+2+2) -> level next lagging mini-set (3+3+2)
    const uneven = completedCluster([3, 2, 2], 10);
    const levelSug = suggestClusterNextStep({
      metric: 'reps',
      sets: [{ reps: 7, rpe: 8, cluster: uneven }],
    });
    expect(levelSug?.kind).toBe('cluster_reps');
    if (levelSug?.kind === 'cluster_reps') {
      expect(formatClusterNotation(levelSug.nextCluster)).toBe('3+3+2 · 10s');
    }

    // Tight 10s intra-rest + easy RPE <= 7.5 -> bump all mini-sets (3+3+3 · 10s)
    const easySug = suggestClusterNextStep({
      metric: 'reps',
      sets: [{ reps: 6, rpe: 7, cluster: bwTight }],
    });
    expect(easySug?.kind).toBe('cluster_reps');
    if (easySug?.kind === 'cluster_reps') {
      expect(formatClusterNotation(easySug.nextCluster)).toBe('3+3+3 · 10s');
      expect(easySug.allMiniSets).toBe(true);
    }

    // Very tight 5s intra-rest + controlled RPE -> ready to merge into straight 6 reps
    const readyMerge = completedCluster([2, 2, 2], 5);
    const mergeSug = suggestClusterNextStep({
      metric: 'reps',
      sets: [{ reps: 6, rpe: 7.5, cluster: readyMerge }],
    });
    expect(mergeSug?.kind).toBe('cluster_merge');
    if (mergeSug?.kind === 'cluster_merge') {
      expect(mergeSug.straightTarget).toBe(6);
    }
  });

  it('evaluates all 4 explicit cluster strategies including timed holds and straight-set bootstrap', () => {
    const c = completedCluster([2, 2, 2], 15);

    const reps = evaluateClusterStrategy('cluster_reps', { repStep: 1 }, { metric: 'reps', sets: [{ reps: 6, rpe: 8, cluster: c }] });
    expect(reps?.kind === 'cluster_reps' && formatClusterNotation(reps.nextCluster)).toBe('3+2+2 · 15s');

    const density = evaluateClusterStrategy('cluster_density', { intraRestStepSec: 5, minIntraRestSec: 5 }, { metric: 'reps', sets: [{ reps: 6, cluster: c }] });
    expect(density?.kind === 'cluster_density' && formatClusterNotation(density.nextCluster)).toBe('2+2+2 · 10s');

    const atFloor = evaluateClusterStrategy('cluster_density', { intraRestStepSec: 5, minIntraRestSec: 5 }, { metric: 'reps', sets: [{ reps: 6, cluster: completedCluster([2, 2, 2], 5) }] });
    expect(atFloor?.kind).toBe('cluster_merge');

    const addMini = evaluateClusterStrategy('cluster_mini_sets', { maxMiniSets: 5 }, { metric: 'reps', sets: [{ reps: 6, cluster: c }] });
    expect(addMini?.kind === 'cluster_mini_sets' && formatClusterNotation(addMini.nextCluster)).toBe('2+2+2+2 · 15s');

    const atCap = evaluateClusterStrategy('cluster_mini_sets', { maxMiniSets: 3 }, { metric: 'reps', sets: [{ reps: 6, cluster: c }] });
    expect(atCap?.kind).toBe('cluster_mini_sets_cap');

    const load = evaluateClusterStrategy('cluster_load', { loadStepKg: 2.5 }, { metric: 'reps_load', sets: [{ reps: 6, addedLoadKg: 15, cluster: c }] });
    expect(load?.kind === 'cluster_load' && load.nextLoadKg).toBe(17.5);

    // Timed holds cluster progression
    const timedCluster = completedCluster([6, 6, 6], 15, 'time');
    const timedNext = evaluateClusterStrategy('cluster_reps', { secStep: 2 }, { metric: 'time', sets: [{ durationSec: 18, rpe: 8, cluster: timedCluster }] });
    expect(timedNext?.kind === 'cluster_reps' && formatClusterNotation(timedNext.nextCluster, 'time')).toBe('8s+6s+6s · 15s');

    // Straight-set bootstrap when switching to a cluster strategy
    const boot = evaluateClusterStrategy('cluster_density', {}, { metric: 'reps', sets: [{ reps: 6 }] });
    expect(boot?.kind === 'cluster_reps' && formatClusterNotation(boot.nextCluster)).toBe('2+2+2 · 15s');
  });

  it('extracts actionable plans and resets completed clusters cleanly', () => {
    const c = completedCluster([2, 2, 2], 15);
    const reset = resetClusterForNextSet(c, 'reps');
    expect(reset.miniSets.every((m) => m.completedAtMs === null && m.reps === null && m.targetReps === 2)).toBe(true);

    const loadSug = evaluateClusterStrategy('cluster_load', { loadStepKg: 2.5 }, { metric: 'reps_load', sets: [{ reps: 6, addedLoadKg: 10, cluster: c }] });
    const plan = extractActionableClusterPlan(loadSug);
    expect(plan?.addedLoadKg).toBe(12.5);
    expect(plan?.cluster && formatClusterNotation(plan.cluster)).toBe('2+2+2 · 15s');

    expect(sanitizeExerciseRule({ method: 'cluster_density', intraRestStepSec: 99, minIntraRestSec: 1, maxMiniSets: 20 })).toEqual({
      method: 'cluster_density',
      intraRestStepSec: 30,
      minIntraRestSec: 3,
      maxMiniSets: 10,
    });
  });
});
