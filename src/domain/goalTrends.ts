import type { DailyGoal, GoalPeriod } from './dailyGoals';
import type { PeriodResult } from './goalHistory';

export type DayTrendWindow = '14d' | '30d' | '90d' | '26w';
export type WeekTrendWindow = '4w' | '12w' | '26w';
export type GoalTrendWindow = DayTrendWindow | WeekTrendWindow;
export type GoalTrendDirection = 'rising' | 'steady' | 'dipping';

export interface GoalTrendBucket {
  start: Date;
  end: Date;
  /** 0–100 average completion percentage in this bucket. */
  completionPct: number;
  /** True when every active period in the bucket reached all goals (or the selected goal). */
  allReached: boolean;
  reachedPeriods: number;
  activePeriods: number;
  current: boolean;
  /** Present when viewing a single selected goal. */
  avgDone?: number;
  target?: number;
}

export interface GoalTrendItem {
  goal: DailyGoal;
  activeCount: number;
  reachedCount: number;
  hitRatePct: number;
  /** Average logged amount (seconds for minutes, reps, or hard sets) per active period. */
  avgDone: number;
  target: number;
  /** Series of average logged values per bucket, oldest first, for sparklines. */
  series: number[];
  /** Hit-rate percentage point change (second half minus first half of the window). */
  deltaPct: number;
  direction: GoalTrendDirection;
}

export interface GoalTrendsSummary {
  period: GoalPeriod;
  window: GoalTrendWindow;
  selectedGoalId: string | null;
  activePeriods: number;
  allReachedCount: number;
  allReachedPct: number;
  avgCompletionPct: number;
  deltaPct: number;
  direction: GoalTrendDirection;
  buckets: GoalTrendBucket[];
  items: GoalTrendItem[];
}

export function windowsForPeriod(period: GoalPeriod): readonly GoalTrendWindow[] {
  return period === 'week' ? (['4w', '12w', '26w'] as const) : (['14d', '30d', '90d', '26w'] as const);
}

export function defaultWindowForPeriod(period: GoalPeriod): GoalTrendWindow {
  return period === 'week' ? '12w' : '30d';
}

function periodCountForWindow(period: GoalPeriod, window: GoalTrendWindow): number {
  if (period === 'week') {
    if (window === '4w') return 4;
    if (window === '12w') return 12;
    return 26;
  }
  if (window === '14d') return 14;
  if (window === '30d') return 30;
  if (window === '90d') return 90;
  return 26 * 7;
}

function directionFromDelta(deltaPct: number, activeCount: number): GoalTrendDirection {
  if (activeCount < 4 || Math.abs(deltaPct) < 5) return 'steady';
  return deltaPct > 0 ? 'rising' : 'dipping';
}

function halfDelta(values: readonly number[]): number {
  if (values.length < 4) return 0;
  const mid = Math.floor(values.length / 2);
  const first = values.slice(0, mid);
  const second = values.slice(mid);
  const avg = (list: readonly number[]) => list.reduce((sum, v) => sum + v, 0) / list.length;
  return Math.round(avg(second) - avg(first));
}

function groupIntoBuckets(slice: readonly PeriodResult[], groupSize: number): PeriodResult[][] {
  if (slice.length === 0) return [];
  if (groupSize <= 1) return slice.map((item) => [item]);
  // Align buckets from the end (most recent) so the latest bucket ends on today.
  const buckets: PeriodResult[][] = [];
  for (let end = slice.length; end > 0; end -= groupSize) {
    const start = Math.max(0, end - groupSize);
    buckets.push(slice.slice(start, end));
  }
  return buckets.reverse();
}

/**
 * Computes overall consistency trends and per-goal trends over time from `PeriodResult[]`.
 * Pure function: works identically for daily and weekly goals.
 */
export function buildGoalTrends(
  results: readonly PeriodResult[],
  goals: readonly DailyGoal[],
  period: GoalPeriod,
  window: GoalTrendWindow,
  selectedGoalId: string | null = null,
): GoalTrendsSummary {
  const nonFuture = results.filter((result) => !result.future);
  const count = periodCountForWindow(period, window);
  const slice = nonFuture.slice(-count);
  const groupSize = period === 'day' && window !== '14d' ? 7 : 1;
  const rawBuckets = groupIntoBuckets(slice, groupSize);

  const recurringGoals = goals.filter((goal) => !goal.onDate);
  const activeSelectedGoal = selectedGoalId ? recurringGoals.find((g) => g.id === selectedGoalId) ?? null : null;

  // Overall (or selected-goal) period completion percentages for delta & averages
  const periodCompletionPcts: number[] = [];
  let activePeriods = 0;
  let allReachedCount = 0;

  for (const result of slice) {
    if (activeSelectedGoal) {
      const entry = result.progress.find((item) => item.goal.id === activeSelectedGoal.id);
      if (!entry) continue;
      activePeriods += 1;
      if (entry.reached) allReachedCount += 1;
      periodCompletionPcts.push(Math.min(100, (entry.done / entry.goal.target) * 100));
    } else {
      if (result.total === 0) continue;
      activePeriods += 1;
      if (result.status === 'all') allReachedCount += 1;
      periodCompletionPcts.push((result.reached / result.total) * 100);
    }
  }

  const allReachedPct = activePeriods > 0 ? Math.round((allReachedCount / activePeriods) * 100) : 0;
  const avgCompletionPct = activePeriods > 0
    ? Math.round(periodCompletionPcts.reduce((sum, v) => sum + v, 0) / activePeriods)
    : 0;
  const deltaPct = halfDelta(periodCompletionPcts);
  const direction = directionFromDelta(deltaPct, activePeriods);

  const buckets: GoalTrendBucket[] = rawBuckets.map((group) => {
    const start = group[0].start;
    const end = group[group.length - 1].start;
    const current = group.some((item) => item.current);

    if (activeSelectedGoal) {
      let bucketActive = 0;
      let bucketReached = 0;
      let pctSum = 0;
      let doneSum = 0;
      for (const item of group) {
        const entry = item.progress.find((p) => p.goal.id === activeSelectedGoal.id);
        if (!entry) continue;
        bucketActive += 1;
        if (entry.reached) bucketReached += 1;
        pctSum += Math.min(100, (entry.done / entry.goal.target) * 100);
        doneSum += entry.done;
      }
      return {
        start,
        end,
        completionPct: bucketActive > 0 ? Math.round(pctSum / bucketActive) : 0,
        allReached: bucketActive > 0 && bucketReached === bucketActive,
        reachedPeriods: bucketReached,
        activePeriods: bucketActive,
        current,
        avgDone: bucketActive > 0 ? Math.round((doneSum / bucketActive) * 10) / 10 : 0,
        target: activeSelectedGoal.target,
      };
    }

    let bucketActive = 0;
    let bucketReached = 0;
    let pctSum = 0;
    for (const item of group) {
      if (item.total === 0) continue;
      bucketActive += 1;
      if (item.status === 'all') bucketReached += 1;
      pctSum += (item.reached / item.total) * 100;
    }
    return {
      start,
      end,
      completionPct: bucketActive > 0 ? Math.round(pctSum / bucketActive) : 0,
      allReached: bucketActive > 0 && bucketReached === bucketActive,
      reachedPeriods: bucketReached,
      activePeriods: bucketActive,
      current,
    };
  });

  const items: GoalTrendItem[] = recurringGoals.map((goal) => {
    const hitSeries: number[] = [];
    let activeCount = 0;
    let reachedCount = 0;
    let doneSum = 0;
    for (const result of slice) {
      const entry = result.progress.find((p) => p.goal.id === goal.id);
      if (!entry) continue;
      activeCount += 1;
      if (entry.reached) reachedCount += 1;
      doneSum += entry.done;
      hitSeries.push(entry.reached ? 100 : 0);
    }
    const series = rawBuckets.map((group) => {
      let sum = 0;
      let n = 0;
      for (const item of group) {
        const entry = item.progress.find((p) => p.goal.id === goal.id);
        if (!entry) continue;
        sum += entry.done;
        n += 1;
      }
      return n > 0 ? sum / n : 0;
    });
    const hitRatePct = activeCount > 0 ? Math.round((reachedCount / activeCount) * 100) : 0;
    const avgDone = activeCount > 0 ? Math.round((doneSum / activeCount) * 10) / 10 : 0;
    const itemDelta = halfDelta(hitSeries);
    return {
      goal,
      activeCount,
      reachedCount,
      hitRatePct,
      avgDone,
      target: goal.target,
      series,
      deltaPct: itemDelta,
      direction: directionFromDelta(itemDelta, activeCount),
    };
  });

  return {
    period,
    window,
    selectedGoalId: activeSelectedGoal ? activeSelectedGoal.id : null,
    activePeriods,
    allReachedCount,
    allReachedPct,
    avgCompletionPct,
    deltaPct,
    direction,
    buckets,
    items,
  };
}
