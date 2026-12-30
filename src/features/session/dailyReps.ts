import { eq } from 'drizzle-orm';
import { db, initializeDatabase } from '../../db/client';
import { settings, trainingSets } from '../../db/schema';
import type { ResolvedPrescription } from '../../domain/programCycle';
import { measureOf } from '../../domain/userProgram';
import { groupSets } from '../../domain/setPairs';
import { totalProgress } from '../../domain/totalGoal';
import { addSet, getActiveWorkout, type SessionExercise } from './repository';

/** The daily rep targets of the workout in progress: only one can be, so a new one takes the place of the old. */
const KEY = 'daily_reps_workout_v1';

export interface DailyRepsGroup {
  mark: string;
  target: number;
  /** The exercises that share it, with the reps of a full set. An exercise that takes the place of another keeps its entry. */
  entries: { id: string; exerciseId: string; reps: number }[];
  /** Reps the app itself has given to sets: any other number was typed, and is left alone. */
  given: number[];
}

export async function markDailyReps(workoutId: string, planned: readonly (Pick<ResolvedPrescription, 'exerciseId' | 'target' | 'setTargets' | 'daily'> & { entryId: string })[]): Promise<void> {
  const groups = new Map<string, DailyRepsGroup>();
  for (const { entryId, exerciseId, target, setTargets, daily } of planned) {
    if (!daily || target === null) continue;
    const group = groups.get(daily.mark) ?? { mark: daily.mark, target: daily.target, entries: [], given: [] };
    group.entries.push({ id: entryId, exerciseId, reps: daily.full });
    group.given.push(daily.full, ...(setTargets ?? [target]).filter((value): value is number => value !== null));
    groups.set(daily.mark, group);
  }
  if (groups.size === 0) return;
  await write(workoutId, [...groups.values()]);
}

async function write(workoutId: string, groups: readonly DailyRepsGroup[]): Promise<void> {
  const value = JSON.stringify({ workoutId, groups });
  await db.insert(settings).values({ key: KEY, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
}

export async function readDailyReps(workoutId: string): Promise<DailyRepsGroup[]> {
  await initializeDatabase();
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, KEY)).limit(1);
  if (!row) return [];
  try {
    const stored = JSON.parse(row.value) as { workoutId?: unknown; groups?: unknown };
    return stored.workoutId === workoutId && Array.isArray(stored.groups) ? stored.groups as DailyRepsGroup[] : [];
  } catch {
    return [];
  }
}

type Exercises = readonly Pick<SessionExercise, 'entryId' | 'exerciseId' | 'metric' | 'sets'>[];

export interface DailyRepsProgress { done: number; target: number; left: number; reached: boolean; /** Working sets still to do, a pair counting once. */ open: number }

/** How far the group is, over the working sets done; a left / right pair counts once, as the mean of its sides. */
export function dailyRepsProgress(group: DailyRepsGroup, exercises: Exercises): DailyRepsProgress {
  // A hold that took the place of one of them has no reps to give.
  const own = exercises.filter((exercise) => measureOf(exercise.metric) === 'reps' && group.entries.some((entry) => entry.id === exercise.entryId));
  const sets = own.flatMap((exercise) => exercise.sets.filter((set) => set.kind === 'working'));
  const done = own.reduce((sum, exercise) => sum + totalProgress(exercise.sets.filter((set) => set.kind === 'working'), exercise.metric, group.target).done, 0);
  const left = Math.max(0, Math.ceil(group.target - done));
  return { done, target: group.target, left, reached: left === 0, open: groupSets(sets.filter((set) => !set.completedAt)).length };
}

/** What a set can have at most: a full set of its exercise. Null for one that took its place in the workout, sized by hand. */
const fullSet = (group: DailyRepsGroup, exercise: Pick<SessionExercise, 'entryId' | 'exerciseId'>) => group.entries.find((entry) => entry.id === exercise.entryId && entry.exerciseId === exercise.exerciseId)?.reps ?? null;

/**
 * After a set is done or corrected: when only one is left of its group, it takes the reps still missing, up to a full set. That keeps the total
 * right when a set gave more or fewer reps than planned. A number typed in that set stays. Returns whether it changed.
 */
export async function fitLastDailySet(workoutId: string, setId: string): Promise<boolean> {
  const groups = await readDailyReps(workoutId);
  if (groups.length === 0) return false;
  const exercises = (await getActiveWorkout(workoutId))?.exercises ?? [];
  const owner = exercises.find((exercise) => exercise.sets.some((set) => set.id === setId));
  const group = groups.find((item) => item.entries.some((entry) => entry.id === owner?.entryId));
  if (!owner || !group || owner.sets.find((set) => set.id === setId)?.kind !== 'working') return false;
  const progress = dailyRepsProgress(group, exercises);
  if (progress.open !== 1 || progress.reached) return false;
  const last = exercises.find((exercise) => measureOf(exercise.metric) === 'reps' && group.entries.some((entry) => entry.id === exercise.entryId) && exercise.sets.some((set) => set.kind === 'working' && !set.completedAt))!;
  const most = fullSet(group, last);
  const open = last.sets.filter((set) => set.kind === 'working' && !set.completedAt);
  // One side of the pair is done already: the other one goes with it.
  if (most === null || (open[0].pairId && open.length < 2)) return false;
  const reps = Math.min(progress.left, most);
  if (open.every((set) => set.reps === reps) || open.some((set) => set.reps !== null && !group.given.includes(set.reps))) return false;
  for (const set of open) await db.update(trainingSets).set({ reps }).where(eq(trainingSets.id, set.id));
  await write(workoutId, groups.map((item) => (item === group ? { ...item, given: [...item.given, reps] } : item)));
  return true;
}

/** The reps of one more set: what is left, up to a full set, or up to the longest one done by an exercise that took the place of another. */
export function repsToAdd(group: DailyRepsGroup, exercise: Pick<SessionExercise, 'entryId' | 'exerciseId' | 'sets'>, left: number): number {
  const longest = Math.max(0, ...exercise.sets.filter((set) => set.kind === 'working').map((set) => set.reps ?? 0));
  return Math.min(left, fullSet(group, exercise) ?? (longest || left));
}

/** Every set is done and the target is not reached: one more, with what is left up to a full set. Returns its reps. */
export async function addDailySet(workoutId: string, group: DailyRepsGroup, entryId: string): Promise<number | null> {
  const exercises = (await getActiveWorkout(workoutId))?.exercises ?? [];
  const exercise = exercises.find((item) => item.entryId === entryId);
  const { left } = dailyRepsProgress(group, exercises);
  if (!exercise || left === 0) return null;
  const reps = repsToAdd(group, exercise, left);
  const before = new Set(exercise.sets.map((set) => set.id));
  await addSet(entryId);
  const added = (await getActiveWorkout(workoutId))?.exercises.find((item) => item.entryId === entryId)?.sets.filter((set) => !before.has(set.id)) ?? [];
  for (const set of added) await db.update(trainingSets).set({ reps, rpe: null }).where(eq(trainingSets.id, set.id));
  return reps;
}
