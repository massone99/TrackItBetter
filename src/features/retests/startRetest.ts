import type { EstablishedMax } from '../../domain/maxSizing';
import { startPrescribedWorkout } from '../programs/startUserSession';

/** Starts a workout with one all-out set of the exercise; ending it saves the new max, like any max test. */
export function startRetest(item: { rule: { exerciseId: string }; max: EstablishedMax | null }, workoutName: string): Promise<string> {
  return startPrescribedWorkout(workoutName, [{
    id: 'retest',
    exerciseId: item.rule.exerciseId,
    sets: 1,
    // The old max is the number to beat, with the load it was done with.
    target: item.max?.value ?? null,
    loadKg: item.max?.loadKg ?? null,
    fromMax: { kind: 'max' },
    test: true,
  }], null, true);
}
