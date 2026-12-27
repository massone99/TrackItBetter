import { useCallback, useEffect, useState } from 'react';
import { findPrescribedWorkout, type PrescribedMatch } from '../../../domain/prescriptionSync';
import { listUserPrograms } from '../userPrograms';

/** The prescribed workout a workout comes from; `reload` after its program changed. */
export function usePrescribed(workoutName: string | undefined): { match: PrescribedMatch | null; reload: () => void } {
  const [found, setFound] = useState<{ name: string; match: PrescribedMatch | null } | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (workoutName === undefined) return;
    let mounted = true;
    listUserPrograms().then((programs) => { if (mounted) setFound({ name: workoutName, match: findPrescribedWorkout(programs, workoutName) }); }, () => undefined);
    return () => { mounted = false; };
  }, [workoutName, round]);
  return { match: found?.name === workoutName ? found?.match ?? null : null, reload: useCallback(() => setRound((value) => value + 1), []) };
}

/** Whether the program has the exercise somewhere, so there is something to replace. */
export const inProgram = (match: PrescribedMatch | null, exerciseId: string): match is PrescribedMatch => Boolean(match?.program.sessions.some((session) => session.exercises.some((exercise) => exercise.exerciseId === exerciseId)));
