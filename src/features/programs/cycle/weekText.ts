import type { TFunction } from 'i18next';
import { trainingWeeksBefore, type ProgramCycle } from '../../../domain/programCycle';
import { formatNumber } from '../../../shared/utils/format';

/** "3 or 4", "3, 2 or 1": the distances from the max a week goes through, each said once. */
function turnsText(turns: readonly number[], t: TFunction): string {
  const values = [...new Set(turns)].map(String);
  return values.length > 1 ? `${values.slice(0, -1).join(', ')} ${t('cycle.or')} ${values[values.length - 1]}` : values[0];
}

/**
 * What one week asks, in a line: "3 or 4 reps short of max · 15 sets a week per movement", "+2 reps". In a list of
 * weeks (`inList`) the weekly sets are said only when they change.
 */
export function weekText(cycle: ProgramCycle, index: number, t: TFunction, inList = false): string {
  const week = cycle.weeks[index];
  if (!week) return '';
  if (week.kind === 'test') return t('cycle.testLine');
  const step = trainingWeeksBefore(cycle.weeks, index);
  const added = week.kind === 'easy' ? Math.max(0, step - 1) : step;
  const { steps } = cycle;
  const grown = (key: string, by: number) => (by > 0 && added > 0 ? t(key, { value: formatNumber(by * added) }) : null);
  const parts = [
    week.retest ? t('cycle.retestLine') : null,
    week.kind === 'easy' ? t('cycle.easyLine') : null,
    week.short?.length && week.kind === 'train' ? t('cycle.shortLine', { list: turnsText(week.short, t) }) : null,
    week.weeklySets && !(inList && cycle.weeks[index - 1]?.weeklySets === week.weeklySets) ? t('cycle.weeklyLine', { value: week.weeklySets }) : null,
    week.sets ? t('cycle.setsLine', { value: week.sets }) : null,
    week.target ? t('cycle.repsLine', { value: week.target }) : null,
    week.total ? t('cycle.totalLine', { value: week.total }) : null,
    week.restSec != null ? t('cycle.restLine', { value: week.restSec }) : null,
    week.target ? null : grown('cycle.stepReps', steps.reps),
    week.sets || week.weeklySets ? null : grown('cycle.stepSets', steps.sets),
    grown('cycle.stepLoad', steps.loadKg),
    week.restSec != null ? null : grown('cycle.stepRest', steps.restSec),
    grown('cycle.stepTempo', steps.tempoSec),
    week.total ? null : grown('cycle.stepTotal', steps.total),
    steps.dripReps > 0 && week.kind === 'train' ? t('cycle.stepDrip', { value: steps.dripReps }) : null,
  ].filter((part): part is string => part !== null);
  if (inList && parts.length === 0 && week.weeklySets) return t('cycle.weeklyLine', { value: week.weeklySets });
  return parts.length > 0 ? parts.join(' · ') : t('cycle.planned');
}
