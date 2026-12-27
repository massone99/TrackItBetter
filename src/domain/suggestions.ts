import { findPrescribedWorkout } from './prescriptionSync';
import type { UserProgram, UserProgramSession } from './userProgram';

/** Whether a prescribed workout shows progression suggestions: its own choice, else its program's, else yes. */
export const suggestionsOn = (program: Pick<UserProgram, 'suggestions'> | null | undefined, session?: Pick<UserProgramSession, 'suggestions'> | null): boolean => session?.suggestions ?? program?.suggestions ?? true;

/** What to store for a workout: nothing when it does as its program, so it keeps following it. */
export const suggestionsChoice = (program: Pick<UserProgram, 'suggestions'>, on: boolean): boolean | null => (on === suggestionsOn(program) ? null : on);

/** The same for a workout being done, found by its name; one made outside any program shows them. */
export function suggestionsForWorkout(programs: readonly UserProgram[], workoutName: string): boolean {
  const match = findPrescribedWorkout(programs, workoutName);
  return suggestionsOn(match?.program, match?.session);
}

/** Exercises whose tempo the program's weekly progression already moves on: no other step is suggested for them. */
export function tempoByProgram(programs: readonly UserProgram[], workoutName: string): string[] {
  const match = findPrescribedWorkout(programs, workoutName);
  return match?.program.cycle?.steps.tempoSec ? match.session.exercises.filter((exercise) => exercise.tempo).map((exercise) => exercise.exerciseId) : [];
}
