import { cycleState, needsResolving, resolveSession, type CycleState, type ResolveContext, type ResolvedPrescription } from '../../domain/programCycle';
import { programSessionWorkoutName, type UserProgram, type UserProgramSession } from '../../domain/userProgram';
import { listExercises } from '../exercises/repository';
import { finishedWorkoutDates, listMaxes } from './maxes';

type ExerciseRow = { id: string; metric: string; category: string };

export interface DueContext extends ResolveContext {
  /** Finished workouts of a program since its progression started. */
  doneOf: (program: UserProgram) => Date[];
  now: Date;
}

/** Everything needed to say what the workouts of these programs look like today. */
export async function loadDueContext(programs: readonly UserProgram[], known?: readonly ExerciseRow[], now = new Date()): Promise<DueContext> {
  const running = programs.filter((program) => program.cycle?.anchor);
  const since = Math.min(now.getTime(), ...running.map((program) => Date.parse(program.cycle!.anchor!.at)));
  const [maxes, exercises, dates] = await Promise.all([
    listMaxes(),
    known ?? listExercises(),
    finishedWorkoutDates(running.flatMap((program) => program.sessions.map((session) => programSessionWorkoutName(program, session))), new Date(since)),
  ]);
  const byId = new Map(exercises.map((exercise) => [exercise.id, exercise]));
  return {
    maxes,
    now,
    metricOf: (id) => byId.get(id)?.metric,
    isLegs: (id) => byId.get(id)?.category === 'legs',
    doneOf: (program) => [...new Set(program.sessions.map((session) => programSessionWorkoutName(program, session)))].flatMap((name) => dates.get(name) ?? []),
  };
}

export function dueState(program: UserProgram, context: DueContext): CycleState | null {
  return program.cycle ? cycleState(program.cycle, context.doneOf(program), context.now) : null;
}

export type DueSession = UserProgramSession & { exercises: ResolvedPrescription[] };

/** A workout of the program with this week's numbers; the very same object when there is nothing to work out. */
export function dueSession(program: UserProgram, session: UserProgramSession, context: DueContext): DueSession {
  return needsResolving(program, session) ? resolveSession(program, session, context, dueState(program, context)) : session;
}
