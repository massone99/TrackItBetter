import type { DailyReps } from './userProgram';

/**
 * Daily rep target (K Boges, "Daily Rep Targets"): a muscle group reaches a fixed number of reps in a workout, in as many
 * sets as today's exercise and distance from the max make it. The target only spreads the volume: that is still the
 * number of hard sets in a week, which goes up and down from day to day and averages out near the weekly sets.
 */

/** Targets go by fives. */
export const DAILY_STEP = 5;
export const DAILY_LIMITS = { min: 5, max: 300 } as const;
/** More sets than this of one exercise in a workout: its max is too low for the target. */
export const MANY_SETS = 8;
/** Most sets one exercise gets; whatever is left of the target then stays undone. */
export const MAX_DAILY_SETS = 20;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** (average max − largest distance from the max) × average sets in a workout, to the nearest five. */
export function dailyTarget(maxes: readonly number[], { sets, short }: Pick<DailyReps, 'sets' | 'short'>): number {
  const average = maxes.reduce((sum, value) => sum + value, 0) / Math.max(1, maxes.length);
  return clamp(Math.round((Math.max(1, average - short) * sets) / DAILY_STEP) * DAILY_STEP, DAILY_STEP, DAILY_LIMITS.max);
}

/** An exercise that shares the target: reps of a full set today, and the sets planned without a target. */
export interface DailyPart { reps: number; sets: number }

/**
 * The reps of every set, exercise by exercise. Full sets first; what does not fill one more is the remainder set, the
 * last of the last exercise. When more exercises share the target, each keeps the part its planned sets give it, and a
 * target too small for a full set of each still opens with a full one: a day of short sets alone would train nothing.
 */
export function splitDaily(total: number, parts: readonly DailyPart[]): number[][] {
  const work = parts.reduce((sum, part) => sum + part.reps * part.sets, 0);
  let left = total;
  return parts.map((part, index) => {
    const later = parts.slice(index + 1);
    if (later.length === 0) {
      const full = Math.min(MAX_DAILY_SETS, Math.floor(left / part.reps));
      const rest = full < MAX_DAILY_SETS ? left - full * part.reps : 0;
      return [...Array.from({ length: full }, () => part.reps), ...(rest > 0 ? [rest] : [])];
    }
    // At least one rep stays for each exercise after this one.
    const reps = Math.max(1, Math.min(part.reps, left - later.length));
    const room = Math.max(1, Math.floor((left - later.reduce((sum, item) => sum + item.reps, 0)) / reps));
    const count = clamp(Math.round((total * part.sets) / work), 1, Math.min(MAX_DAILY_SETS, room));
    left -= count * reps;
    return Array.from({ length: count }, () => reps);
  });
}

/** Sets that count as volume: those no further from the max than the rotation goes. A remainder set often is. */
export const hardOf = (values: readonly number[], max: number, short: number): number => values.filter((value) => max - value <= short).length;

/** Reads a stored or imported rule; null when it makes no sense. */
export function parseDailyReps(value: unknown): DailyReps | null {
  if (!value || typeof value !== 'object') return null;
  const rule = value as Partial<Record<keyof DailyReps, unknown>>;
  const mark = typeof rule.mark === 'string' ? rule.mark.trim().slice(0, 20) : '';
  const number = (item: unknown, min: number, max: number) => (typeof item === 'number' && Number.isFinite(item) && item >= min && item <= max ? item : null);
  const target = number(rule.target, 1, 1000);
  const sets = number(rule.sets, 0.1, 30);
  if (!mark || (target === null && sets === null)) return null;
  const together = number(rule.together, 2, 20);
  return { mark, target: target === null ? null : Math.round(target), sets: sets ?? 3, short: Math.round(number(rule.short, 0, 10) ?? 4), ...(together !== null ? { together: Math.round(together) } : {}) };
}
