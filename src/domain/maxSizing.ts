import type { ClusterPrescriptionInput } from './clusterSet';
import { isTimedMetric, type UserProgramExercise } from './userProgram';

/**
 * How big a set is when it is sized from the person's own max instead of a fixed number.
 * - `short`: stop this many reps before the max. On a hold every step is 10 % of the longest hold.
 * - `percent`: a share of the max, rounded up to a whole rep.
 * - `max`: as many clean reps (or seconds) as possible; doing one also sets the max.
 */
export type MaxSize = { kind: 'short'; by: number } | { kind: 'percent'; percent: number } | { kind: 'max' };

/** One set of a set-by-set plan. `value` reads like the exercise's size: reps, reps short of the max, or percent. */
export interface SetPlan {
  value: number | null;
  /** Share of the training load; null or missing means all of it. */
  loadPct?: number | null;
  /** This set is all-out and finds the max; the others are sized from it as soon as it is done. */
  test?: boolean;
  /** With `test`: all-out even when the max is recent, as at the end of a block. */
  always?: boolean;
  /** Seconds after this set, when they differ from the exercise's rest (longer after an all-out set). */
  restSec?: number | null;
}

/** The most clean reps (or seconds) of one exercise, and the load it was done with. */
export interface EstablishedMax {
  value: number;
  loadKg: number | null;
  /** ISO time it was set. */
  at: string;
  /** What it was before, to show the change. */
  previous?: number | null;
  /** When that one was set and its load, to go back to it if this one was logged on the wrong exercise. */
  previousAt?: string | null;
  previousLoadKg?: number | null;
  /** The workout that set it; null when typed by hand. */
  workoutId?: string | null;
}

export const MAX_SHORT = 10;
export const HOLD_STEP = 0.1;
/** Where an open ladder tops out, as a share of the max: near the rung that starts to feel hard. */
const LADDER_TOP = 0.5;

const clampInt = (value: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(value)));

export function isMaxSize(value: unknown): value is MaxSize {
  if (!value || typeof value !== 'object') return false;
  const size = value as Partial<{ kind: string; by: number; percent: number }>;
  if (size.kind === 'max') return true;
  if (size.kind === 'short') return Number.isInteger(size.by) && size.by! >= 0 && size.by! <= MAX_SHORT;
  return size.kind === 'percent' && Number.isFinite(size.percent) && size.percent! >= 5 && size.percent! <= 100;
}

/** Reps or seconds of a set of this size; never under one. */
export function sizeFromMax(size: MaxSize, max: number, metric: string | undefined): number {
  const timed = isTimedMetric(metric);
  if (size.kind === 'max') return Math.max(1, Math.round(max));
  if (size.kind === 'percent') return Math.max(1, Math.ceil((max * size.percent) / 100 - 1e-9));
  if (timed) return Math.max(1, Math.round(max * Math.max(HOLD_STEP, 1 - size.by * HOLD_STEP)));
  return Math.max(1, Math.round(max) - size.by);
}

/** A set that follows the all-out one: always easier than it, also where rounding a share up gives the max itself. */
export function sizeAfterTest(size: MaxSize, max: number, metric: string | undefined): number {
  const value = sizeFromMax(size, max, metric);
  return size.kind === 'max' ? value : Math.max(1, Math.min(value, Math.round(max) - 1));
}

/** The size of set `index` of an exercise: its own number when the plan goes set by set, else the shared one. */
export function sizeOfSet(exercise: Pick<UserProgramExercise, 'fromMax' | 'perSet'>, index: number): MaxSize | null {
  const base = exercise.fromMax ?? null;
  if (base && exercise.perSet?.[index]?.test) return { kind: 'max' };
  const own = exercise.perSet?.[index]?.value;
  if (!base || own == null || base.kind === 'max') return base;
  return base.kind === 'short' ? { kind: 'short', by: clampInt(own, 0, MAX_SHORT) } : { kind: 'percent', percent: Math.min(100, Math.max(5, own)) };
}

/** A set-by-set plan stretched or cut to `sets`; new sets repeat the last one. */
export function fitPerSet(values: readonly SetPlan[], sets: number): SetPlan[] {
  return Array.from({ length: Math.max(1, sets) }, (_, index) => ({ ...(values[index] ?? values[values.length - 1] ?? { value: null }) }));
}

/** Rungs of a ladder that climbs one rep at a time. */
export const ladderRungs = (top: number): number[] => Array.from({ length: clampInt(top, 2, 20) }, (_, index) => index + 1);

export const isLadder = (cluster: ClusterPrescriptionInput | null | undefined): boolean => Boolean(cluster && (cluster.ladder || (cluster.miniSets && cluster.miniSets.length > 1 && cluster.miniSets.every((value, index) => value === index + 1))));

/** An open ladder with its rungs worked out from the max (1-2-3 until there is one); any other cluster as it is. */
export function resolveLadder(cluster: ClusterPrescriptionInput, max: number | null): ClusterPrescriptionInput {
  if (cluster.ladder !== 'max') return cluster;
  return { ...cluster, miniSets: ladderRungs(max === null ? 3 : Math.max(3, Math.round(max * LADDER_TOP))) };
}

/**
 * A daily rep total that fits the max: the reps of a comfortable set (`short` under the max) times the usual
 * number of sets, to the nearest five.
 */
export function suggestTotal(max: number, sets = 3, short = 4): number {
  return Math.max(5, Math.round((Math.max(1, max - short) * sets) / 5) * 5);
}
