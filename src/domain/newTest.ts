import { orderedSessions } from './programStructure';
import type { EstablishedMax } from './maxSizing';
import type { ProgramRecipe, UserProgram, UserProgramExercise, UserProgramSession } from './userProgram';

const isDate = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));

/** Its max is still to be found: there is none, or only one from before it took the place of another exercise. */
export function awaitsTest({ exerciseId, newTest }: Pick<UserProgramExercise, 'exerciseId' | 'newTest'>, maxes: ReadonlyMap<string, EstablishedMax>): boolean {
  const max = maxes.get(exerciseId);
  return Boolean(newTest) && (!max || Date.parse(max.at) < Date.parse(newTest!.since));
}

/** Tests stored in a recipe, without the damaged ones. */
export function parseTests(value: unknown): ProgramRecipe['tests'] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const valid = Object.entries(value as Record<string, { since?: unknown; in?: unknown } | null>).flatMap(([id, test]) => {
    const names = Array.isArray(test?.in) ? test.in.filter((name): name is string => typeof name === 'string') : [];
    return isDate(test?.since) && names.length > 0 ? [[id, { since: test.since, in: names }] as const] : [];
  });
  return valid.length > 0 ? Object.fromEntries(valid) : undefined;
}

/** Every workout once, in the order they come up starting from this one. */
export function sessionsFrom(program: UserProgram, sessionId: string | null): UserProgramSession[] {
  const ordered = orderedSessions(program);
  const start = Math.max(0, ordered.findIndex((session) => session.id === sessionId));
  return [...ordered.slice(start), ...ordered.slice(0, start)];
}

/**
 * The program as it reads when `nextId` is the next workout: a max test that waits shows only where its exercise comes
 * up first. Only to show it: whichever workout is started first has the test.
 */
export function withFirstTestsOnly(program: UserProgram, nextId: string | null): UserProgram {
  if (!program.sessions.some((session) => session.exercises.some((exercise) => exercise.newTest))) return program;
  const seen = new Map<string, string>();
  for (const session of sessionsFrom(program, nextId)) {
    for (const { exerciseId, newTest } of session.exercises) if (newTest && !seen.has(exerciseId)) seen.set(exerciseId, session.id);
  }
  return { ...program, sessions: program.sessions.map((session) => (
    session.exercises.some((exercise) => exercise.newTest && seen.get(exercise.exerciseId) !== session.id)
      ? { ...session, exercises: session.exercises.map((exercise) => (exercise.newTest && seen.get(exercise.exerciseId) !== session.id ? { ...exercise, newTest: null } : exercise)) }
      : session)) };
}
