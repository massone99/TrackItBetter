import { eq } from 'drizzle-orm';
import { db, initializeDatabase } from '../../db/client';
import { settings } from '../../db/schema';
import type { EstablishedMax } from '../../domain/maxSizing';
import { canRetest, parseRetestRules, passRule, postponed, retestState, skipped, type RetestRule, type RetestState } from '../../domain/retest';
import type { UserProgram } from '../../domain/userProgram';
import { listExercises } from '../exercises/repository';
import { listMaxes } from '../programs/maxes';
import { listUserPrograms } from '../programs/userPrograms';
import { retestInputsChanged } from './changed';

export const RETEST_RULES_KEY = 'retest_rules_v1';

export interface Retest {
  rule: RetestRule;
  name: string;
  metric: string;
  max: EstablishedMax | null;
  /** The program the rule belongs to, while it is there. */
  program: { id: string; name: string } | null;
  /** Why the rule rests: its program is not in use or no longer has the exercise, or the exercise is hidden or gone. */
  paused: 'program' | 'exercise' | null;
  state: RetestState;
}

export async function listRetestRules(): Promise<RetestRule[]> {
  await initializeDatabase();
  const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, RETEST_RULES_KEY)).limit(1);
  return parseRetestRules(row?.value);
}

// Each change reads all the rules and writes them back: one at a time, or two quick taps would lose one.
let queue: Promise<unknown> = Promise.resolve();

/** Changes the stored rules; returns how they were. */
function change(edit: (rules: RetestRule[]) => RetestRule[]): Promise<RetestRule[]> {
  const next = queue.then(async () => {
    const before = await listRetestRules();
    const value = JSON.stringify(edit(before));
    if (value !== JSON.stringify(before)) {
      await db.insert(settings).values({ key: RETEST_RULES_KEY, value }).onConflictDoUpdate({ target: settings.key, set: { value } });
      retestInputsChanged();
    }
    return before;
  });
  queue = next.catch(() => undefined);
  return next;
}

/** Saves the rule of an exercise in place of the one it had, if any. */
export async function putRetestRule(rule: RetestRule): Promise<void> {
  await change((rules) => (rules.some((item) => item.exerciseId === rule.exerciseId)
    ? rules.map((item) => (item.exerciseId === rule.exerciseId ? rule : item))
    : [...rules, rule]));
}

/** Each of these returns the rule as it was, to put it back with `putRetestRule`. */
async function edit(exerciseId: string, next: (rule: RetestRule) => RetestRule | null): Promise<RetestRule | null> {
  const before = await change((rules) => rules.flatMap((rule) => (rule.exerciseId === exerciseId ? next(rule) ?? [] : [rule])));
  return before.find((rule) => rule.exerciseId === exerciseId) ?? null;
}
export const removeRetestRule = (exerciseId: string) => edit(exerciseId, () => null);
export const postponeRetest = (exerciseId: string, days: number, now = new Date()) => edit(exerciseId, (rule) => postponed(rule, days, now));
export const skipRetest = (exerciseId: string, now = new Date()) => edit(exerciseId, (rule) => skipped(rule, now));

/** Puts the rules of these exercises back as they were in `before`; the others stay as they are now. */
export async function restoreRetestRules(before: readonly RetestRule[], exerciseIds: readonly string[]): Promise<void> {
  await change((rules) => [...rules.filter((rule) => !exerciseIds.includes(rule.exerciseId)), ...before.filter((rule) => exerciseIds.includes(rule.exerciseId))]);
}

const has = (program: UserProgram, exerciseId: string) => program.sessions.some((session) => session.exercises.some((exercise) => exercise.exerciseId === exerciseId));

/**
 * Exercises of a program took the place of others: the program's own rules follow, once it no longer has the old one.
 * `program` is how it is after the change, with the workouts that say which exercises are trained now.
 */
export async function passProgramRetests(program: UserProgram, swaps: readonly { from: string; to: string }[]): Promise<void> {
  const real = swaps.filter(({ from, to }) => from !== to && !has(program, from) && has(program, to));
  if (real.length === 0) return;
  const metrics = new Map((await listExercises()).map((exercise) => [exercise.id, exercise.metric]));
  await change((rules) => real.filter(({ to }) => canRetest(metrics.get(to))).reduce((all, { from, to }) => passRule(all, from, to, (rule) => rule.programId === program.id), rules));
}

/** Exercises replaced where they were: the same prescription, by its id, with another exercise. */
export function replacedIn(before: UserProgram, after: UserProgram): { from: string; to: string }[] {
  const old = new Map(before.sessions.flatMap((session) => session.exercises.map((exercise) => [exercise.id, exercise.exerciseId] as const)));
  return after.sessions.flatMap((session) => session.exercises).flatMap(({ id, exerciseId }) => {
    const from = old.get(id);
    return from && from !== exerciseId ? [{ from, to: exerciseId }] : [];
  });
}

/** Every rule still in force with where it stands, the next test first; one-time tests already done are left out. */
export async function loadRetests(now = new Date()): Promise<Retest[]> {
  const rules = await listRetestRules();
  if (rules.length === 0) return [];
  const [maxes, programs, library] = await Promise.all([listMaxes(), listUserPrograms(), listExercises()]);
  const exercises = new Map(library.map((exercise) => [exercise.id, exercise]));
  return rules.flatMap((rule): Retest[] => {
    const max = maxes.get(rule.exerciseId) ?? null;
    const state = retestState(rule, max?.at ?? null, now);
    if (!state) return [];
    const exercise = exercises.get(rule.exerciseId);
    const program = programs.find((item) => item.id === rule.programId) ?? null;
    const resting = rule.programId !== null && !(program && (program.status ?? 'active') === 'active' && has(program, rule.exerciseId));
    return [{
      rule, max, state,
      name: exercise?.name ?? '',
      metric: exercise?.metric ?? 'reps',
      program: program && { id: program.id, name: program.name },
      paused: !exercise || !canRetest(exercise.metric) ? 'exercise' : resting ? 'program' : null,
    }];
  }).sort((a, b) => Number(a.paused !== null) - Number(b.paused !== null) || a.state.day.getTime() - b.state.day.getTime() || a.name.localeCompare(b.name));
}

/** The tests to do today, the latest one first. */
export const dueRetests = (retests: readonly Retest[]): Retest[] => retests.filter((item) => !item.paused && item.state.isDue);
