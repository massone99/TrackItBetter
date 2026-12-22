import { cycleState, needsResolving, resolveSession, type CycleState, type ResolveContext, type ResolvedPrescription } from '../../domain/programCycle';
import type { UserProgram, UserProgramSession } from '../../domain/userProgram';

export interface DueContext extends ResolveContext {
  /** Finished workouts of a program since its progression started. */
  doneOf: (program: UserProgram) => Date[];
  now: Date;
}

export function dueState(program: UserProgram, context: DueContext): CycleState | null {
  return program.cycle ? cycleState(program.cycle, context.doneOf(program), context.now) : null;
}

export type DueSession = UserProgramSession & { exercises: ResolvedPrescription[] };

/** A workout of the program with this week's numbers; the very same object when there is nothing to work out. */
export function dueSession(program: UserProgram, session: UserProgramSession, context: DueContext): DueSession {
  return needsResolving(program, session) ? resolveSession(program, session, context, dueState(program, context)) : session;
}
