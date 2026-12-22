export interface ClusterMiniSet {
  /** Planned reps for this mini-set (for rep-based exercises). */
  targetReps?: number | null;
  /** Logged reps for this mini-set (null until completed). */
  reps?: number | null;
  /** Planned duration in seconds (for timed/hold exercises). */
  targetDurationSec?: number | null;
  /** Logged duration in seconds (null until completed). */
  durationSec?: number | null;
  /** Epoch ms when this mini-set was completed; null if pending. */
  completedAtMs?: number | null;
}

export interface ClusterSetData {
  /** Intra-set rest between mini-sets, in seconds (e.g. 10). */
  intraRestSec: number;
  /** Ordered mini-sets that make up this single cluster set. */
  miniSets: ClusterMiniSet[];
}

export interface ClusterPrescriptionInput {
  /** Explicit per-mini-set rep/second targets (e.g. [2, 2, 2]). */
  miniSets?: readonly number[];
  /** Number of equal mini-sets (e.g. 3). Used with `reps` or `seconds`. */
  count?: number;
  /** Target reps per mini-set when using `count`. */
  reps?: number;
  /** Target seconds per mini-set when using `count`. */
  seconds?: number;
  /** Intra-set rest in seconds between mini-sets (default 10). */
  intraRestSec?: number;
  /** A ladder that climbs 1, 2, 3… as high as the person's max suggests, worked out when the workout starts. */
  ladder?: 'max';
}

export const CLUSTER_PRESETS: { label: string; miniSets: number[]; intraRestSec: number }[] = [
  { label: '2+2+2 · 10s', miniSets: [2, 2, 2], intraRestSec: 10 },
  { label: '2+2 · 10s', miniSets: [2, 2], intraRestSec: 10 },
  { label: '1+1+1+1 · 15s', miniSets: [1, 1, 1, 1], intraRestSec: 15 },
  { label: '3+3 · 15s', miniSets: [3, 3], intraRestSec: 15 },
];

/** Builds a clean ClusterSetData from a shorthand or explicit prescription. */
export function buildClusterSet(
  input: ClusterPrescriptionInput,
  mode: 'reps' | 'time' = 'reps',
): ClusterSetData {
  const intraRestSec = Math.max(3, Math.min(180, Math.round(input.intraRestSec ?? 10)));
  let targets: number[] = [];

  if (Array.isArray(input.miniSets) && input.miniSets.length > 0) {
    targets = input.miniSets
      .map((n) => Math.max(1, Math.round(n)))
      .filter((n) => Number.isFinite(n) && n > 0);
  } else {
    const count = Math.max(2, Math.min(20, Math.round(input.count ?? 3)));
    const per = Math.max(1, Math.round(mode === 'time' ? (input.seconds ?? 10) : (input.reps ?? 2)));
    targets = Array.from({ length: count }, () => per);
  }

  return {
    intraRestSec,
    miniSets: targets.map((t) =>
      mode === 'time'
        ? { targetReps: null, reps: null, targetDurationSec: t, durationSec: null, completedAtMs: null }
        : { targetReps: t, reps: null, targetDurationSec: null, durationSec: null, completedAtMs: null },
    ),
  };
}

/** Parses serialized JSON from `training_set.cluster`, returning null for invalid or empty values. */
export function parseClusterSet(raw: string | null | undefined): ClusterSetData | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ClusterSetData>;
    if (!parsed || !Array.isArray(parsed.miniSets) || parsed.miniSets.length === 0) return null;
    const intraRestSec =
      typeof parsed.intraRestSec === 'number' && Number.isFinite(parsed.intraRestSec)
        ? Math.max(0, Math.round(parsed.intraRestSec))
        : 10;
    const miniSets: ClusterMiniSet[] = parsed.miniSets.map((m) => ({
      targetReps: typeof m.targetReps === 'number' ? m.targetReps : null,
      reps: typeof m.reps === 'number' ? m.reps : null,
      targetDurationSec: typeof m.targetDurationSec === 'number' ? m.targetDurationSec : null,
      durationSec: typeof m.durationSec === 'number' ? m.durationSec : null,
      completedAtMs: typeof m.completedAtMs === 'number' ? m.completedAtMs : null,
    }));
    return { intraRestSec, miniSets };
  } catch {
    return null;
  }
}

export function serializeClusterSet(cluster: ClusterSetData | null | undefined): string | null {
  if (!cluster || cluster.miniSets.length === 0) return null;
  return JSON.stringify(cluster);
}

/** Sum of logged reps across completed mini-sets (or all mini-sets with reps). */
export function clusterTotalReps(cluster: ClusterSetData): number {
  return cluster.miniSets.reduce((sum, m) => sum + (m.reps ?? 0), 0);
}

/** Sum of logged duration seconds across mini-sets. */
export function clusterTotalDurationSec(cluster: ClusterSetData): number {
  return cluster.miniSets.reduce((sum, m) => sum + (m.durationSec ?? 0), 0);
}

/** Planned total reps across all mini-sets. */
export function clusterTargetReps(cluster: ClusterSetData): number {
  return cluster.miniSets.reduce((sum, m) => sum + (m.targetReps ?? m.reps ?? 0), 0);
}

/** Planned total duration across all mini-sets. */
export function clusterTargetDurationSec(cluster: ClusterSetData): number {
  return cluster.miniSets.reduce((sum, m) => sum + (m.targetDurationSec ?? m.durationSec ?? 0), 0);
}

export function clusterCompletedCount(cluster: ClusterSetData): number {
  return cluster.miniSets.filter((m) => m.completedAtMs !== null && m.completedAtMs !== undefined).length;
}

export function isClusterComplete(cluster: ClusterSetData): boolean {
  return cluster.miniSets.length > 0 && clusterCompletedCount(cluster) === cluster.miniSets.length;
}

/** Index of the next pending mini-set, or -1 if all are completed. */
export function nextPendingMiniSetIndex(cluster: ClusterSetData): number {
  return cluster.miniSets.findIndex((m) => m.completedAtMs === null || m.completedAtMs === undefined);
}

/** Logs (or updates) one mini-set and returns a new immutable ClusterSetData. */
export function logClusterMiniSet(
  cluster: ClusterSetData,
  index: number,
  value: number,
  mode: 'reps' | 'time' = 'reps',
  nowMs: number = Date.now(),
): ClusterSetData {
  const safeVal = Math.max(0, Math.round(value));
  return {
    ...cluster,
    miniSets: cluster.miniSets.map((m, i) =>
      i === index
        ? {
            ...m,
            reps: mode === 'reps' ? safeVal : m.reps,
            durationSec: mode === 'time' ? safeVal : m.durationSec,
            completedAtMs: nowMs,
          }
        : m,
    ),
  };
}

/** Unmarks a mini-set (reopens it as pending). */
export function unlogClusterMiniSet(cluster: ClusterSetData, index: number): ClusterSetData {
  return {
    ...cluster,
    miniSets: cluster.miniSets.map((m, i) =>
      i === index ? { ...m, reps: null, durationSec: null, completedAtMs: null } : m,
    ),
  };
}

/**
 * Formats a cluster set into concise human-readable notation:
 * - Rep-based: `2+2+2 · 10s` (or `2+2+1 · 10s` when logged asymmetrically)
 * - Timed: `10s+10s · 15s`
 */
export function formatClusterNotation(
  cluster: ClusterSetData,
  mode: 'reps' | 'time' = 'reps',
): string {
  const anyLogged = cluster.miniSets.some((m) => m.completedAtMs !== null && m.completedAtMs !== undefined);
  const parts = cluster.miniSets.map((m) => {
    if (mode === 'time') {
      const v = anyLogged ? (m.durationSec ?? m.targetDurationSec ?? 0) : (m.targetDurationSec ?? m.durationSec ?? 0);
      return `${v}s`;
    }
    const v = anyLogged ? (m.reps ?? m.targetReps ?? 0) : (m.targetReps ?? m.reps ?? 0);
    return String(v);
  });
  return `${parts.join('+')} · ${cluster.intraRestSec}s`;
}

/** Formats total + cluster breakdown for history and "Vs last time", e.g. `6 (2+2+2 · 10s)`. */
export function formatClusterWithTotal(
  cluster: ClusterSetData,
  mode: 'reps' | 'time' = 'reps',
): string {
  const total = mode === 'time' ? clusterTotalDurationSec(cluster) : clusterTotalReps(cluster);
  const target = mode === 'time' ? clusterTargetDurationSec(cluster) : clusterTargetReps(cluster);
  const displayTotal = total > 0 ? total : target;
  const unit = mode === 'time' ? 's' : '';
  return `${displayTotal}${unit} (${formatClusterNotation(cluster, mode)})`;
}

/** Extracts per-mini-set numeric values (preferring logged values when present, else planned targets). */
export function clusterMiniSetValues(
  cluster: ClusterSetData,
  mode: 'reps' | 'time' = 'reps',
  prefer: 'logged' | 'target' = 'logged',
): number[] {
  return cluster.miniSets.map((m) => {
    if (mode === 'time') {
      const val = prefer === 'target' ? (m.targetDurationSec ?? m.durationSec ?? 0) : (m.durationSec ?? m.targetDurationSec ?? 0);
      return Math.max(0, Math.round(val));
    }
    const val = prefer === 'target' ? (m.targetReps ?? m.reps ?? 0) : (m.reps ?? m.targetReps ?? 0);
    return Math.max(0, Math.round(val));
  });
}

/**
 * Clones a cluster set as a fresh, pending prescription (clears completedAtMs and logged values,
 * keeps targets and intraRestSec). Useful when repeating a workout or applying a progression.
 */
export function resetClusterForNextSet(
  cluster: ClusterSetData,
  mode: 'reps' | 'time' = 'reps',
): ClusterSetData {
  return {
    intraRestSec: Math.max(0, Math.round(cluster.intraRestSec)),
    miniSets: cluster.miniSets.map((m) => {
      if (mode === 'time') {
        const target = Math.max(1, Math.round(m.targetDurationSec ?? m.durationSec ?? 10));
        return { targetReps: null, reps: null, targetDurationSec: target, durationSec: null, completedAtMs: null };
      }
      const target = Math.max(1, Math.round(m.targetReps ?? m.reps ?? 2));
      return { targetReps: target, reps: null, targetDurationSec: null, durationSec: null, completedAtMs: null };
    }),
  };
}
