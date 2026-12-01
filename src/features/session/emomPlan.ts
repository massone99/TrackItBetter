import { parseEmomPlan, type EmomPlan } from '../../domain/emom';
import { readPreference, writePreference } from '../../shared/settings/preferences';
import { cancelEmomNotifications } from './restNotifications';

/** Where a workout's EMOM plan is kept on the device. */
export const emomPlanKey = (workoutId: string) => `workout.emom.${workoutId}`;

export function readEmomPlan(workoutId: string): EmomPlan | null {
  const plan = parseEmomPlan(readPreference(emomPlanKey(workoutId)));
  return plan?.workoutId === workoutId ? plan : null;
}

/** Forgets the EMOM of a workout, e.g. when the workout is discarded. */
export function clearEmomPlan(workoutId: string): void {
  writePreference(emomPlanKey(workoutId), '');
  void cancelEmomNotifications().catch(() => undefined);
}

export interface EmomConfig {
  rounds: number;
  intervalSec: number;
  target: number;
}

const emomConfigKey = (exerciseId: string, field: 'reps' | 'durationSec') => `exercise.emom.${field}.${exerciseId}`;

export function readEmomConfig(exerciseId: string, field: 'reps' | 'durationSec'): Partial<EmomConfig> {
  try {
    const raw = readPreference(emomConfigKey(exerciseId, field));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Partial<EmomConfig> = {};
    if (typeof parsed.rounds === 'number' && Number.isInteger(parsed.rounds) && parsed.rounds >= 1 && parsed.rounds <= 60) out.rounds = parsed.rounds;
    if (typeof parsed.intervalSec === 'number' && Number.isInteger(parsed.intervalSec) && parsed.intervalSec >= 15 && parsed.intervalSec <= 300) out.intervalSec = parsed.intervalSec;
    if (typeof parsed.target === 'number' && Number.isInteger(parsed.target) && parsed.target >= 1 && parsed.target <= 300) out.target = parsed.target;
    return out;
  } catch {
    return {};
  }
}

export function writeEmomConfig(exerciseId: string, field: 'reps' | 'durationSec', config: EmomConfig): void {
  writePreference(emomConfigKey(exerciseId, field), JSON.stringify(config));
}
