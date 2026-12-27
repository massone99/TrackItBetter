import type { TFunction } from 'i18next';
import type { DailyGoal, DailyGoalMeasure } from '../../domain/dailyGoals';
import { movementTagLabel } from '../exercises/ClassificationChoices';
import { formatClock } from '../../shared/utils/format';

/** What a goal counts, in words: "Push", "Vertical pull", "Hip flexion". */
export function goalKeyLabel(goal: Pick<DailyGoal, 'scope' | 'key'> & { mobilityMode?: DailyGoal['mobilityMode']; label?: string }, t: TFunction): string {
  // An exercise goal carries the exercise's name; without one the exercise is gone.
  if (goal.scope === 'exercise') return goal.label ?? t('dailyGoals.exerciseGone');
  if (goal.scope === 'all') return t('dailyGoals.scope.all');
  if (goal.scope === 'category') return t(`library.category.${goal.key}`, { defaultValue: goal.key });
  if (goal.scope === 'group') return t(`movement.groups.${goal.key}`, { defaultValue: goal.key });
  const tag = movementTagLabel(goal.key, (key, options) => t(key, options));
  // "Hip flexion · Active": the same tag counted apart for active or passive mobility.
  return goal.mobilityMode ? `${tag} · ${t(`customExercise.mobilityMode.${goal.mobilityMode}`)}` : tag;
}

/** An amount in the goal's measure: 1:30 for time, 30 for reps, 5 for hard sets. */
export function goalAmount(measure: DailyGoalMeasure, value: number): string {
  return measure === 'minutes' ? formatClock(value) : String(Math.round(value));
}

/** The same with its unit: "1:30", "30 reps", "5 hard sets". */
export function goalAmountUnit(measure: DailyGoalMeasure, value: number, t: TFunction): string {
  if (measure === 'hardSets') return t('dailyGoals.hardSetsAmount', { count: Math.round(value) });
  return measure === 'reps' ? `${goalAmount(measure, value)} ${t('dailyGoals.repsUnit')}` : goalAmount(measure, value);
}

/** What is left: "0:25 to go", "1 hard set to go". */
export function goalRemaining(measure: DailyGoalMeasure, value: number, t: TFunction): string {
  return measure === 'hardSets' ? t('dailyGoals.remainingHardSets', { count: Math.round(value) }) : t('dailyGoals.remaining', { amount: goalAmountUnit(measure, value, t) });
}
