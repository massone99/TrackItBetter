import { groupSets, pairMean, type PairFields } from './setPairs';

/** RPE from which a working set counts as hard, until the user picks another. */
export const DEFAULT_HARD_RPE = 6;
export const MIN_HARD_RPE = 6;
export const MAX_HARD_RPE = 10;

export interface HardSetFields extends PairFields {
  rpe?: number | null;
}

export interface HardSetCount {
  hard: number;
  /** Sets with an RPE: without one a set can be neither hard nor easy. */
  rated: number;
  total: number;
}

/** A stored threshold, or the default when it is missing or out of range. */
export function parseHardRpe(value: string | null): number {
  const parsed = value === null ? NaN : Number(value);
  return parsed >= MIN_HARD_RPE && parsed <= MAX_HARD_RPE && Number.isInteger(parsed * 2) ? parsed : DEFAULT_HARD_RPE;
}

/** Completed working sets at or above the threshold. An L/R pair is one set with the average RPE of its sides, unknown until both have one. */
export function countHardSets(rows: readonly HardSetFields[], threshold: number = DEFAULT_HARD_RPE): HardSetCount {
  const result: HardSetCount = { hard: 0, rated: 0, total: 0 };
  const done = rows.filter((row) => (row.kind ?? 'working') === 'working');
  for (const group of groupSets(done)) {
    if (group.some((row) => 'completedAt' in row && !row.completedAt)) continue;
    result.total += 1;
    const rpe = pairMean(group, (row) => row.rpe);
    if (rpe === null) continue;
    result.rated += 1;
    if (rpe >= threshold) result.hard += 1;
  }
  return result;
}
