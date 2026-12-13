import {
  buildClusterSet,
  clusterMiniSetValues,
  clusterTargetDurationSec,
  clusterTargetReps,
  type ClusterSetData,
} from './clusterSet';

export type ClusterStrategyId =
  | 'cluster_reps'
  | 'cluster_density'
  | 'cluster_mini_sets'
  | 'cluster_load';

export const CLUSTER_RULE_DEFAULTS = {
  repStep: 1,
  secStep: 2,
  loadStepKg: 2.5,
  intraRestStepSec: 5,
  minIntraRestSec: 5,
  maxMiniSets: 5,
} as const;

export interface ClusterProgressionSetInput {
  reps?: number;
  durationSec?: number;
  addedLoadKg?: number;
  formRating?: number | null;
  rpe?: number | null;
  assisted?: boolean;
  cluster?: ClusterSetData | null;
}

export interface ClusterStrategyParams {
  repStep?: number;
  secStep?: number;
  loadStepKg?: number;
  intraRestStepSec?: number;
  minIntraRestSec?: number;
  maxMiniSets?: number;
}

export type ClusterSuggestion =
  | {
      kind: 'cluster_consolidate';
      nextCluster: ClusterSetData;
      unit: 'reps' | 'seconds';
      reason: 'incomplete_mini_sets' | 'uneven_sets';
    }
  | {
      kind: 'cluster_reps';
      nextCluster: ClusterSetData;
      unit: 'reps' | 'seconds';
      allMiniSets: boolean;
    }
  | {
      kind: 'cluster_density';
      nextCluster: ClusterSetData;
      stepSec: number;
      unit: 'reps' | 'seconds';
    }
  | {
      kind: 'cluster_merge';
      straightTarget: number;
      fromCluster: ClusterSetData;
      unit: 'reps' | 'seconds';
    }
  | {
      kind: 'cluster_mini_sets';
      nextCluster: ClusterSetData;
      unit: 'reps' | 'seconds';
    }
  | {
      kind: 'cluster_mini_sets_cap';
      maxMiniSets: number;
      currentCluster: ClusterSetData;
      unit: 'reps' | 'seconds';
    }
  | {
      kind: 'cluster_load';
      nextCluster: ClusterSetData;
      nextLoadKg: number;
      stepKg: number;
      unit: 'reps' | 'seconds';
    };

export interface ActionableClusterPlan {
  /** New cluster structure to apply to open working sets, or null when merging into straight sets. */
  cluster: ClusterSetData | null;
  /** Straight-set target when merging out of clusters (`cluster === null`). */
  straightTarget: number | null;
  /** Suggested added load in kg when the strategy bumps weight. */
  addedLoadKg: number | null;
  mode: 'reps' | 'time';
}

const EASY_RPE_MAX = 7.5;
const LOADED_AUTO_RPE_MAX = 8.0;
const DENSITY_AUTO_FLOOR_SEC = 10;
const MERGE_READY_REST_SEC = 5;

function meanOf(values: readonly (number | null | undefined)[]): number | null {
  const ok = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  return ok.length ? ok.reduce((sum, v) => sum + v, 0) / ok.length : null;
}

function makeFreshCluster(miniSets: number[], intraRestSec: number, mode: 'reps' | 'time'): ClusterSetData {
  return buildClusterSet({ miniSets, intraRestSec: Math.max(3, Math.round(intraRestSec)) }, mode);
}

/**
 * Inspects a session's cluster sets to find:
 * - the representative (best/reference) logged cluster pattern,
 * - whether any mini-set fell short of its planned target,
 * - whether later sets fell short of earlier sets in total cluster output.
 */
function summarizeSessionClusters(
  sets: readonly ClusterProgressionSetInput[],
  mode: 'reps' | 'time',
): {
  clusters: ClusterSetData[];
  bestLogged: number[];
  bestTarget: number[];
  intraRestSec: number;
  missedTarget: boolean;
  unevenAcrossSets: boolean;
} | null {
  const clusters = sets
    .map((s) => s.cluster)
    .filter((c): c is ClusterSetData => Boolean(c && c.miniSets.length > 0));
  if (clusters.length === 0) return null;

  let missedTarget = false;
  let bestTotal = -1;
  let minTotal = Infinity;
  let bestLogged: number[] = [];
  let bestTarget: number[] = [];
  let refIntraRest = clusters[0].intraRestSec;

  for (const c of clusters) {
    const logged = clusterMiniSetValues(c, mode, 'logged');
    const targets = clusterMiniSetValues(c, mode, 'target');
    const totalLogged = logged.reduce((sum, v) => sum + v, 0);
    const totalTarget = targets.reduce((sum, v) => sum + v, 0);

    // Check if any mini-set had a target and logged strictly less than its target.
    for (let i = 0; i < c.miniSets.length; i += 1) {
      const m = c.miniSets[i];
      const planned = mode === 'time' ? m.targetDurationSec : m.targetReps;
      const done = mode === 'time' ? m.durationSec : m.reps;
      if (planned != null && done != null && done < planned) {
        missedTarget = true;
      }
    }

    if (totalLogged > bestTotal || (totalLogged === bestTotal && totalTarget > bestTarget.reduce((s, v) => s + v, 0))) {
      bestTotal = totalLogged;
      bestLogged = logged;
      bestTarget = targets;
      refIntraRest = c.intraRestSec;
    }
    if (totalLogged < minTotal) {
      minTotal = totalLogged;
    }
  }

  const unevenAcrossSets = clusters.length >= 2 && bestTotal > minTotal;
  return {
    clusters,
    bestLogged: bestLogged.map((v) => Math.max(1, v)),
    bestTarget: bestTarget.map((v) => Math.max(1, v)),
    intraRestSec: refIntraRest,
    missedTarget,
    unevenAcrossSets,
  };
}

/** Bootstraps a sensible starter cluster from straight sets when an explicit cluster strategy is selected. */
function bootstrapClusterFromStraightSets(
  sets: readonly ClusterProgressionSetInput[],
  mode: 'reps' | 'time',
): ClusterSetData | null {
  const vals = sets
    .map((s) => (mode === 'time' ? s.durationSec : s.reps))
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0)
    .map((v) => Math.round(v));
  if (vals.length === 0) return null;
  const maxVal = Math.max(...vals);
  if (mode === 'time') {
    const per = Math.max(4, Math.round(maxVal / 3));
    return makeFreshCluster([per, per, per], 15, 'time');
  }
  if (maxVal <= 3) return makeFreshCluster([1, 1, 1], 15, 'reps');
  if (maxVal <= 6) return makeFreshCluster([2, 2, 2], 15, 'reps');
  const per = Math.max(2, Math.round(maxVal / 3));
  return makeFreshCluster([per, per, per], 15, 'reps');
}

function nextClusterRepsPattern(
  pattern: readonly number[],
  step: number,
  bumpAll: boolean,
): { next: number[]; allMiniSets: boolean } {
  const maxVal = Math.max(...pattern);
  const unevenIdx = pattern.findIndex((v) => v < maxVal);
  if (unevenIdx >= 0) {
    if (bumpAll) {
      return { next: pattern.map(() => maxVal), allMiniSets: true };
    }
    const next = [...pattern];
    next[unevenIdx] = Math.min(maxVal, next[unevenIdx] + step);
    return { next, allMiniSets: false };
  }
  if (bumpAll || pattern.length === 1) {
    return { next: pattern.map((v) => v + step), allMiniSets: true };
  }
  const next = [...pattern];
  next[0] += step;
  return { next, allMiniSets: false };
}

/**
 * Evaluates an explicit cluster progression strategy (`cluster_reps`, `cluster_density`,
 * `cluster_mini_sets`, `cluster_load`) against the previous session's completed sets.
 */
export function evaluateClusterStrategy(
  strategy: ClusterStrategyId,
  params: ClusterStrategyParams,
  input: {
    metric: string;
    sets: readonly ClusterProgressionSetInput[];
  },
): ClusterSuggestion | null {
  const isTimed = input.metric === 'time' || input.metric === 'time_load';
  const isReps = input.metric === 'reps' || input.metric === 'reps_load';
  if (!isTimed && !isReps) return null;

  const mode: 'reps' | 'time' = isTimed ? 'time' : 'reps';
  const unit: 'reps' | 'seconds' = isTimed ? 'seconds' : 'reps';
  const avgRpe = meanOf(input.sets.map((s) => s.rpe));
  const summary = summarizeSessionClusters(input.sets, mode);

  // If the previous session used straight sets, bootstrap a cluster structure so the strategy is immediately actionable.
  if (!summary) {
    const starter = bootstrapClusterFromStraightSets(input.sets, mode);
    if (!starter) return null;
    if (strategy === 'cluster_load') {
      const stepKg = params.loadStepKg ?? CLUSTER_RULE_DEFAULTS.loadStepKg;
      const lastLoad = Math.max(0, ...input.sets.map((s) => s.addedLoadKg ?? 0));
      const nextLoadKg = Math.round((lastLoad + stepKg) * 100) / 100;
      return { kind: 'cluster_load', nextCluster: starter, nextLoadKg, stepKg, unit };
    }
    return { kind: 'cluster_reps', nextCluster: starter, unit, allMiniSets: true };
  }

  // Consolidate missed targets or uneven sets before advancing (except cluster_load when targets were met).
  if (summary.missedTarget) {
    const targetCluster = makeFreshCluster(summary.bestTarget, summary.intraRestSec, mode);
    return { kind: 'cluster_consolidate', nextCluster: targetCluster, unit, reason: 'incomplete_mini_sets' };
  }
  if (summary.unevenAcrossSets) {
    const targetCluster = makeFreshCluster(summary.bestLogged, summary.intraRestSec, mode);
    return { kind: 'cluster_consolidate', nextCluster: targetCluster, unit, reason: 'uneven_sets' };
  }

  const basePattern = summary.bestLogged;
  const currentRest = summary.intraRestSec;

  switch (strategy) {
    case 'cluster_reps': {
      const step = isTimed
        ? (params.secStep ?? CLUSTER_RULE_DEFAULTS.secStep)
        : (params.repStep ?? CLUSTER_RULE_DEFAULTS.repStep);
      const bumpAll = avgRpe !== null && avgRpe <= EASY_RPE_MAX;
      const { next, allMiniSets } = nextClusterRepsPattern(basePattern, step, bumpAll);
      return {
        kind: 'cluster_reps',
        nextCluster: makeFreshCluster(next, currentRest, mode),
        unit,
        allMiniSets,
      };
    }

    case 'cluster_density': {
      const stepSec = params.intraRestStepSec ?? CLUSTER_RULE_DEFAULTS.intraRestStepSec;
      const minRest = params.minIntraRestSec ?? CLUSTER_RULE_DEFAULTS.minIntraRestSec;
      if (currentRest <= minRest) {
        const currentCluster = makeFreshCluster(basePattern, currentRest, mode);
        const total = isTimed
          ? clusterTargetDurationSec(currentCluster)
          : clusterTargetReps(currentCluster);
        return { kind: 'cluster_merge', straightTarget: total, fromCluster: currentCluster, unit };
      }
      const nextRest = Math.max(minRest, currentRest - stepSec);
      return {
        kind: 'cluster_density',
        nextCluster: makeFreshCluster(basePattern, nextRest, mode),
        stepSec: currentRest - nextRest,
        unit,
      };
    }

    case 'cluster_mini_sets': {
      const maxMiniSets = params.maxMiniSets ?? CLUSTER_RULE_DEFAULTS.maxMiniSets;
      if (basePattern.length >= maxMiniSets) {
        return {
          kind: 'cluster_mini_sets_cap',
          maxMiniSets,
          currentCluster: makeFreshCluster(basePattern, currentRest, mode),
          unit,
        };
      }
      const appendVal = basePattern[basePattern.length - 1] ?? basePattern[0] ?? (isTimed ? 10 : 2);
      return {
        kind: 'cluster_mini_sets',
        nextCluster: makeFreshCluster([...basePattern, appendVal], currentRest, mode),
        unit,
      };
    }

    case 'cluster_load': {
      const stepKg = params.loadStepKg ?? CLUSTER_RULE_DEFAULTS.loadStepKg;
      const lastLoad = Math.max(0, ...input.sets.map((s) => s.addedLoadKg ?? 0));
      const nextLoadKg = Math.round((lastLoad + stepKg) * 100) / 100;
      return {
        kind: 'cluster_load',
        nextCluster: makeFreshCluster(basePattern, currentRest, mode),
        nextLoadKg,
        stepKg,
        unit,
      };
    }
  }
}

/**
 * Automatic cluster progression suggestion when `rule.method === 'auto'` and the previous
 * session used cluster sets. Quality gates (form/RPE) and chain/assistance checks run upstream.
 *
 * Decision priority:
 * 1. Consolidate if any mini-set missed its planned target or sets were uneven.
 * 2. Level uneven mini-sets inside the cluster (e.g. `3+2+2 → 3+3+2`, or `3+3+3` when RPE ≤ 7.5).
 * 3. Loaded exercise with controlled effort (RPE ≤ 8.0): bump load (+2.5 kg) preserving cluster quality.
 * 4. Intra-rest > 10 s: trim intra-rest by 5 s (cluster density) toward tighter clusters.
 * 5. Intra-rest ≤ 5 s and controlled effort (RPE ≤ 8.0): ready to merge into straight sets.
 * 6. Otherwise add +1 rep (+2 s for holds) to the first mini-set (or all mini-sets when RPE ≤ 7.5).
 */
export function suggestClusterNextStep(input: {
  metric: string;
  sets: readonly ClusterProgressionSetInput[];
}): ClusterSuggestion | null {
  const isTimed = input.metric === 'time' || input.metric === 'time_load';
  const isReps = input.metric === 'reps' || input.metric === 'reps_load';
  if (!isTimed && !isReps) return null;

  const mode: 'reps' | 'time' = isTimed ? 'time' : 'reps';
  const unit: 'reps' | 'seconds' = isTimed ? 'seconds' : 'reps';
  const summary = summarizeSessionClusters(input.sets, mode);
  if (!summary) return null;

  if (summary.missedTarget) {
    return {
      kind: 'cluster_consolidate',
      nextCluster: makeFreshCluster(summary.bestTarget, summary.intraRestSec, mode),
      unit,
      reason: 'incomplete_mini_sets',
    };
  }
  if (summary.unevenAcrossSets) {
    return {
      kind: 'cluster_consolidate',
      nextCluster: makeFreshCluster(summary.bestLogged, summary.intraRestSec, mode),
      unit,
      reason: 'uneven_sets',
    };
  }

  const avgRpe = meanOf(input.sets.map((s) => s.rpe));
  const pattern = summary.bestLogged;
  const intraRest = summary.intraRestSec;
  const step = isTimed ? CLUSTER_RULE_DEFAULTS.secStep : CLUSTER_RULE_DEFAULTS.repStep;

  // 2. Uneven mini-sets inside the cluster (e.g. 3+2+2): level up the lagging mini-set first.
  const maxMini = Math.max(...pattern);
  const minMini = Math.min(...pattern);
  if (pattern.length >= 2 && maxMini > minMini) {
    const bumpAll = avgRpe !== null && avgRpe <= EASY_RPE_MAX;
    const { next, allMiniSets } = nextClusterRepsPattern(pattern, step, bumpAll);
    return {
      kind: 'cluster_reps',
      nextCluster: makeFreshCluster(next, intraRest, mode),
      unit,
      allMiniSets,
    };
  }

  // 3. Loaded exercise with controlled RPE: preserve cluster quality and add weight.
  const maxLoad = Math.max(0, ...input.sets.map((s) => s.addedLoadKg ?? 0));
  const isLoaded = input.metric === 'reps_load' || input.metric === 'time_load' || maxLoad > 0;
  if (isLoaded && maxLoad > 0 && avgRpe !== null && avgRpe <= LOADED_AUTO_RPE_MAX) {
    const stepKg = CLUSTER_RULE_DEFAULTS.loadStepKg;
    return {
      kind: 'cluster_load',
      nextCluster: makeFreshCluster(pattern, intraRest, mode),
      nextLoadKg: Math.round((maxLoad + stepKg) * 100) / 100,
      stepKg,
      unit,
    };
  }

  // 4. Long intra-rest (> 10 s): tighten intra-set rest by 5 s (cluster density).
  if (intraRest > DENSITY_AUTO_FLOOR_SEC) {
    const stepSec = CLUSTER_RULE_DEFAULTS.intraRestStepSec;
    const nextRest = Math.max(DENSITY_AUTO_FLOOR_SEC, intraRest - stepSec);
    return {
      kind: 'cluster_density',
      nextCluster: makeFreshCluster(pattern, nextRest, mode),
      stepSec: intraRest - nextRest,
      unit,
    };
  }

  // 5. Very tight intra-rest (<= 5 s) with controlled effort: ready to merge into straight sets.
  if (intraRest <= MERGE_READY_REST_SEC && (avgRpe === null || avgRpe <= LOADED_AUTO_RPE_MAX)) {
    const currentCluster = makeFreshCluster(pattern, intraRest, mode);
    const total = isTimed ? clusterTargetDurationSec(currentCluster) : clusterTargetReps(currentCluster);
    return { kind: 'cluster_merge', straightTarget: total, fromCluster: currentCluster, unit };
  }

  // 6. Standard cluster rep/hold addition (all mini-sets if easy RPE, else first mini-set).
  const bumpAll = avgRpe !== null && avgRpe <= EASY_RPE_MAX;
  const { next, allMiniSets } = nextClusterRepsPattern(pattern, step, bumpAll);
  return {
    kind: 'cluster_reps',
    nextCluster: makeFreshCluster(next, intraRest, mode),
    unit,
    allMiniSets,
  };
}

/** Extracts an actionable cluster / load / straight-merge plan from a cluster suggestion for 1-tap apply. */
export function extractActionableClusterPlan(
  suggestion: { kind: string } | null | undefined,
): ActionableClusterPlan | null {
  if (!suggestion) return null;
  const s = suggestion as ClusterSuggestion;
  switch (s.kind) {
    case 'cluster_consolidate':
    case 'cluster_reps':
    case 'cluster_density':
    case 'cluster_mini_sets':
      return {
        cluster: s.nextCluster,
        straightTarget: null,
        addedLoadKg: null,
        mode: s.unit === 'seconds' ? 'time' : 'reps',
      };
    case 'cluster_load':
      return {
        cluster: s.nextCluster,
        straightTarget: null,
        addedLoadKg: s.nextLoadKg,
        mode: s.unit === 'seconds' ? 'time' : 'reps',
      };
    case 'cluster_merge':
      return {
        cluster: null,
        straightTarget: s.straightTarget,
        addedLoadKg: null,
        mode: s.unit === 'seconds' ? 'time' : 'reps',
      };
    default:
      return null;
  }
}
