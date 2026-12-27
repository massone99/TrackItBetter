import { and, eq, gte, inArray, ne } from 'drizzle-orm';
import * as Crypto from 'expo-crypto';
import { db, initializeDatabase } from '../../db/client';
import { exerciseEntries, exercises, settings, trainingSets, workouts } from '../../db/schema';
import { dailyGoalProgress, deriveWeeklyGoals, exerciseGoalMeasure, fitsGoalLimit, goalsForDay, type WeeklyDerivation, isValidDailyGoal, liveGoals, parseDailyGoals, startOfToday, startOfWeek, type DailyGoal, type DailyGoalProgress, type DaySet, type GoalPeriod } from '../../domain/dailyGoals';
import { applyGoalChange, type GoalChange } from '../../domain/tagGoals';
import { readHardRpe } from '../../shared/settings/preferences';
import { rowCategories } from '../analytics/summary';
import { exerciseMovementTags } from '../exercises/movementCatalog';

/** Name and metric of the exercises with these ids (an exercise that was deleted is simply missing). */
async function exerciseInfo(ids: readonly string[]): Promise<Map<string, { name: string; metric: string }>> {
  if (ids.length === 0) return new Map();
  await initializeDatabase();
  const rows = await db.select({ id: exercises.id, name: exercises.name, metric: exercises.metric }).from(exercises).where(inArray(exercises.id, [...ids]));
  return new Map(rows.map((row) => [row.id, row]));
}

/** The goals of one period (a day or a week), kept as one JSON setting. */
function goalStore(period: GoalPeriod) {
  const key = period === 'week' ? 'weekly_goals' : 'daily_goals';

  /** Every stored goal, past one-day goals included (the history needs them). */
  async function list(): Promise<DailyGoal[]> {
    await initializeDatabase();
    const row = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).get();
    return parseDailyGoals(row?.value, period);
  }

  /** Stores the goals; `before` is the list they were made from, to hold a change to the limit (a removal always passes). */
  async function save(goals: readonly DailyGoal[], before?: readonly DailyGoal[]): Promise<void> {
    if ((before && !fitsGoalLimit(goals, before, new Date())) || !goals.every((goal) => isValidDailyGoal(goal, period))) throw new RangeError('Invalid goals');
    // Name and measure of the exercise are looked up when goals are read, so an edited exercise shows at once.
    const value = JSON.stringify(goals.map(({ label: _label, exerciseMeasure: _exerciseMeasure, ...goal }) => goal));
    await db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
  }

  /** Adds a goal, or updates the one with the same id. */
  async function put(goal: Omit<DailyGoal, 'id'> & { id?: string }): Promise<DailyGoal> {
    const goals = await list();
    const saved: DailyGoal = { ...goal, id: goal.id ?? Crypto.randomUUID() };
    const index = goals.findIndex((item) => item.id === saved.id);
    await save(index >= 0 ? goals.map((item, i) => (i === index ? saved : item)) : [...goals, saved], goals);
    return saved;
  }

  /** Adds, updates and removes several goals in one save (the sheet of a movement tag edits up to three). */
  async function apply(change: GoalChange): Promise<void> {
    const goals = await list();
    await save(applyGoalChange(goals, change, () => Crypto.randomUUID()), goals);
  }

  /** Puts the goals in the order of `ids`; goals not named (not on screen today) keep their place. */
  async function reorder(ids: readonly string[]): Promise<void> {
    const goals = await list();
    const first = ids.map((id) => goals.find((goal) => goal.id === id)).filter((goal): goal is DailyGoal => goal !== undefined);
    let cursor = 0;
    await save(goals.map((goal) => (ids.includes(goal.id) ? first[cursor++] : goal)));
  }

  /** Removes a goal and returns it with its place, so the removal can be undone. */
  async function remove(id: string): Promise<{ goal: DailyGoal; index: number } | null> {
    const goals = await list();
    const index = goals.findIndex((goal) => goal.id === id);
    if (index < 0) return null;
    await save(goals.filter((goal) => goal.id !== id));
    return { goal: goals[index], index };
  }

  /** Puts a removed goal back where it was. */
  async function restore(goal: DailyGoal, index: number): Promise<void> {
    const before = await list();
    const goals = before.filter((item) => item.id !== goal.id);
    goals.splice(Math.min(Math.max(0, index), goals.length), 0, goal);
    await save(goals, before);
  }

  /** A copy of a goal right after it. */
  async function duplicate(id: string): Promise<DailyGoal | null> {
    const goals = await list();
    const index = goals.findIndex((goal) => goal.id === id);
    if (index < 0) return null;
    const copy = { ...goals[index], id: Crypto.randomUUID() };
    const next = [...goals.slice(0, index + 1), copy, ...goals.slice(index + 1)];
    if (!fitsGoalLimit(next, goals, new Date())) return null;
    await save(next);
    return copy;
  }

  /** Moves a goal one place up (-1) or down (+1); goals keep this order. */
  async function move(id: string, delta: -1 | 1): Promise<void> {
    const goals = await list();
    const index = goals.findIndex((goal) => goal.id === id);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= goals.length) return;
    [goals[index], goals[target]] = [goals[target], goals[index]];
    await save(goals);
  }

  async function snapshot(now = new Date()): Promise<DailyGoalsSnapshot> {
    const [stored, sets] = await Promise.all([list(), listSetsSince(period === 'week' ? startOfWeek(now) : startOfToday(now))]);
    const live = liveGoals(stored, now);
    const info = await exerciseInfo(live.filter((goal) => goal.scope === 'exercise').map((goal) => goal.key));
    const goals = live.map((goal) => {
      const exercise = goal.scope === 'exercise' ? info.get(goal.key) : undefined;
      if (!exercise) return goal;
      return { ...goal, label: exercise.name, ...(goal.measure === 'hardSets' ? { exerciseMeasure: exerciseGoalMeasure(exercise.metric) } : {}) };
    });
    const hardRpe = readHardRpe();
    return {
      goals,
      progress: goalsForDay(goals, now).map((goal) => dailyGoalProgress(goal, sets, hardRpe)),
      sessions: new Set(sets.map((set) => set.workoutId)).size,
      seconds: sets.reduce((total, set) => total + (set.durationSec ?? 0), 0),
    };
  }

  return { list, put, apply, reorder, remove, restore, duplicate, move, snapshot };
}

const daily = goalStore('day');
const weekly = goalStore('week');

/** The goal functions of a period: 'day' for today's goals, 'week' for this week's. */
export const goalsOf = (period: GoalPeriod) => (period === 'week' ? weekly : daily);

export const listDailyGoals = daily.list;
export const putDailyGoal = daily.put;
export const removeDailyGoal = daily.remove;
export const restoreDailyGoal = daily.restore;
export const duplicateDailyGoal = daily.duplicate;
export const moveDailyGoal = daily.move;

/** Working sets completed since `since`, in any workout (finished or still going). */
export async function listSetsSince(since: Date): Promise<DaySet[]> {
  await initializeDatabase();
  const rows = await db.select({
    workoutId: workouts.id,
    workoutName: workouts.name,
    exerciseId: exercises.id,
    exerciseName: exercises.name,
    completedAt: trainingSets.completedAt,
    pairId: trainingSets.pairId,
    reps: trainingSets.reps,
    durationSec: trainingSets.durationSec,
    kind: trainingSets.kind,
    rpe: trainingSets.rpe,
    category: exercises.category,
    extraCategories: exercises.extraCategories,
    movementGroup: exercises.movementGroup,
    movementTag: exercises.movementTag,
    movementTags: exercises.movementTags,
    mobilityMode: exercises.mobilityMode,
  })
    .from(trainingSets)
    .innerJoin(exerciseEntries, eq(trainingSets.entryId, exerciseEntries.id))
    .innerJoin(workouts, eq(exerciseEntries.workoutId, workouts.id))
    .innerJoin(exercises, eq(exerciseEntries.exerciseId, exercises.id))
    .where(and(gte(trainingSets.completedAt, since), ne(trainingSets.kind, 'warmup')));
  return rows.map((row) => ({
    workoutId: row.workoutId,
    workoutName: row.workoutName,
    exerciseId: row.exerciseId,
    exerciseName: row.exerciseName,
    completedAt: row.completedAt!,
    pairId: row.pairId,
    reps: row.reps,
    durationSec: row.durationSec,
    kind: row.kind,
    rpe: row.rpe,
    categories: rowCategories(row),
    group: row.movementGroup,
    tags: exerciseMovementTags(row),
    mobilityMode: row.mobilityMode,
  }));
}

export type DailyGoalsSnapshot = {
  /** The every-day goals and today's one-day goals, also those a one-day goal replaces today: what the goal sheet edits. */
  goals: DailyGoal[];
  /** The goals that count today. */
  progress: DailyGoalProgress[];
  /** Workouts with a set done today. */
  sessions: number;
  /** Seconds of timed work today, across all exercises. */
  seconds: number;
};

/** The day and week goal of one exercise, with what has been done so far (null when it has none). */
export type ExerciseGoalProgress = { day: DailyGoalProgress | null; week: DailyGoalProgress | null };

/**
 * The goals of these exercises for today and this week, by exercise id; exercises without a goal
 * are left out. Sets of a workout still going count, so the numbers move as the sets are done. Only
 * reads the sets when some exercise has a goal.
 */
export async function getExerciseGoals(exerciseIds: readonly string[], now = new Date()): Promise<Map<string, ExerciseGoalProgress>> {
  const result = new Map<string, ExerciseGoalProgress>();
  if (exerciseIds.length === 0) return result;
  const wanted = new Set(exerciseIds);
  const [dayStored, weekStored] = await Promise.all([daily.list(), weekly.list()]);
  const [dayGoals, weekGoals] = [goalsForDay(dayStored, now), weekStored]
    .map((goals) => goals.filter((goal) => goal.scope === 'exercise' && wanted.has(goal.key)));
  if (dayGoals.length + weekGoals.length === 0) return result;
  const [daySets, weekSets] = await Promise.all([
    dayGoals.length ? listSetsSince(startOfToday(now)) : Promise.resolve([] as DaySet[]),
    weekGoals.length ? listSetsSince(startOfWeek(now)) : Promise.resolve([] as DaySet[]),
  ]);
  const hardRpe = readHardRpe();
  for (const goal of dayGoals) result.set(goal.key, { day: dailyGoalProgress(goal, daySets, hardRpe), week: result.get(goal.key)?.week ?? null });
  for (const goal of weekGoals) result.set(goal.key, { day: result.get(goal.key)?.day ?? null, week: dailyGoalProgress(goal, weekSets, hardRpe) });
  return result;
}

export const getDailyGoalsSnapshot = daily.snapshot;
export const getWeeklyGoalsSnapshot = weekly.snapshot;

/** Adds weekly goals derived from the daily ones (see `deriveWeeklyGoals`); returns what was added. */
export async function addWeeklyGoalsFromDaily(days: number): Promise<WeeklyDerivation> {
  const [dailyGoals, weeklyGoalsNow] = await Promise.all([daily.list(), weekly.list()]);
  const result = deriveWeeklyGoals(dailyGoals, weeklyGoalsNow, days, () => Crypto.randomUUID());
  for (const goal of result.add) await weekly.put(goal);
  return result;
}
