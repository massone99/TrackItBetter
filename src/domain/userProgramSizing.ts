import { parseDailyReps } from './dailyReps';
import { isMaxSize, type SetPlan } from './maxSizing';
import { cleanTempo } from './tempo';
import type { NewTest, UserProgramExercise } from './userProgram';

function cleanPlan(value: unknown): SetPlan[] {
  if (!value || typeof value !== 'object') return [];
  const plan = value as Partial<SetPlan>;
  const amount = typeof plan.value === 'number' && Number.isFinite(plan.value) && plan.value >= 0 ? plan.value : null;
  const share = typeof plan.loadPct === 'number' && Number.isFinite(plan.loadPct) && plan.loadPct > 0 && plan.loadPct <= 150 ? plan.loadPct : null;
  const rest = typeof plan.restSec === 'number' && Number.isInteger(plan.restSec) && plan.restSec >= 0 && plan.restSec <= 3600 ? plan.restSec : null;
  return [{ value: amount, ...(share !== null ? { loadPct: share } : {}), ...(plan.test === true ? { test: true, ...(plan.always === true ? { always: true } : {}) } : {}), ...(rest !== null ? { restSec: rest } : {}) }];
}

function cleanNewTest(value: unknown): NewTest | null {
  const test = value as Partial<NewTest> | null | undefined;
  if (typeof test?.since !== 'string' || !Number.isFinite(Date.parse(test.since))) return null;
  const { sets } = test;
  const plans = Array.isArray(sets?.perSet) ? sets.perSet.flatMap(cleanPlan).slice(0, 20) : [];
  if (!isMaxSize(sets?.fromMax)) return { since: test.since };
  const rest = typeof sets.restSeconds === 'number' && Number.isInteger(sets.restSeconds) && sets.restSeconds >= 0 ? sets.restSeconds : null;
  return { since: test.since, sets: { sets: plans.length || 1, fromMax: sets.fromMax, perSet: plans.length > 0 ? plans : null, restSeconds: rest } };
}

/** Drops the parts of a prescription's sizing that make no sense and keeps the rest of it; `sets` follows a set-by-set plan. */
export function cleanSizing(exercise: UserProgramExercise): UserProgramExercise {
  const { fromMax, perSet, everySec, superset, tempo, newTest, dailyReps, ...rest } = exercise;
  const daily = parseDailyReps(dailyReps);
  const waiting = cleanNewTest(newTest);
  const plans = Array.isArray(perSet) ? perSet.flatMap(cleanPlan).slice(0, 20) : [];
  // Fixed reps of zero are not a set; a distance of zero from the max is the max itself.
  const usable = plans.length > 0 && (isMaxSize(fromMax) || plans.every((plan) => plan.value === null || plan.value > 0));
  return {
    ...rest,
    // Null is a choice (no tempo); anything unreadable is not.
    ...(tempo === null ? { tempo } : cleanTempo(tempo) ? { tempo: cleanTempo(tempo) } : {}),
    ...(isMaxSize(fromMax) ? { fromMax } : {}),
    ...(usable ? { perSet: plans, sets: plans.length } : {}),
    ...(typeof everySec === 'number' && Number.isInteger(everySec) && everySec >= 15 && everySec <= 300 ? { everySec } : {}),
    ...(typeof superset === 'string' && superset.trim() ? { superset: superset.trim().slice(0, 20) } : {}),
    ...(waiting ? { newTest: waiting } : {}),
    ...(daily ? { dailyReps: daily } : {}),
  };
}
