/** Canonical stored value for any RPE below 6 (displayed as "<6"). */
export const RPE_SUB_SIX = 5;

/** The six tiled RPE cells: <6 (stored as 5), 6, 7, 8, 9, 10. */
export const RPE_TILES = [5, 6, 7, 8, 9, 10] as const;

/** Rate of perceived exertion: <6 (stored as 5) plus half steps from 6 to 10. */
export const RPE_VALUES = [5, 6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10] as const;

export function isValidRpe(value: unknown): value is number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  if (value < 1 || value > 10) return false;
  return Math.abs(value * 2 - Math.round(value * 2)) < 1e-9;
}

/**
 * Tap-to-half state transition for the 6-tile RPE bar (`<6`, `6`, `7`, `8`, `9`, `10`):
 * - Tapping `<6` or `10` toggles it on/off.
 * - Tapping `6`–`9` sets the integer, tapping again steps to `+0.5`, third tap clears.
 */
export function cycleRpeTile(current: number | null, tile: number): number | null {
  if (tile <= RPE_SUB_SIX) {
    return current !== null && current < 6 ? null : RPE_SUB_SIX;
  }
  if (tile >= 10) {
    return current === 10 ? null : 10;
  }
  if (current === tile) return tile + 0.5;
  if (current === tile + 0.5) return null;
  return tile;
}

/** Reps (or seconds of hold) left in reserve for an RPE: 10 → 0, 8 → 2. */
export function rpeToRir(rpe: number): number {
  if (!isValidRpe(rpe)) throw new RangeError('RPE must be between 1 and 10 in half steps');
  return 10 - rpe;
}

/**
 * Reps the set could have reached before failure: the reps done plus the reps in reserve.
 * Null without a valid RPE or reps, so unrated sets never produce an estimate.
 */
export function estimateMaxReps(reps: number | null | undefined, rpe: number | null | undefined): number | null {
  if (reps == null || reps <= 0 || !isValidRpe(rpe)) return null;
  return reps + rpeToRir(rpe);
}

/**
 * Longest hold the set suggests. Reserve seconds do not scale like reserve reps (two seconds
 * mean nothing on a 40 s hold), so a hold at RPE 8 is read as about 80 % of the maximum.
 */
export function estimateMaxHold(seconds: number | null | undefined, rpe: number | null | undefined): number | null {
  if (seconds == null || seconds <= 0 || !isValidRpe(rpe)) return null;
  return (seconds * 10) / rpe;
}

/** Mean RPE of the rated sets, rounded to one decimal; null when none were rated. */
export function averageRpe(values: readonly (number | null | undefined)[]): number | null {
  const rated = values.filter((value): value is number => typeof value === 'number');
  if (rated.length === 0) return null;
  return Math.round((rated.reduce((sum, value) => sum + value, 0) / rated.length) * 10) / 10;
}

export function formatRpe(rpe: number): string {
  if (rpe < 6) return '<6';
  return Number.isInteger(rpe) ? String(rpe) : rpe.toFixed(1);
}
