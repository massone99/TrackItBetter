import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { suggestionsForWorkout, tempoByProgram } from '../../domain/suggestions';
import { readPreference, writePreference } from '../../shared/settings/preferences';
import { listUserPrograms } from '../programs/userPrograms';

/** The choice made in the menu of a workout, for that workout only: its id and "true" or "false". */
const KEY = 'workout.suggestions';
function readOwn(workoutId: string): boolean | null {
  const [id, value] = readPreference(KEY)?.split('|') ?? [];
  return id === workoutId && value ? value === 'true' : null;
}

/** Whether the workout being done shows progression suggestions. None show until its program is read, so they never flash. */
export function useSuggestions(workout: { id: string; name: string } | null): { on: boolean; set: (on: boolean) => void; tempoByProgram: readonly string[] } {
  const [fromProgram, setFromProgram] = useState<{ name: string; on: boolean; tempo: readonly string[] } | null>(null);
  const [own, setOwn] = useState<{ id: string; on: boolean } | null>(null);
  const [visit, setVisit] = useState(0);
  useFocusEffect(useCallback(() => setVisit((value) => value + 1), []));
  const id = workout?.id;
  const name = workout?.name;
  useEffect(() => {
    if (name === undefined) return;
    let mounted = true;
    const done = (on: boolean, tempo: readonly string[] = []) => { if (mounted) setFromProgram({ name, on, tempo }); };
    listUserPrograms().then((programs) => done(suggestionsForWorkout(programs, name), tempoByProgram(programs, name)), () => done(true));
    return () => { mounted = false; };
  }, [name, visit]);
  const chosen = id === undefined ? null : own?.id === id ? own.on : readOwn(id);
  return {
    on: chosen ?? (fromProgram?.name === name && (fromProgram?.on ?? false)),
    set: (on) => { if (id === undefined) return; writePreference(KEY, `${id}|${on}`); setOwn({ id, on }); },
    tempoByProgram: fromProgram?.name === name ? fromProgram?.tempo ?? [] : [],
  };
}
