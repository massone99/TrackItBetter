import { desc, inArray } from 'drizzle-orm';
import { db, initializeDatabase } from '../../../db/client';
import { workouts } from '../../../db/schema';
import type { EstablishedMax } from '../../../domain/maxSizing';
import { sessionsFrom } from '../../../domain/newTest';
import { resolveSession } from '../../../domain/programCycle';
import { orderedSessions } from '../../../domain/programStructure';
import { canRetest } from '../../../domain/retest';
import { nextSessionInRotation, programSessionWorkoutName, type UserProgram, type UserProgramExercise, type UserProgramSession } from '../../../domain/userProgram';
import { listExercises } from '../../exercises/repository';
import { listRetestRules, passProgramRetests, restoreRetestRules } from '../../retests/repository';
import { loadDueContext } from '../loadDue';
import type { DueContext } from '../dueNow';
import { goesByWeeks, replaced, sessionsAhead, type DoneWorkout } from '../swapAhead';
import { getUserProgram, updateUserProgram } from '../userPrograms';

/** Where the replacement is asked from. */
export interface ReplaceTarget {
  programId: string;
  exerciseId: string;
  /** The prescribed workout on screen; null starts from the next one to do. */
  sessionId: string | null;
  /** The workout in progress or finished it belongs to: that one stays, and the next is the first to change. */
  workout?: DoneWorkout | null;
}

type Library = Awaited<ReturnType<typeof listExercises>>;

export interface ReplaceContext {
  target: ReplaceTarget;
  program: UserProgram;
  library: Library;
  maxes: ReadonlyMap<string, EstablishedMax>;
  due: DueContext;
  /** The prescribed workout that says which place the exercise holds. */
  anchorId: string;
  /** The workouts still to do, in the order they come up. */
  ahead: UserProgramSession[];
  /** Of those, the ones with the exercise. */
  holding: UserProgramSession[];
  /** The first of them is the one on screen. */
  startsHere: boolean;
}

/** How far back a run of the program is looked for. */
const HISTORY = 400;

/** The workouts trained since the program last started over: going back in time, until one comes up again. */
async function doneThisRun(program: UserProgram): Promise<{ done: ReadonlySet<string>; names: string[] }> {
  await initializeDatabase();
  const ids = new Map(program.sessions.map((session) => [programSessionWorkoutName(program, session), session.id]));
  const rows = await db.select({ name: workouts.name }).from(workouts)
    .where(inArray(workouts.name, [...ids.keys()])).orderBy(desc(workouts.startedAt)).limit(HISTORY);
  const done = new Set<string>();
  for (const { name } of rows) {
    const id = ids.get(name)!;
    if (done.has(id)) break;
    done.add(id);
  }
  // Trained to the end, it starts over.
  return { done: done.size === program.sessions.length ? new Set() : done, names: rows.map((row) => row.name) };
}

async function stillToDo(program: UserProgram, { sessionId, workout }: ReplaceTarget): Promise<UserProgramSession[]> {
  if (goesByWeeks(program)) {
    if (sessionId && workout) return sessionsAhead(program, sessionId, workout);
    const { done, names } = await doneThisRun(program);
    const ordered = orderedSessions(program);
    const start = sessionId ?? nextSessionInRotation(program, names)?.id;
    return ordered.slice(Math.max(0, ordered.findIndex((session) => session.id === start))).filter((session) => !done.has(session.id));
  }
  // The same workouts come around again and again: all of them change, and the one after this comes first.
  if (sessionId) { const all = sessionsFrom(program, sessionId); return workout ? [...all.slice(1), all[0]] : all; }
  return sessionsFrom(program, nextSessionInRotation(program, (await doneThisRun(program)).names)?.id ?? null);
}

const has = (session: UserProgramSession, exerciseId: string) => session.exercises.some((exercise) => exercise.exerciseId === exerciseId);

/** What the sheet needs to know, or null when the program is not there any more. */
export async function loadReplacement(target: ReplaceTarget): Promise<ReplaceContext | null> {
  const [program, library] = await Promise.all([getUserProgram(target.programId), listExercises()]);
  if (!program) return null;
  const [ahead, due] = await Promise.all([stillToDo(program, target), loadDueContext([program], library)]);
  const holding = ahead.filter((session) => has(session, target.exerciseId));
  const shown = program.sessions.find((session) => session.id === target.sessionId);
  return {
    target, program, library, due, ahead, holding,
    maxes: due.maxes,
    anchorId: shown && has(shown, target.exerciseId) ? shown.id : holding[0]?.id ?? '',
    startsHere: holding.length > 0 && holding[0].id === target.sessionId && !target.workout,
  };
}

export interface ReplaceChoice { to: string; /** Only the first workout still to do. */ once: boolean; /** Finds the max the first time. */ test: boolean }

export interface ReplacePlan {
  /** How many workouts change. */
  workouts: number;
  /** The first workout with the new exercise, and what is done of it there: with the max test, when there is one. */
  first: { session: UserProgramSession; exercise: UserProgramExercise } | null;
  /** The one after it with the new exercise. */
  then: { session: UserProgramSession; exercise: UserProgramExercise } | null;
  /** In some of those workouts the new exercise comes up twice. */
  twice: boolean;
}

/** The new exercise has a max to go on from, or its sets do not need one: the test can be left out. */
export function testIsOptional(context: ReplaceContext, to: string): boolean {
  if (context.maxes.has(to)) return true;
  const old = context.holding.flatMap((session) => session.exercises).filter((exercise) => exercise.exerciseId === context.target.exerciseId);
  return context.program.cycle?.sizing !== 'max' && !old.some((exercise) => exercise.fromMax || exercise.cluster?.ladder);
}
/** Whether its max can be found at all: a distance has none. */
export const canTest = (context: ReplaceContext, to: string): boolean => canRetest(context.library.find((exercise) => exercise.id === to)?.metric);

const changingIn = (context: ReplaceContext, once: boolean) => new Set((once ? context.holding.slice(0, 1) : context.ahead).map((session) => session.id));

function change(program: UserProgram, context: ReplaceContext, { to, once, test }: ReplaceChoice, since: string) {
  return replaced(program, [{ from: context.target.exerciseId, to }], once ? context.holding[0].id : context.anchorId, changingIn(context, once), context.library, { once, ...(test && canTest(context, to) ? { testSince: since } : {}) });
}

const ids = (session: UserProgramSession) => session.exercises.map((exercise) => exercise.exerciseId).join();
const changedIn = (before: UserProgram, after: Pick<UserProgram, 'sessions'>) => after.sessions.filter((session, index) => ids(session) !== ids(before.sessions[index]));

/** A max just found makes the program's own test skip itself, unless it is one done in any case. */
function afterFreshTest({ newTest: _, ...exercise }: UserProgramExercise): UserProgramExercise {
  const { perSet } = exercise;
  if (!perSet?.some((plan) => plan.test) || perSet.some((plan) => plan.always)) return exercise;
  const left = perSet.filter((plan) => !plan.test);
  return left.length > 0 ? { ...exercise, perSet: left, sets: left.length } : exercise;
}

/** What the choice would give, worked out by doing it on a copy: nothing is said that would not happen. */
export function planReplacement(context: ReplaceContext, choice: ReplaceChoice, now = new Date()): ReplacePlan {
  const { program, ahead, due } = context;
  const after = { ...program, ...change(program, context, choice, now.toISOString()) };
  const touched = changedIn(program, after);
  const changing = changingIn(context, choice.once);
  const upcoming = ahead.filter((session) => changing.has(session.id)).flatMap((session) => {
    const written = after.sessions.find((item) => item.id === session.id)!;
    const exercise = written.exercises.find((item) => item.exerciseId === choice.to);
    return exercise ? [{ session: written, exercise }] : [];
  });
  // The numbers after the test come from it, not from an older max.
  const numbers = choice.test ? { ...due, maxes: new Map([...due.maxes].filter(([id]) => id !== choice.to)) } : due;
  const shown = (item: (typeof upcoming)[number] | undefined, first: boolean) => {
    if (!item) return null;
    if (!first && choice.test) return { session: item.session, exercise: afterFreshTest(item.exercise) };
    const exercise = resolveSession(after, item.session, numbers, null).exercises.find((candidate) => candidate.exerciseId === choice.to)!;
    return { session: item.session, exercise };
  };
  return {
    workouts: touched.length,
    first: shown(upcoming[0], true),
    then: shown(upcoming[1], false),
    twice: touched.some((session) => session.exercises.filter((exercise) => exercise.exerciseId === choice.to).length > 1),
  };
}

export interface Replacement { program: UserProgram; workouts: number; undo: () => Promise<UserProgram | null> }

/** Replaces the exercise in the workouts still to do. The log, and the workouts already trained, stay as they are. */
export async function replaceFromHere(context: ReplaceContext, choice: ReplaceChoice, now = new Date()): Promise<Replacement> {
  const { target: { exerciseId: from }, ahead } = context;
  const rules = await listRetestRules();
  let before = null as UserProgram | null;
  const updated = await updateUserProgram(context.program.id, (current) => {
    before = current;
    return change(current, context, choice, now.toISOString());
  });
  if (!before || !updated) throw new Error('Program not found');
  const was: UserProgram = before;
  const undo = async () => {
    const back = await updateUserProgram(was.id, () => ({ sessions: was.sessions, recipe: was.recipe }));
    await restoreRetestRules(rules, [from, choice.to]);
    return back;
  };
  const todo = new Set(ahead.map((session) => session.id));
  try {
    await passProgramRetests({ ...updated, sessions: updated.sessions.filter((session) => todo.has(session.id)) }, [{ from, to: choice.to }]);
  } catch (error) {
    // Half a change is worse than none.
    await undo();
    throw error;
  }
  return { program: updated, workouts: changedIn(was, updated).length, undo };
}
