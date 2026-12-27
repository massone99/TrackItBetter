import { dateFromKey, dateKey } from '../shared/utils/date';
import { countHardSets, DEFAULT_HARD_RPE } from './hardSets';
import { groupSets } from './setPairs';
import { measureOf } from './userProgram';

/**
 * Daily goals: totals to reach today, summed over every set done today (mini sessions included).
 * Weekly goals are the same thing over the week (Monday to Sunday). A goal counts sets of one main
 * category, one movement group, one movement tag or one exercise, in minutes or reps. A goal on one
 * exercise follows how that exercise is measured (`exerciseGoalMeasure`): minutes for a hold, reps for the others.
 * Any goal can count hard sets instead (holds and reps together, see `countHardSets`); a goal on all exercises counts only those.
 */
export type GoalPeriod = 'day' | 'week';
export type DailyGoalScope = 'category' | 'group' | 'tag' | 'exercise' | 'all';
export type DailyGoalMeasure = 'minutes' | 'reps' | 'hardSets';
/** The `key` of a goal on all exercises. */
export const ALL_EXERCISES_KEY = 'all';

export type DailyGoal = {
  id: string;
  scope: DailyGoalScope;
  /** Category id, movement group id, movement tag, exercise id or `ALL_EXERCISES_KEY`. */
  key: string;
  measure: DailyGoalMeasure;
  /** Seconds for minutes goals, reps for reps goals, sets for hard-set goals. */
  target: number;
  /** Tag goals only: count just active or just passive mobility exercises (unset: all of them). */
  mobilityMode?: GoalMobilityMode;
  /** Daily goals only: the one local day (`YYYY-MM-DD`) the goal counts on (unset: every day). */
  onDate?: string;
  /** Exercise goals only: the exercise's name, filled in when the goals are read and never stored. */
  label?: string;
  /** Hard-set goals on an exercise: what the exercise is measured in (null: distance). Filled in like `label`, never stored. */
  exerciseMeasure?: DailyGoalMeasure | null;
};

export type GoalMobilityMode = 'active' | 'passive';
export const GOAL_MOBILITY_MODES: readonly GoalMobilityMode[] = ['active', 'passive'];

/** A completed working set of today, with what the goals match on. */
export type DaySet = {
  workoutId: string;
  workoutName: string;
  exerciseId: string;
  exerciseName: string;
  completedAt: Date;
  /** Both sides of a one-sided set share it; they count once, as the mean of the sides. */
  pairId?: string | null;
  reps: number | null;
  durationSec: number | null;
  kind?: string;
  rpe?: number | null;
  categories: readonly string[];
  group: string | null;
  tags: readonly string[];
  /** The exercise's mobility type; null when it has none. */
  mobilityMode?: string | null;
};

export type GoalContribution = {
  workoutId: string;
  workoutName: string;
  exerciseId: string;
  exerciseName: string;
  /** When the first set of this exercise in this workout was done. */
  at: Date;
  sets: number;
  amount: number;
};

export type DailyGoalProgress = {
  goal: DailyGoal;
  done: number;
  reached: boolean;
  remaining: number;
  /** Per workout and exercise, oldest first. */
  contributions: GoalContribution[];
};

const SCOPES: readonly DailyGoalScope[] = ['category', 'group', 'tag', 'exercise', 'all'];
const MEASURES: readonly DailyGoalMeasure[] = ['minutes', 'reps', 'hardSets'];
/** Goals that can apply at once; past one-day goals are kept for the history and do not count. */
export const MAX_DAILY_GOALS = 20;
export const DAILY_TARGET_MAX = { minutes: 6 * 3600, reps: 5000, hardSets: 100 } as const;
export const WEEKLY_TARGET_MAX = { minutes: 40 * 3600, reps: 35000, hardSets: 700 } as const;

/** The biggest target a goal of the period can have. */
export function targetMax(period: GoalPeriod, measure: DailyGoalMeasure): number {
  return (period === 'week' ? WEEKLY_TARGET_MAX : DAILY_TARGET_MAX)[measure];
}

/** A real local day as `YYYY-MM-DD`. */
const isDayKey = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && dateKey(dateFromKey(value)) === value;

export function isValidDailyGoal(value: unknown, period: GoalPeriod = 'day'): value is DailyGoal {
  if (!value || typeof value !== 'object') return false;
  const goal = value as Record<string, unknown>;
  return typeof goal.id === 'string' && goal.id.length > 0
    && SCOPES.includes(goal.scope as DailyGoalScope)
    && typeof goal.key === 'string' && goal.key.trim().length > 0
    && MEASURES.includes(goal.measure as DailyGoalMeasure)
    && (goal.scope !== 'all' || (goal.key === ALL_EXERCISES_KEY && goal.measure === 'hardSets'))
    && typeof goal.target === 'number' && Number.isInteger(goal.target) && goal.target >= 1
    && goal.target <= targetMax(period, goal.measure as DailyGoalMeasure)
    && (goal.mobilityMode === undefined || (goal.scope === 'tag' && GOAL_MOBILITY_MODES.includes(goal.mobilityMode as GoalMobilityMode)))
    && (goal.onDate === undefined || (period === 'day' && isDayKey(goal.onDate)));
}

/** Stored goals; anything malformed is dropped rather than breaking the screen. */
export function parseDailyGoals(raw: string | null | undefined, period: GoalPeriod = 'day'): DailyGoal[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    // The limit holds for the every-day goals and for each single day, so old one-day goals never push live ones out.
    const counts = new Map<string, number>();
    return parsed.filter((item): item is DailyGoal => {
      if (!isValidDailyGoal(item, period)) return false;
      const count = (counts.get(item.onDate ?? '') ?? 0) + 1;
      counts.set(item.onDate ?? '', count);
      return count <= MAX_DAILY_GOALS;
    });
  } catch {
    return [];
  }
}

/** What a goal on an exercise counts, from how the exercise is measured; null when it cannot have one (distances). */
export function exerciseGoalMeasure(metric: string | undefined): DailyGoalMeasure | null {
  const measure = measureOf(metric);
  return measure === 'time' ? 'minutes' : measure === 'reps' ? 'reps' : null;
}

type GoalTarget = Pick<DailyGoal, 'scope' | 'key' | 'measure' | 'mobilityMode'>;

export function sameGoalTarget(a: GoalTarget, b: GoalTarget): boolean {
  return a.scope === b.scope && a.key === b.key && a.measure === b.measure && (a.mobilityMode ?? null) === (b.mobilityMode ?? null);
}

/** The stored goals that matter on a day: the every-day ones and the ones for that day only. */
export function liveGoals(goals: readonly DailyGoal[], day: Date): DailyGoal[] {
  const key = dateKey(day);
  return goals.filter((goal) => goal.onDate === undefined || goal.onDate === key);
}

/** The goals that count on a day: like `liveGoals`, but a one-day goal takes the place of the every-day goal on the same thing. */
export function goalsForDay(goals: readonly DailyGoal[], day: Date): DailyGoal[] {
  const live = liveGoals(goals, day);
  const oneDay = live.filter((goal) => goal.onDate !== undefined);
  return oneDay.length === 0 ? live : live.filter((goal) => goal.onDate !== undefined || !oneDay.some((other) => sameGoalTarget(other, goal)));
}

/** Whether a changed list keeps to the limit, both today and on a day with no one-day goals; a list already over it may not grow. */
export function fitsGoalLimit(next: readonly DailyGoal[], before: readonly DailyGoal[], now: Date): boolean {
  const count = (goals: readonly DailyGoal[]) => Math.max(goals.filter((goal) => goal.onDate === undefined).length, goalsForDay(goals, now).length);
  return count(next) <= Math.max(MAX_DAILY_GOALS, count(before));
}

export function goalMatches(goal: Pick<DailyGoal, 'scope' | 'key' | 'mobilityMode'>, item: Pick<DaySet, 'exerciseId' | 'categories' | 'group' | 'tags' | 'mobilityMode'>): boolean {
  if (goal.scope === 'all') return true;
  if (goal.scope === 'exercise') return item.exerciseId === goal.key;
  if (goal.scope === 'category') return item.categories.includes(goal.key);
  if (goal.scope === 'group') return item.group === goal.key;
  // Under one tag a goal can count only active or only passive mobility; exercises with no type count in the plain goal only.
  return item.tags.includes(goal.key) && (!goal.mobilityMode || item.mobilityMode === goal.mobilityMode);
}

/** What a set adds: its seconds for minutes goals (timed sets only), its reps for reps goals. */
export function setAmount(measure: Exclude<DailyGoalMeasure, 'hardSets'>, set: Pick<DaySet, 'reps' | 'durationSec'>): number {
  const value = measure === 'minutes' ? set.durationSec : set.reps;
  return value != null && value > 0 ? value : 0;
}

/** An L/R pair is one set: 10 reps (or 30 s) on each side count 10 (30), unequal sides their mean. */
function groupAmount(measure: DailyGoalMeasure, group: readonly DaySet[], hardRpe: number): number {
  // With one side still to do, the RPE of the pair is not known yet.
  if (measure === 'hardSets') return group[0].pairId && group.length < 2 ? 0 : countHardSets(group, hardRpe).hard;
  const amounts = group.map((set) => setAmount(measure, set)).filter((amount) => amount > 0);
  return amounts.length === 0 ? 0 : amounts.reduce((total, value) => total + value, 0) / amounts.length;
}

/** `hardRpe`: the user's threshold for hard sets (`readHardRpe`). */
export function dailyGoalProgress(goal: DailyGoal, sets: readonly DaySet[], hardRpe: number = DEFAULT_HARD_RPE): DailyGoalProgress {
  const byKey = new Map<string, GoalContribution>();
  let done = 0;
  const matching = sets.filter((set) => goalMatches(goal, set)).sort((a, b) => a.completedAt.getTime() - b.completedAt.getTime());
  for (const group of groupSets(matching)) {
    const [set] = group;
    const amount = groupAmount(goal.measure, group, hardRpe);
    if (amount === 0) continue;
    done += amount;
    const key = `${set.workoutId}:${set.exerciseId}`;
    const current = byKey.get(key);
    if (current) { current.sets += 1; current.amount += amount; }
    else byKey.set(key, { workoutId: set.workoutId, workoutName: set.workoutName, exerciseId: set.exerciseId, exerciseName: set.exerciseName, at: set.completedAt, sets: 1, amount });
  }
  return { goal, done, reached: done >= goal.target, remaining: Math.max(0, goal.target - done), contributions: [...byKey.values()] };
}

/** Midnight today, local time: the day the goals count. */
export function startOfToday(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

/** Midnight of the Monday of the week `now` is in, local time: the week weekly goals count. */
export function startOfWeek(now: Date): Date {
  const sinceMonday = (now.getDay() + 6) % 7;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - sinceMonday);
}

export type WeeklyDerivation = {
  /** Weekly goals to add. */
  add: DailyGoal[];
  /** Daily goals whose weekly goal (same target, measure and what it counts) already exists. */
  existing: number;
  /** Goals left out because the list is full. */
  dropped: number;
};

/**
 * Weekly goals made from the daily ones: the same thing counted over `days` days of the week (7 for
 * every day, 5 for the working days). The result is only a start: each can be edited afterwards.
 * A weekly goal that already counts the same thing is left alone, so deriving again never doubles
 * goals or undoes an edit. Goals for one day only are not repeated, so they are left out.
 */
export function deriveWeeklyGoals(daily: readonly DailyGoal[], weekly: readonly DailyGoal[], days: number, newId: () => string): WeeklyDerivation {
  const factor = Math.min(7, Math.max(1, Math.round(days)));
  const repeating = daily.filter((goal) => goal.onDate === undefined);
  const fresh = repeating.filter((goal) => !weekly.some((item) => sameGoalTarget(item, goal)));
  const room = Math.max(0, MAX_DAILY_GOALS - weekly.length);
  const add = fresh.slice(0, room).map((goal): DailyGoal => ({
    id: newId(), scope: goal.scope, key: goal.key, measure: goal.measure, ...(goal.mobilityMode ? { mobilityMode: goal.mobilityMode } : {}), ...(goal.label ? { label: goal.label } : {}), target: Math.min(targetMax('week', goal.measure), goal.target * factor),
  }));
  return { add, existing: repeating.length - fresh.length, dropped: fresh.length - add.length };
}
