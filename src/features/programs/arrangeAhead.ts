import { isPlainOrder, orderOf, sameOrder } from '../../domain/arrange';
import { orderedSessions, sessionsInGroup } from '../../domain/programStructure';
import type { ProgramRecipe, UserProgram, UserProgramExercise, UserProgramSession } from '../../domain/userProgram';
import { listExercises } from '../exercises/repository';
import { findMethod } from './methods';
import { draftProgram } from './methods/save';
import { goesByWeeks, replaced, sessionsAhead } from './swapAhead';
import { updateUserProgram } from './userPrograms';
import { normalizeBlocks } from './workout/workoutOps';

/** The workouts a change of layout made in one of them can reach, by id. */
export type Ahead = {
  /** The same day of the weeks still to do. */
  sameDay: string[];
  /** This workout and those still to do after it; every workout when the program does not go by weeks. */
  all: string[];
};

/** The place of a workout in its week. */
const dayOf = (program: UserProgram, session: UserProgramSession) => (session.groupId ? sessionsInGroup(program, session.groupId).findIndex((item) => item.id === session.id) : -1);

export async function loadAhead(program: UserProgram, sessionId: string): Promise<Ahead> {
  const session = program.sessions.find((item) => item.id === sessionId);
  if (!session) return { sameDay: [], all: [] };
  if (!goesByWeeks(program)) return { sameDay: [], all: program.sessions.map((item) => item.id) };
  const later = await sessionsAhead(program, sessionId, { id: '', startedAt: new Date() });
  const day = dayOf(program, session);
  return { sameDay: day < 0 ? [] : later.filter((item) => dayOf(program, item) === day).map((item) => item.id), all: [sessionId, ...later.map((item) => item.id)] };
}

const orderText = (list: readonly UserProgramExercise[]) => list.map((item) => item.exerciseId).join('|');
const inSameOrder = (session: UserProgramSession, order: readonly UserProgramExercise[]) => normalizeBlocks(sameOrder(session.exercises, order));

/** Of these workouts, those that would change by taking this order. */
export const reorderedBy = (program: UserProgram, ids: readonly string[], order: readonly UserProgramExercise[]): string[] => program.sessions
  .filter((session) => ids.includes(session.id) && orderText(inSameOrder(session, order)) !== orderText(session.exercises)).map((session) => session.id);

/** A generated program remembers the order given to its workouts, so tuning it again keeps it. */
function withOrders(recipe: ProgramRecipe, sessions: readonly UserProgramSession[], library: Awaited<ReturnType<typeof listExercises>>): ProgramRecipe {
  const method = findMethod(recipe.method);
  if (!method) return recipe;
  let written: Map<string, UserProgramSession>;
  try { written = new Map(draftProgram(method, method.parse(recipe.settings), recipe.lang, library)?.sessions.map((session) => [session.name, session])); } catch { return recipe; }
  const orders = { ...recipe.orders };
  for (const session of sessions) {
    const plain = written.get(session.name);
    const order = plain && orderOf(plain.exercises, session.exercises);
    if (!order) continue;
    if (isPlainOrder(order)) delete orders[session.name];
    else orders[session.name] = order;
  }
  const { orders: _, ...rest } = recipe;
  return Object.keys(orders).length > 0 ? { ...rest, orders } : rest;
}

/** Stores a workout inside its program, gives its order to the workouts `alsoOrder` and its choice on suggestions to `alsoSuggestions`. */
export async function saveProgramWorkout(programId: string, draft: UserProgramSession, alsoOrder: readonly string[] = [], alsoSuggestions: readonly string[] = []): Promise<UserProgram | null> {
  const library = await listExercises();
  return updateUserProgram(programId, (current) => {
    const sessions = current.sessions.some((session) => session.id === draft.id)
      ? current.sessions.map((session) => (session.id === draft.id ? draft : {
        ...session,
        ...(alsoOrder.includes(session.id) ? { exercises: inSameOrder(session, draft.exercises) } : {}),
        ...(alsoSuggestions.includes(session.id) ? { suggestions: draft.suggestions } : {}),
      }))
      : [...current.sessions, draft];
    return { sessions, ...(current.recipe ? { recipe: withOrders(current.recipe, sessions.filter((session) => session.id === draft.id || alsoOrder.includes(session.id)), library) } : {}) };
  });
}

/** Every exercise one could trade places with: those of the workouts the change reaches. */
export const exchangeChoices = (program: UserProgram, ahead: Ahead, exerciseId: string): string[] => [...new Set(program.sessions
  .filter((session) => ahead.all.includes(session.id)).flatMap((session) => session.exercises.map((exercise) => exercise.exerciseId)))].filter((id) => id !== exerciseId);

/**
 * With no method behind it, the numbers of a program were written for each exercise, so they go along with it: from
 * the same week if it is there, else from the first workout that has it. What belongs to the place stays.
 */
function traded(program: UserProgram, a: string, b: string, changing: ReadonlySet<string>): UserProgramSession[] {
  const inReach = orderedSessions(program).filter((session) => changing.has(session.id));
  const find = (sessions: readonly UserProgramSession[], id: string) => sessions.flatMap((session) => session.exercises).find((exercise) => exercise.exerciseId === id);
  return program.sessions.map((session) => (!changing.has(session.id) ? session : {
    ...session,
    exercises: session.exercises.map((exercise) => {
      const to = exercise.exerciseId === a ? b : exercise.exerciseId === b ? a : null;
      const own = to && (find([session], to) ?? find(session.groupId ? inReach.filter((item) => item.groupId === session.groupId) : [], to) ?? find(inReach, to));
      return own ? { ...own, id: exercise.id, block: exercise.block, superset: exercise.superset } : exercise;
    }),
  }));
}

/** Two exercises trade places in the workout and in those still to do after it. Returns the program before and after. */
export async function exchangeExercises(programId: string, sessionId: string, a: string, b: string, ahead: Ahead): Promise<{ before: UserProgram; after: UserProgram; workouts: number }> {
  const library = await listExercises();
  const changing = new Set(ahead.all);
  let before = null as UserProgram | null;
  const after = await updateUserProgram(programId, (current) => {
    before = current;
    return current.recipe
      ? replaced(current, [{ from: a, to: b }, { from: b, to: a }], sessionId, changing, library, { trading: true })
      : { sessions: traded(current, a, b, changing) };
  });
  if (!before || !after) throw new Error('Program not found');
  const was = new Map(before.sessions.map((session) => [session.id, orderText(session.exercises)]));
  return { before, after, workouts: after.sessions.filter((session) => was.get(session.id) !== orderText(session.exercises)).length };
}

/** Puts the workouts back as they were before an exchange. */
export const undoExchange = (before: UserProgram) => updateUserProgram(before.id, () => ({ sessions: before.sessions, recipe: before.recipe }));

