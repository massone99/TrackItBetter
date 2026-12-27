import { and, asc, eq, gte, inArray, isNotNull, max } from 'drizzle-orm';
import { db, initializeDatabase } from '../../db/client';
import { exerciseEntries, exercises, settings, trainingSets, workouts } from '../../db/schema';
import { isMaxSize, sizeAfterTest, type EstablishedMax, type MaxSize } from '../../domain/maxSizing';
import { isTimedMetric } from '../../domain/userProgram';
import { retestInputsChanged } from '../retests/changed';

const KEY = 'established_maxes_v1';
/** Workouts in progress whose all-out sets will set a max, with the exercises tested. */
const PENDING_KEY = 'max_tests_v1';
/** For the workout in progress: the size of every set of the exercises that open with a max test, one list for each time the exercise comes up. */
const FOLLOW_KEY = 'max_test_followups_v1';

async function readJson(key: string): Promise<Record<string, unknown>> {
  await initializeDatabase();
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, key)).limit(1);
  if (!row) return {};
  try {
    const parsed: unknown = JSON.parse(row.value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

async function writeJson(key: string, content: Record<string, unknown>): Promise<void> {
  const value = JSON.stringify(content);
  await db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
  if (key === KEY) retestInputsChanged();
}

function parseMax(value: unknown): EstablishedMax | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Partial<EstablishedMax>;
  if (typeof item.value !== 'number' || !Number.isFinite(item.value) || item.value <= 0 || typeof item.at !== 'string' || !Number.isFinite(Date.parse(item.at))) return null;
  return {
    value: item.value,
    loadKg: typeof item.loadKg === 'number' && Number.isFinite(item.loadKg) ? item.loadKg : null,
    at: item.at,
    previous: typeof item.previous === 'number' ? item.previous : null,
    ...(typeof item.previousAt === 'string' && Number.isFinite(Date.parse(item.previousAt)) ? { previousAt: item.previousAt, previousLoadKg: typeof item.previousLoadKg === 'number' ? item.previousLoadKg : null } : {}),
    workoutId: typeof item.workoutId === 'string' ? item.workoutId : null,
  };
}

/** The person's max for each exercise that has one. */
export async function listMaxes(): Promise<Map<string, EstablishedMax>> {
  const stored = await readJson(KEY);
  return new Map(Object.entries(stored).flatMap(([id, value]) => { const parsed = parseMax(value); return parsed ? [[id, parsed] as const] : []; }));
}

const before = (max: EstablishedMax | undefined) => ({ previous: max?.value ?? null, ...(max ? { previousAt: max.at, previousLoadKg: max.loadKg } : {}) });

/** Sets (or with null removes) the max of some exercises. */
export async function saveMaxes(changes: ReadonlyMap<string, { value: number; loadKg?: number | null; workoutId?: string | null; /** When it was set, if not now. */ at?: string } | null>, now = new Date()): Promise<void> {
  if (changes.size === 0) return;
  const current = await listMaxes();
  for (const [id, change] of changes) {
    if (!change) { current.delete(id); continue; }
    current.set(id, { value: change.value, loadKg: change.loadKg ?? null, at: change.at ?? now.toISOString(), ...before(current.get(id)), workoutId: change.workoutId ?? null });
  }
  await writeJson(KEY, Object.fromEntries(current));
}

/** Notes that the all-out sets of a workout just started will set the max of these exercises. */
export async function markMaxTests(workoutId: string, exerciseIds: readonly string[], followUps: ReadonlyMap<string, readonly (readonly MaxSize[] | null)[]> = new Map()): Promise<void> {
  if (exerciseIds.length === 0) return;
  if (followUps.size > 0) await writeJson(FOLLOW_KEY, { [workoutId]: Object.fromEntries(followUps) });
  // Only one workout can be in progress, so older notes are leftovers of discarded workouts.
  await writeJson(PENDING_KEY, { [workoutId]: [...new Set(exerciseIds)] });
}

/**
 * After the max test that opens an exercise: gives its open sets their reps (or seconds) from the number just done.
 * They also take the load it was done with. Any other set changes nothing. With two sides the weaker one counts. Returns whether sets changed.
 */
export async function sizeFromTest(workoutId: string, setId: string): Promise<boolean> {
  const rows = await db
    .select({ id: trainingSets.id, index: trainingSets.index, exerciseId: exerciseEntries.exerciseId, metric: exercises.metric, entryId: trainingSets.entryId, side: trainingSets.side, loadKg: trainingSets.addedLoadKg, reps: trainingSets.reps, durationSec: trainingSets.durationSec, completedAt: trainingSets.completedAt })
    .from(trainingSets)
    .innerJoin(exerciseEntries, eq(trainingSets.entryId, exerciseEntries.id))
    .innerJoin(exercises, eq(exerciseEntries.exerciseId, exercises.id))
    .where(and(eq(trainingSets.kind, 'working'), eq(trainingSets.entryId, db.select({ entryId: trainingSets.entryId }).from(trainingSets).where(eq(trainingSets.id, setId)))))
    .orderBy(asc(trainingSets.index));
  const positions = [...new Set(rows.map((row) => row.index))];
  const test = rows.filter((row) => row.index === positions[0]);
  if (positions.length < 2 || !test.some((row) => row.id === setId) || test.some((row) => !row.completedAt)) return false;
  const plans = ((await readJson(FOLLOW_KEY))[workoutId] as Record<string, unknown> | undefined)?.[rows[0].exerciseId];
  if (!Array.isArray(plans)) return false;
  const entries = await db.select({ id: exerciseEntries.id }).from(exerciseEntries)
    .where(and(eq(exerciseEntries.workoutId, workoutId), eq(exerciseEntries.exerciseId, rows[0].exerciseId))).orderBy(asc(exerciseEntries.order));
  // A workout started before an update holds one plain list.
  const plan: unknown = isMaxSize(plans[0]) ? plans : plans[entries.findIndex((entry) => entry.id === rows[0].entryId)];
  if (!Array.isArray(plan)) return false;
  const timed = isTimedMetric(rows[0].metric);
  const max = Math.min(...test.map((row) => (timed ? row.durationSec : row.reps) ?? 0));
  if (max <= 0) return false;
  // Loads planned set by set stay as planned.
  const later = rows.filter((row) => row.index !== positions[0]);
  const oneLoad = later.every((row) => row.loadKg === later[0].loadKg);
  for (const row of rows) {
    const size: unknown = plan[positions.indexOf(row.index)];
    if (row.completedAt || !isMaxSize(size) || size.kind === 'max') continue;
    const value = sizeAfterTest(size, max, row.metric);
    const loadKg = oneLoad ? (test.find((item) => item.side === row.side) ?? test[0]).loadKg : row.loadKg;
    await db.update(trainingSets).set({ ...(timed ? { durationSec: value } : { reps: value }), addedLoadKg: loadKg }).where(eq(trainingSets.id, row.id));
  }
  return true;
}

/**
 * Turns the best completed set of every tested exercise into its new max. Called once a workout is over;
 * exercises with no set done keep the max they had. Returns the exercises updated.
 */
export async function recordMaxTests(workoutId: string): Promise<string[]> {
  const pending = await readJson(PENDING_KEY);
  const ids = pending[workoutId];
  if (!Array.isArray(ids) || ids.length === 0) return [];
  const rows = await db
    .select({ exerciseId: exerciseEntries.exerciseId, metric: exercises.metric, reps: trainingSets.reps, durationSec: trainingSets.durationSec, loadKg: trainingSets.addedLoadKg })
    .from(trainingSets)
    .innerJoin(exerciseEntries, eq(trainingSets.entryId, exerciseEntries.id))
    .innerJoin(exercises, eq(exerciseEntries.exerciseId, exercises.id))
    .where(and(eq(exerciseEntries.workoutId, workoutId), eq(trainingSets.kind, 'working'), isNotNull(trainingSets.completedAt), inArray(exerciseEntries.exerciseId, ids as string[])));
  const best = new Map<string, { value: number; loadKg: number | null; workoutId: string }>();
  for (const row of rows) {
    const value = isTimedMetric(row.metric) ? row.durationSec : row.reps;
    if (!value || value <= (best.get(row.exerciseId)?.value ?? 0)) continue;
    best.set(row.exerciseId, { value, loadKg: row.loadKg ? row.loadKg : null, workoutId });
  }
  await saveMaxes(best);
  await db.delete(settings).where(inArray(settings.key, [PENDING_KEY, FOLLOW_KEY]));
  return [...best.keys()];
}

/** What is stored about maxes and tests, as it is, to put it back if an exercise change is undone. */
export type MaxNotes = Record<string, string | null>;
const YEAR_MS = 365 * 86_400_000;
const NOTE_KEYS = [KEY, PENDING_KEY, FOLLOW_KEY];

export async function readMaxNotes(): Promise<MaxNotes> {
  await initializeDatabase();
  const rows = await db.select().from(settings).where(inArray(settings.key, NOTE_KEYS));
  return Object.fromEntries(NOTE_KEYS.map((key) => [key, rows.find((row) => row.key === key)?.value ?? null]));
}

export async function restoreMaxNotes(notes: MaxNotes): Promise<void> {
  for (const [key, value] of Object.entries(notes)) {
    if (value === null) await db.delete(settings).where(eq(settings.key, key));
    else await db.insert(settings).values({ key, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
  }
  retestInputsChanged();
}

/**
 * An exercise of the workout in progress gave its place to another before its all-out set: the test, and the sets
 * sized from it, pass to the new one. Called with the entry already changed; `keptEntryId` is the entry left with the
 * old exercise's warm-ups, if any. Returns whether there was a test.
 */
export async function passMaxTest(workoutId: string, entryId: string, from: string, to: string, keptEntryId: string | null = null): Promise<boolean> {
  const pending = (await readJson(PENDING_KEY))[workoutId];
  if (!Array.isArray(pending) || !pending.includes(from)) return false;
  const entries = (await db.select({ id: exerciseEntries.id, exerciseId: exerciseEntries.exerciseId }).from(exerciseEntries)
    .where(eq(exerciseEntries.workoutId, workoutId)).orderBy(asc(exerciseEntries.order))).filter((entry) => entry.id !== keptEntryId);
  const follow = { ...((await readJson(FOLLOW_KEY))[workoutId] as Record<string, unknown> | undefined) };
  /** One place for each time an exercise comes up; a workout started before an update holds one plain list. */
  const plansOf = (id: string, times: number): unknown[] => {
    const stored = follow[id];
    if (!Array.isArray(stored)) return Array.from({ length: times }, () => null);
    return isMaxSize(stored[0]) ? [stored] : [...stored];
  };
  const others = entries.filter((entry) => entry.exerciseId === from && entry.id !== entryId).length;
  const position = entries.filter((entry) => entry.exerciseId === from || entry.id === entryId).findIndex((entry) => entry.id === entryId);
  const left = plansOf(from, others + 1);
  const [plan] = left.splice(position, 1, ...(keptEntryId ? [null] : []));
  const tested = follow[from] === undefined ? position === 0 : plan != null;
  if (!tested) return false;
  const same = entries.filter((entry) => entry.exerciseId === to);
  const joined = plansOf(to, same.length - 1);
  joined.splice(same.findIndex((entry) => entry.id === entryId), 0, plan ?? null);
  if (left.some((item) => item != null)) follow[from] = left; else delete follow[from];
  if (joined.some((item) => item != null)) follow[to] = joined;
  await writeJson(FOLLOW_KEY, { [workoutId]: follow });
  const stillTested = follow[from] !== undefined;
  await writeJson(PENDING_KEY, { [workoutId]: [...new Set([...(pending as string[]).filter((id) => id !== from || stillTested), to])] });
  return true;
}

/**
 * A finished workout says another exercise was done: the max it had set for the old one belongs to the new one, unless
 * that one has a newer max. The old one goes back to the max it had before.
 */
export async function passRecordedMax(workoutId: string, from: string, to: string): Promise<void> {
  const maxes = await listMaxes();
  const wrong = maxes.get(from);
  if (wrong?.workoutId !== workoutId) return;
  const rows = await db
    .select({ exerciseId: exerciseEntries.exerciseId, metric: exercises.metric, reps: trainingSets.reps, durationSec: trainingSets.durationSec, loadKg: trainingSets.addedLoadKg })
    .from(trainingSets)
    .innerJoin(exerciseEntries, eq(trainingSets.entryId, exerciseEntries.id))
    .innerJoin(exercises, eq(exerciseEntries.exerciseId, exercises.id))
    .where(and(eq(exerciseEntries.workoutId, workoutId), eq(trainingSets.kind, 'working'), isNotNull(trainingSets.completedAt), inArray(exerciseEntries.exerciseId, [from, to])));
  if (rows.some((row) => row.exerciseId === from)) return;
  const best = rows.map((row) => ({ value: (isTimedMetric(row.metric) ? row.durationSec : row.reps) ?? 0, loadKg: row.loadKg || null })).sort((a, b) => b.value - a.value)[0];
  // Without its date (stored since later) an old max counts as old, so the exercise is tested again.
  if (wrong.previous) maxes.set(from, { value: wrong.previous, loadKg: wrong.previousLoadKg ?? null, at: wrong.previousAt ?? new Date(Date.parse(wrong.at) - YEAR_MS).toISOString(), previous: null, workoutId: null });
  else maxes.delete(from);
  const known = maxes.get(to);
  if (best?.value && !(known && known.at > wrong.at)) maxes.set(to, { ...best, at: wrong.at, ...before(known), workoutId });
  await writeJson(KEY, Object.fromEntries(maxes));
}

/** Best completed set of each exercise in the last `days` days, offered as a first max. */
export async function recentBests(exerciseIds: readonly string[], days = 90, now = new Date()): Promise<Map<string, number>> {
  if (exerciseIds.length === 0) return new Map();
  await initializeDatabase();
  const rows = await db
    .select({ exerciseId: exerciseEntries.exerciseId, metric: exercises.metric, reps: max(trainingSets.reps), seconds: max(trainingSets.durationSec) })
    .from(trainingSets)
    .innerJoin(exerciseEntries, eq(trainingSets.entryId, exerciseEntries.id))
    .innerJoin(workouts, eq(exerciseEntries.workoutId, workouts.id))
    .innerJoin(exercises, eq(exerciseEntries.exerciseId, exercises.id))
    .where(and(inArray(exerciseEntries.exerciseId, [...exerciseIds]), isNotNull(workouts.endedAt), isNotNull(trainingSets.completedAt), gte(workouts.startedAt, new Date(now.getTime() - days * 86_400_000))))
    .groupBy(exerciseEntries.exerciseId, exercises.metric);
  return new Map(rows.flatMap((row) => { const value = isTimedMetric(row.metric) ? row.seconds : row.reps; return value && value > 0 ? [[row.exerciseId, value] as const] : []; }));
}

/** When the finished workouts with these names were done, oldest first. */
export async function finishedWorkoutDates(names: readonly string[], since: Date): Promise<Map<string, Date[]>> {
  const result = new Map<string, Date[]>();
  if (names.length === 0) return result;
  await initializeDatabase();
  const rows = await db.select({ name: workouts.name, startedAt: workouts.startedAt }).from(workouts)
    .where(and(inArray(workouts.name, [...new Set(names)]), isNotNull(workouts.endedAt), gte(workouts.startedAt, since))).orderBy(asc(workouts.startedAt));
  for (const row of rows) result.set(row.name, [...(result.get(row.name) ?? []), row.startedAt]);
  return result;
}
