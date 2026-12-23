import { MAX_SHORT, sizeAfterTest, type MaxSize } from '../../../domain/maxSizing';
import type { ImportFileInput } from '../../data/importJson';

type ExerciseInput = NonNullable<ImportFileInput['programs']>[number]['sessions'][number]['exercises'][number];

/** Most sets after a max test. */
export const MAX_AFTER = 6;
export const AFTER_LIMITS = { sets: { min: 0, max: MAX_AFTER }, short: { min: 1, max: MAX_SHORT }, percent: { min: 30, max: 95 }, rest: { min: 15, max: 600 } } as const;

/** The sets done after an all-out set, sized from what it gave. */
export interface AfterTest {
  /** None: the all-out set stands alone. */
  sets: number;
  /** Reps short of the max, or a share of it. */
  kind: 'short' | 'percent';
  /** Every set has its own number; otherwise the first one counts for all. */
  each: boolean;
  /** Set by set, always `MAX_AFTER` long and both kept, so fewer sets, the same for all or the other kind lose nothing. */
  short: number[];
  percent: number[];
  /** Seconds between these sets; null rests as long as after the max. */
  rest: number | null;
}

const all = (value: number) => Array.from({ length: MAX_AFTER }, () => value);
export const newAfterTest = (sets: number, short: number, change: Partial<AfterTest> = {}): AfterTest => ({ sets, kind: 'short', each: false, short: all(short), percent: all(70), rest: null, ...change });

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const within = (value: unknown, { min, max }: { min: number; max: number }, fallback: number) => (isNumber(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback);

/** Reads stored settings; what is missing or damaged comes from `base`. */
export function parseAfterTest(value: unknown, base: AfterTest): AfterTest {
  if (!value || typeof value !== 'object') return base;
  const item = value as Partial<Record<keyof AfterTest, unknown>>;
  const list = (key: 'short' | 'percent') => base[key].map((fallback, index) => within(Array.isArray(item[key]) ? item[key][index] : undefined, AFTER_LIMITS[key], fallback));
  return {
    sets: within(item.sets, AFTER_LIMITS.sets, base.sets),
    kind: item.kind === 'percent' || item.kind === 'short' ? item.kind : base.kind,
    each: typeof item.each === 'boolean' ? item.each : base.each,
    short: list('short'),
    percent: list('percent'),
    rest: isNumber(item.rest) ? within(item.rest, AFTER_LIMITS.rest, AFTER_LIMITS.rest.min) : item.rest === null ? null : base.rest,
  };
}

/** The numbers in use, one per set. */
export const afterValues = (after: AfterTest): number[] => Array.from({ length: after.sets }, (_, index) => after[after.kind][after.each ? index : 0]);

/** A new number for one set, or for all of them (null); numbers given set by set are kept for later. */
export function withSize(after: AfterTest, index: number | null, value: number): AfterTest {
  const list = after[after.kind];
  const alike = !after.each && list.every((item) => item === list[0]);
  return { ...after, [after.kind]: list.map((item, position) => (alike || position === (index ?? 0) ? value : item)) };
}

/** Reps (or seconds) of each set after a max of `max`. */
export const afterReps = (after: AfterTest, max: number, metric: string | undefined): number[] => afterValues(after)
  .map((value) => sizeAfterTest((after.kind === 'short' ? { kind: 'short', by: value } : { kind: 'percent', percent: value }) satisfies MaxSize, max, metric));

/** An all-out set and what follows it, as an exercise of a program. `always`: tested again even when the max is recent. */
export function testedSets(after: AfterTest, testRest: number, always: boolean): Pick<ExerciseInput, 'sets' | 'fromMax' | 'perSet' | 'restSeconds'> {
  const values = afterValues(after);
  if (values.length === 0) return { sets: 1, fromMax: 'max', restSeconds: testRest };
  const rest = after.rest ?? testRest;
  return {
    fromMax: after.kind === 'short' ? { short: values[0] } : { percent: values[0] },
    perSet: [{ test: true, ...(always ? { always: true } : {}), ...(rest !== testRest ? { restSec: testRest } : {}) }, ...values.map((value) => ({ value }))],
    restSeconds: rest,
  };
}
