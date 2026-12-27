/** An exercise just created for a program workout, waiting for the program builder to add it. */
export interface PendingProgramExercise {
  sessionId: string;
  exerciseId: string;
  metric: string;
  /** Set when the exercise replaces this prescription of the workout instead of being added. */
  replaceId?: string;
}

let pending: PendingProgramExercise | null = null;

export function setPendingExercise(value: PendingProgramExercise): void {
  pending = value;
}

/** Returns the waiting exercise and clears it, so a later visit to the builder does not add it again. With `sessionId`, only one meant for it. */
export function takePendingExercise(sessionId?: string): PendingProgramExercise | null {
  if (sessionId !== undefined && pending?.sessionId !== sessionId) return null;
  const value = pending;
  pending = null;
  return value;
}
