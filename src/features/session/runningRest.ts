import { readPreference, writePreference } from '../../shared/settings/preferences';

export type RunningRest = { endsAt: number; setId: string | null; startedAt: number; total: number };

const REST_KEY = 'workout.runningRest';

/**
 * The running rest of the workout in progress. Kept on the device, not only in memory: Android can close the app
 * during a long rest, and the countdown (and the rest really taken) must still be there when it reopens.
 */
let cached: { workoutId: string; rest: RunningRest } | null | undefined;

function load(): { workoutId: string; rest: RunningRest } | null {
  if (cached !== undefined) return cached;
  cached = null;
  try {
    const value = JSON.parse(readPreference(REST_KEY) || 'null') as { workoutId?: unknown; rest?: Partial<RunningRest> } | null;
    const rest = value?.rest;
    if (value && typeof value.workoutId === 'string' && rest && [rest.endsAt, rest.startedAt, rest.total].every((item) => Number.isFinite(item))
      && (rest.setId === null || typeof rest.setId === 'string')) {
      cached = { workoutId: value.workoutId, rest: rest as RunningRest };
    }
  } catch {
    cached = null;
  }
  return cached;
}

export const runningRests = {
  get(workoutId: string): RunningRest | undefined {
    const current = load();
    return current?.workoutId === workoutId ? current.rest : undefined;
  },
  set(workoutId: string, rest: RunningRest): void {
    cached = { workoutId, rest };
    writePreference(REST_KEY, JSON.stringify(cached));
  },
  delete(workoutId: string): void {
    if (load()?.workoutId !== workoutId) return;
    cached = null;
    writePreference(REST_KEY, '');
  },
};

/** Forgets the copy in memory, as a restart of the app does. For tests. */
export function forgetRunningRestForTest(): void {
  cached = undefined;
}
