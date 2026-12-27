import * as Crypto from 'expo-crypto';
import { and, inArray, ne } from 'drizzle-orm';
import { db, initializeDatabase } from '../../db/client';
import { workouts } from '../../db/schema';
import { withSwaps, type ExerciseSwap, type PrescribedMatch } from '../../domain/prescriptionSync';
import { orderedSessions } from '../../domain/programStructure';
import { programSessionWorkoutName, type UserProgram, type UserProgramSession } from '../../domain/userProgram';
import { listExercises } from '../exercises/repository';
import { listMaxes } from './maxes';
import { findMethod } from './methods';
import { content, draftProgram, firstSetsOf, markNewTests } from './methods/save';
import { getUserProgram, updateUserProgram } from './userPrograms';
import { passProgramRetests } from '../retests/repository';

/** The workout done, and when: workouts already trained are not rewritten. */
export type DoneWorkout = { id: string; startedAt: Date };

export type SwapAhead = ExerciseSwap & {
  /** Workouts still to do, besides this one, where the exercise is replaced. */
  workouts: number;
  /** The new exercise is sized from a max it does not have yet. */
  needsMax: boolean;
  /** In some of those workouts the new exercise comes up twice. */
  twice: boolean;
};

/** Programs whose workouts are written week by week; in the others a workout is one and the same every time. */
export const goesByWeeks = (program: UserProgram) => Boolean(program.recipe) || program.layout === 'weeks';

/** How long before a workout another one can have been done and still belong to the same run of the program. */
const SAME_RUN_MS = 14 * 86_400_000;

/**
 * The workouts that come after this one and are still to do, this one left out. Done means trained after it, or
 * shortly before it when workouts are taken out of order; a program repeated from the start has them all to do again.
 */
export async function sessionsAhead(program: UserProgram, sessionId: string, workout: DoneWorkout): Promise<UserProgramSession[]> {
  const ordered = orderedSessions(program);
  const position = ordered.findIndex((session) => session.id === sessionId);
  if (position < 0 || !goesByWeeks(program)) return [];
  const nameOf = (session: UserProgramSession) => programSessionWorkoutName(program, session);
  const later = ordered.slice(position + 1);
  if (later.length === 0) return [];
  await initializeDatabase();
  // The one in progress counts as done: it was started with the old exercise.
  const rows = await db.select({ name: workouts.name, startedAt: workouts.startedAt }).from(workouts)
    .where(and(inArray(workouts.name, ordered.slice(position).map(nameOf)), ne(workouts.id, workout.id)));
  const at = workout.startedAt.getTime();
  const timesOf = (session: UserProgramSession) => rows.filter((row) => row.name === nameOf(session)).map((row) => row.startedAt.getTime());
  const run = 1 + timesOf(ordered[position]).filter((time) => time < at).length;
  return later.filter((session) => {
    const times = timesOf(session);
    const before = times.filter((time) => time <= at);
    return before.length === times.length && !(before.length >= run && Math.max(...before) >= at - SAME_RUN_MS);
  });
}

type Known = Awaited<ReturnType<typeof listExercises>>;

/**
 * The program with exercises replaced in the workouts `changing`. Those a method wrote are written again with the new
 * exercise in the old one's place, and the method's settings follow; in the others, and in those changed by hand, only
 * the exercise changes. When exercises are `trading` places, their load, note and tempo go along. `once`: only there, so
 * workouts added later keep the old one. `testSince`: the max of the new ones is tested the first time they come up,
 * unless one is found after that date.
 */
export function replaced(program: UserProgram, swaps: readonly ExerciseSwap[], done: string, changing: ReadonlySet<string>, library: Known, { trading = false, once = false, testSince }: { trading?: boolean; once?: boolean; testSince?: string } = {}): Pick<UserProgram, 'sessions' | 'recipe'> {
  const { recipe } = program;
  const method = findMethod(recipe?.method);
  const metrics = new Map(library.map((exercise) => [exercise.id, exercise.metric]));
  const held = new Map(trading ? orderedSessions(program).filter((session) => changing.has(session.id)).flatMap((session) => session.exercises).reverse().map((exercise) => [exercise.exerciseId, exercise]) : []);
  const fresh = new Set(swaps.map((swap) => swap.to));
  const byHand = (session: UserProgramSession, own: readonly ExerciseSwap[], settings?: unknown): UserProgramSession => {
    const swapped = withSwaps(session, own, (id) => metrics.get(id));
    const next = testSince ? { ...swapped, exercises: markNewTests(swapped.exercises, (id) => (fresh.has(id) ? { since: testSince, sets: method && firstSetsOf(method, settings, id) } : null)) } : swapped;
    if (!trading) return next;
    return { ...next, exercises: next.exercises.map((exercise, index) => {
      const from = exercise.exerciseId === session.exercises[index].exerciseId ? undefined : held.get(exercise.exerciseId);
      return from ? { ...exercise, loadKg: from.loadKg, note: from.note, tempo: from.tempo, newTest: from.newTest } : exercise;
    }) };
  };
  if (!recipe || !method) return { recipe, sessions: program.sessions.map((session) => (changing.has(session.id) ? byHand(session, swaps) : session)) };

  const names = { done: program.sessions.find((session) => session.id === done)?.name ?? '', changing: new Set(program.sessions.filter((session) => changing.has(session.id)).map((session) => session.name)), all: new Set(program.sessions.map((session) => session.name)), once };
  const before: unknown = method.parse(recipe.settings);
  const replace = (own: readonly ExerciseSwap[]): unknown => method.replaceExercises(before, new Map(own.map((swap) => [swap.from, swap.to])), names, recipe.lang);
  const settings = replace(swaps);
  // An exercise the method does not know of was put there by hand.
  const own = new Set(swaps.filter((swap) => replace([swap]) !== before).map((swap) => swap.from));
  // What was planned for the exercises that come in is planned again, or not at all.
  const tests = { ...recipe.tests };
  if (!trading) for (const id of fresh) { if (testSince) tests[id] = { since: testSince, in: [...names.changing] }; else delete tests[id]; }
  const { tests: _, ...kept } = recipe;
  const next = Object.keys(tests).length > 0 ? { ...kept, tests } : kept;
  const written = (chosen: unknown, planned: typeof next) => {
    try { return new Map(draftProgram(method, chosen, recipe.lang, library, planned)?.sessions.map((session) => [session.name, session])); } catch { return new Map<string, UserProgramSession>(); }
  };
  const [old, now] = [written(before, recipe), written(settings, next)];
  return {
    recipe: { ...next, settings },
    sessions: program.sessions.map((session) => {
      if (!changing.has(session.id)) return session;
      const [was, will] = [old.get(session.name), now.get(session.name)];
      if (!was || !will) return byHand(session, swaps, settings);
      if (content(was) === content(session)) return content(will) === content(was) ? session : { ...session, notes: will.notes, exercises: will.exercises.map((exercise) => ({ ...exercise, id: Crypto.randomUUID() })) };
      // Changed by hand: the same exercise can be in another place too, which stays as it is.
      return byHand(session, swaps.filter(({ from }) => !own.has(from) || was.exercises.some((exercise, index) => exercise.exerciseId === from && will.exercises[index]?.exerciseId !== from)), settings);
    }),
  };
}

const exerciseIds = (session: UserProgramSession) => session.exercises.map((exercise) => exercise.exerciseId);

/** Of these swaps, those that would change workouts still to do. */
export async function findSwapsAhead(match: PrescribedMatch, swaps: readonly ExerciseSwap[], workout: DoneWorkout): Promise<SwapAhead[]> {
  if (swaps.length === 0) return [];
  const { program, session: done } = match;
  const [ahead, maxes, library] = await Promise.all([sessionsAhead(program, done.id, workout), listMaxes(), listExercises()]);
  if (ahead.length === 0) return [];
  const changing = new Set([done.id, ...ahead.map((session) => session.id)]);
  // Counted on the program as it would be, so nothing is offered that would not happen.
  return swaps.flatMap((swap) => {
    const next = replaced(program, [swap], done.id, changing, library).sessions;
    const touched = next.filter((session, index) => session.id !== done.id && exerciseIds(session).join() !== exerciseIds(program.sessions[index]).join());
    if (touched.length === 0) return [];
    return [{
      ...swap,
      workouts: touched.length,
      needsMax: !maxes.has(swap.to) && touched.some((session) => session.exercises.some((exercise) => exercise.exerciseId === swap.to && exercise.fromMax)),
      twice: touched.some((session) => exerciseIds(session).filter((id) => id === swap.to).length > 1),
    }];
  });
}

/** Replaces exercises in the prescribed workout done and in all those still to do after it; the others stay as they were. */
export async function replaceAhead(match: PrescribedMatch, swaps: readonly ExerciseSwap[], workout: DoneWorkout): Promise<UserProgram> {
  const program = await getUserProgram(match.program.id);
  if (!program?.sessions.some((session) => session.id === match.session.id)) throw new Error('Prescribed workout not found');
  const changing = new Set([match.session.id, ...(await sessionsAhead(program, match.session.id, workout)).map((session) => session.id)]);
  const library = await listExercises();
  const updated = await updateUserProgram(program.id, (current) => replaced(current, swaps, match.session.id, changing, library));
  if (!updated) throw new Error('Program not found');
  // The workouts already done keep the old exercise: only those still to do say which one is trained now.
  await passProgramRetests({ ...updated, sessions: updated.sessions.filter((session) => changing.has(session.id)) }, swaps);
  return updated;
}
