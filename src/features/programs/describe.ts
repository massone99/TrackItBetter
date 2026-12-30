import type { TFunction } from 'i18next';
import { formatRpe } from '../../domain/rpe';
import { sizeOfSet, type MaxSize } from '../../domain/maxSizing';
import { hasTempo } from '../../domain/progressionMethods';
import type { ResolvedPrescription } from '../../domain/programCycle';
import { isLoadMetric, isTimedMetric, type UserProgramExercise } from '../../domain/userProgram';
import { formatNumber } from '../../shared/utils/format';

/** "8", or "7 · 8 · 9" for per-set targets; null without any target. */
export function rpeTargetText(prescription: Pick<UserProgramExercise, 'rpe' | 'rpePerSet'>): string | null {
  if (prescription.rpePerSet?.some((value) => value !== null)) return prescription.rpePerSet.map((value) => (value === null ? '–' : formatRpe(value))).join(' · ');
  return prescription.rpe != null ? formatRpe(prescription.rpe) : null;
}

/** Equal neighbours said once: "3 × 8", or "10 · 10 · 7" when the sets differ. */
function joinSets(values: readonly string[]): string {
  return values.every((value) => value === values[0]) ? `${values.length} × ${values[0]}` : values.join(' · ');
}

function sizeText(size: MaxSize, timed: boolean, t: TFunction): string {
  if (size.kind === 'max') return t('cycle.describe.max');
  if (size.kind === 'percent') return t('cycle.describe.percent', { value: formatNumber(size.percent) });
  return timed ? t('cycle.describe.shortHold', { value: size.by * 10 }) : t('cycle.describe.short', { value: size.by });
}

/**
 * The sets of an exercise in a few characters: "3 × 8", "10 · 10 · 7", "5 × 70 % of max", "3 × 1-2-3".
 * Resolved prescriptions (this week's numbers) show reps; the ones as written show how they are sized.
 */
export function setsText(prescription: ResolvedPrescription, metric: string | undefined, t: TFunction): string {
  const timed = isTimedMetric(metric);
  const valueText = (value: number | null) => (value === null ? '–' : timed ? t('userProgram.secondsValue', { value }) : metric === 'distance' ? t('userProgram.metersValue', { value }) : String(value));
  const { sets, target, cluster, fromMax, sizedFrom, setTargets, perSet } = prescription;
  if (prescription.totalTarget != null) return t('cycle.describe.total', { value: valueText(prescription.totalTarget) });
  if (cluster) return `${sets} × ${cluster.miniSets?.length ? cluster.miniSets.join('-') : t('cycle.describe.ladder')}`;
  if (!sizedFrom && perSet?.some((plan) => plan.test)) {
    const after = perSet.flatMap((plan, index) => (plan.test ? [] : [setTargets?.[index] ?? null]));
    if (after.length === 0) return t('cycle.describe.test');
    return `${t('cycle.describe.test')} + ${after.some((value) => value === null) ? joinSets(perSet.flatMap((plan, index) => (plan.test ? [] : [sizeText(sizeOfSet(prescription, index)!, timed, t)]))) : joinSets(after.map(valueText))}`;
  }
  if (prescription.test) return sets === 1 ? t('cycle.describe.test') : `${sets} × ${t('cycle.describe.max')}`;
  if (setTargets) return joinSets(setTargets.map(valueText));
  if (fromMax && !sizedFrom) return joinSets(Array.from({ length: sets }, (_, index) => sizeText(sizeOfSet(prescription, index)!, timed, t)));
  if (perSet && !sizedFrom) return joinSets(perSet.map((plan) => valueText(plan.value)));
  return target === null ? t('userProgram.setsOnly', { count: sets }) : `${sets} × ${valueText(target)}`;
}

/** The loads of a set-by-set plan: "40 · 60 · 80 kg" once known, "50 · 75 · 100 %" before. */
function loadText(prescription: ResolvedPrescription, t: TFunction): string {
  const planned = prescription.setLoads?.every((load) => load !== null) ? prescription.setLoads.map((load) => formatNumber(load!)).join(' · ') : null;
  if (planned) return t('userProgram.kgValue', { value: planned });
  const shares = prescription.perSet?.some((plan) => plan.loadPct != null) ? `${prescription.perSet.map((plan) => formatNumber(plan.loadPct ?? 100)).join(' · ')} %` : null;
  const load = prescription.loadKg == null ? t('userProgram.loadAuto') : t('userProgram.kgValue', { value: formatNumber(prescription.loadKg) });
  return shares ? `${load} (${shares})` : load;
}

/** One-line prescription such as "3 × 8 @ RPE 8 · 20 kg · rest 90 s". */
export function describePrescription(prescription: ResolvedPrescription, metric: string | undefined, t: TFunction): string {
  const rpe = rpeTargetText(prescription);
  const sets = setsText(prescription, metric, t);
  const parts = [rpe ? `${sets} @ ${t('logger.rpeTag', { value: rpe })}` : sets];
  if (prescription.tempo && hasTempo(metric)) parts.push(t('tempo.value', { value: prescription.tempo }));
  if (isLoadMetric(metric)) parts.push(loadText(prescription, t));
  if (prescription.daily) parts.push(t('dailyReps.describe', { value: prescription.daily.target }));
  if (prescription.everySec) parts.push(t('cycle.describe.every', { value: prescription.everySec }));
  else if (prescription.restSeconds != null && prescription.restSeconds > 0 && (!prescription.test || (prescription.perSet?.length ?? 0) > 1)) parts.push(t('userProgram.restShort', { value: prescription.restSeconds }));
  return parts.join(' · ');
}
