import { countHardSets, DEFAULT_HARD_RPE, type HardSetCount } from '../../domain/hardSets';
import { aggregatePairs } from '../../domain/setPairs';
import { exerciseMovementTags } from '../exercises/movementCatalog';
import { isMobilityRow } from './mobility';
import { rowPattern, type CompletedSetRow } from './summary';
import { pinId, type HardSetPin, type HardSetPinKind } from './hardSetsPins';

export type HardSetsWindow = '7d' | '28d' | '12w';
export type HardSetModality = 'reps' | 'hold' | 'mobility';
export type HardSetModalityFilter = 'all' | HardSetModality;
export type HardSetsDimension = HardSetPinKind;

export const UNCLASSIFIED_KEY = '__other__';
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

export interface HardSetModalitySplit {
  reps: number;
  hold: number;
  mobility: number;
}

export interface HardSetsWeeklyBucket {
  start: Date;
  end: Date;
  count: HardSetCount;
  split: HardSetModalitySplit;
}

export interface HardSetsBreakdownItem {
  kind: HardSetsDimension;
  key: string;
  label: string;
  count: HardSetCount;
  split: HardSetModalitySplit;
  sessions: number;
}

export interface PinnedHardSetSummary {
  pin: HardSetPin;
  label: string;
  count: HardSetCount;
  split: HardSetModalitySplit;
  currentWeekHard: number;
  previousWeekHard: number;
  delta: number;
  weeklySeries: number[];
  sessions: number;
}

export interface HardSetsAnalysis {
  window: HardSetsWindow;
  windowWeeks: number;
  summary: HardSetCount;
  sessions: number;
  avgPerWeek: number;
  split: HardSetModalitySplit;
  currentWeekHard: number;
  previousWeekHard: number;
  weekDelta: number;
  weeklyBuckets: HardSetsWeeklyBucket[];
  pinned: PinnedHardSetSummary[];
  suggestedPins: HardSetsBreakdownItem[];
  breakdowns: Record<HardSetsDimension, HardSetsBreakdownItem[]>;
}

export function windowWeekCount(window: HardSetsWindow): number {
  if (window === '7d') return 1;
  if (window === '28d') return 4;
  return 12;
}

export function chartWeekCount(window: HardSetsWindow): number {
  return window === '12w' ? 12 : 4;
}

/** Classifies a completed working set into mobility, hold, or reps. */
export function classifyHardSetModality(
  row: Pick<CompletedSetRow, 'category' | 'extraCategories' | 'metric'>,
): HardSetModality {
  if (isMobilityRow(row)) return 'mobility';
  if (row.metric === 'time' || row.metric === 'time_load') return 'hold';
  return 'reps';
}

function modalitySplit(rows: readonly CompletedSetRow[], hardRpe: number): HardSetModalitySplit {
  const repsRows: CompletedSetRow[] = [];
  const holdRows: CompletedSetRow[] = [];
  const mobilityRows: CompletedSetRow[] = [];
  for (const row of rows) {
    const modality = classifyHardSetModality(row);
    if (modality === 'mobility') mobilityRows.push(row);
    else if (modality === 'hold') holdRows.push(row);
    else repsRows.push(row);
  }
  return {
    reps: countHardSets(repsRows, hardRpe).hard,
    hold: countHardSets(holdRows, hardRpe).hard,
    mobility: countHardSets(mobilityRows, hardRpe).hard,
  };
}

function matchesPin(row: CompletedSetRow, pin: HardSetPin): boolean {
  if (pin.kind === 'exercise') return row.exerciseId === pin.key;
  if (pin.kind === 'pattern') {
    const pattern = rowPattern(row) ?? UNCLASSIFIED_KEY;
    return pattern === pin.key;
  }
  const tags = exerciseMovementTags(row);
  if (tags.length === 0) return pin.key === UNCLASSIFIED_KEY;
  return tags.includes(pin.key);
}

function keysForDimension(row: CompletedSetRow, dimension: HardSetsDimension): { key: string; label: string }[] {
  if (dimension === 'exercise') {
    return [{ key: row.exerciseId, label: row.exerciseName }];
  }
  if (dimension === 'pattern') {
    const pattern = rowPattern(row) ?? UNCLASSIFIED_KEY;
    return [{ key: pattern, label: pattern }];
  }
  const tags = exerciseMovementTags(row);
  if (tags.length === 0) return [{ key: UNCLASSIFIED_KEY, label: UNCLASSIFIED_KEY }];
  return tags.map((tag) => ({ key: tag, label: tag }));
}

function distinctSessions(rows: readonly CompletedSetRow[]): number {
  const ids = new Set<string>();
  for (const row of rows) ids.add(row.workoutId);
  return ids.size;
}

function buildWeeklyBuckets(
  rows: readonly CompletedSetRow[],
  weeks: number,
  nowMs: number,
  hardRpe: number,
): HardSetsWeeklyBucket[] {
  const buckets: HardSetsWeeklyBucket[] = [];
  for (let i = weeks - 1; i >= 0; i -= 1) {
    const endMs = nowMs - i * WEEK_MS;
    const startMs = endMs - WEEK_MS;
    const bucketRows = rows.filter((row) => {
      const time = row.workoutStartedAt.getTime();
      return i === 0 ? time >= startMs && time <= endMs : time >= startMs && time < endMs;
    });
    buckets.push({
      start: new Date(startMs),
      end: new Date(endMs),
      count: countHardSets(bucketRows, hardRpe),
      split: modalitySplit(bucketRows, hardRpe),
    });
  }
  return buckets;
}

function buildDimensionBreakdown(
  rows: readonly CompletedSetRow[],
  dimension: HardSetsDimension,
  hardRpe: number,
): HardSetsBreakdownItem[] {
  const grouped = new Map<string, { label: string; rows: CompletedSetRow[] }>();
  for (const row of rows) {
    for (const entry of keysForDimension(row, dimension)) {
      const existing = grouped.get(entry.key);
      if (existing) existing.rows.push(row);
      else grouped.set(entry.key, { label: entry.label, rows: [row] });
    }
  }
  const items: HardSetsBreakdownItem[] = [];
  for (const [key, group] of grouped.entries()) {
    const count = countHardSets(group.rows, hardRpe);
    items.push({
      kind: dimension,
      key,
      label: group.label,
      count,
      split: modalitySplit(group.rows, hardRpe),
      sessions: distinctSessions(group.rows),
    });
  }
  return items.sort(
    (a, b) =>
      b.count.hard - a.count.hard
      || b.count.total - a.count.total
      || a.label.localeCompare(b.label),
  );
}

/**
 * Pure analytics builder for the dedicated Hard Sets Analysis screen.
 * Counts hard sets exclusively via `countHardSets(rows, hardRpe)` so L/R pairs and unrated sets
 * behave identically across the app.
 */
export function buildHardSetsAnalysis(
  rawRows: readonly CompletedSetRow[],
  options: {
    window: HardSetsWindow;
    hardRpe?: number;
    modality?: HardSetModalityFilter;
    pins?: readonly HardSetPin[];
    exerciseNames?: ReadonlyMap<string, string>;
    now?: Date;
  },
): HardSetsAnalysis {
  const {
    window,
    hardRpe = DEFAULT_HARD_RPE,
    modality = 'all',
    pins = [],
    exerciseNames,
    now = new Date(),
  } = options;

  const nowMs = now.getTime();
  const windowWeeks = windowWeekCount(window);
  const chartWeeks = chartWeekCount(window);
  const windowStartMs = nowMs - windowWeeks * WEEK_MS;
  const chartStartMs = nowMs - Math.max(chartWeeks, 2) * WEEK_MS;

  const completed = aggregatePairs(rawRows.filter((row) => Boolean(row.completedAt)));
  const chartRowsAll = completed.filter((row) => {
    const time = row.workoutStartedAt.getTime();
    return time >= chartStartMs && time <= nowMs;
  });
  const windowRowsAll = chartRowsAll.filter((row) => row.workoutStartedAt.getTime() >= windowStartMs);

  const windowRowsFiltered = modality === 'all'
    ? windowRowsAll
    : windowRowsAll.filter((row) => classifyHardSetModality(row) === modality);

  const summary = countHardSets(windowRowsAll, hardRpe);
  const split = modalitySplit(windowRowsAll, hardRpe);
  const weeklyBuckets = buildWeeklyBuckets(chartRowsAll, chartWeeks, nowMs, hardRpe);
  const latestBucket = weeklyBuckets[weeklyBuckets.length - 1];
  const prevBucket = weeklyBuckets[weeklyBuckets.length - 2];
  const currentWeekHard = latestBucket?.count.hard ?? 0;
  const previousWeekHard = prevBucket?.count.hard ?? 0;

  const namesById = new Map<string, string>();
  if (exerciseNames) {
    for (const [id, name] of exerciseNames.entries()) namesById.set(id, name);
  }
  for (const row of completed) {
    if (!namesById.has(row.exerciseId)) namesById.set(row.exerciseId, row.exerciseName);
  }

  const pinned: PinnedHardSetSummary[] = pins.map((pin) => {
    const pinWindowRows = windowRowsAll.filter((row) => matchesPin(row, pin));
    const pinChartRows = chartRowsAll.filter((row) => matchesPin(row, pin));
    const pinBuckets = buildWeeklyBuckets(pinChartRows, chartWeeks, nowMs, hardRpe);
    const pinCurrent = pinBuckets[pinBuckets.length - 1]?.count.hard ?? 0;
    const pinPrevious = pinBuckets[pinBuckets.length - 2]?.count.hard ?? 0;
    const label = pin.kind === 'exercise' ? (namesById.get(pin.key) ?? pin.key) : pin.key;
    return {
      pin,
      label,
      count: countHardSets(pinWindowRows, hardRpe),
      split: modalitySplit(pinWindowRows, hardRpe),
      currentWeekHard: pinCurrent,
      previousWeekHard: pinPrevious,
      delta: pinCurrent - pinPrevious,
      weeklySeries: pinBuckets.map((bucket) => bucket.count.hard),
      sessions: distinctSessions(pinWindowRows),
    };
  });

  const breakdowns: Record<HardSetsDimension, HardSetsBreakdownItem[]> = {
    pattern: buildDimensionBreakdown(windowRowsFiltered, 'pattern', hardRpe),
    tag: buildDimensionBreakdown(windowRowsFiltered, 'tag', hardRpe),
    exercise: buildDimensionBreakdown(windowRowsFiltered, 'exercise', hardRpe),
  };

  // Suggest up to 3 unpinned high-activity items (one per dimension when available) for 1-tap onboarding.
  const pinnedIds = new Set(pins.map(pinId));
  const suggestedPins: HardSetsBreakdownItem[] = [];
  const allDimBreakdowns: HardSetsBreakdownItem[][] = [
    buildDimensionBreakdown(chartRowsAll, 'pattern', hardRpe),
    buildDimensionBreakdown(chartRowsAll, 'tag', hardRpe),
    buildDimensionBreakdown(chartRowsAll, 'exercise', hardRpe),
  ];
  for (const list of allDimBreakdowns) {
    const top = list.find(
      (item) => item.key !== UNCLASSIFIED_KEY && item.count.hard > 0 && !pinnedIds.has(pinId({ kind: item.kind, key: item.key })),
    );
    if (top) suggestedPins.push(top);
  }

  return {
    window,
    windowWeeks,
    summary,
    sessions: distinctSessions(windowRowsAll),
    avgPerWeek: Math.round((summary.hard / windowWeeks) * 10) / 10,
    split,
    currentWeekHard,
    previousWeekHard,
    weekDelta: currentWeekHard - previousWeekHard,
    weeklyBuckets,
    pinned,
    suggestedPins,
    breakdowns,
  };
}
