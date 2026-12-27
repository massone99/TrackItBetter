import { cleanTempo } from '../../domain/tempo';
import { readPreference, writePreference } from '../../shared/settings/preferences';

const key = (exerciseId: string) => `tempo.exercise.${exerciseId}`;

/** How this exercise is usually done: used when neither the program nor last time says a tempo. */
export const readExerciseTempo = (exerciseId: string): string | null => cleanTempo(readPreference(key(exerciseId)));

export function writeExerciseTempo(exerciseId: string, tempo: string | null): void {
  writePreference(key(exerciseId), tempo ?? '');
}
