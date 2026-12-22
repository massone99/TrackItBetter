import i18n from '../../shared/i18n';
import type { ResolvedPrescription } from '../../domain/programCycle';
import { isTimedMetric } from '../../domain/userProgram';

/** The exercise note of a workout: what the sets are measured against, then the program's own note. */
export function planNote(prescription: ResolvedPrescription, metric: string): string | null {
  const own = prescription.note?.trim() || null;
  const timed = isTimedMetric(metric);
  const after = prescription.test ? prescription.perSet?.filter((plan) => !plan.test && plan.value !== null) ?? [] : [];
  const line = prescription.test
    ? [i18n.t(timed ? 'cycle.noteTestHold' : 'cycle.noteTest'), prescription.target ? i18n.t('cycle.toBeat', { value: timed ? i18n.t('userProgram.secondsValue', { value: prescription.target }) : prescription.target }) : null, after.length > 0 ? i18n.t('cycle.noteThen', { count: after.length }) : null].filter(Boolean).join(' ')
    : prescription.cluster?.ladder === 'max' ? i18n.t('cycle.noteLadder')
    : prescription.everySec ? i18n.t('cycle.noteEmom', { seconds: prescription.everySec })
    : prescription.sizedFrom?.size.kind === 'short' && !timed ? i18n.t('cycle.noteShort', { reps: prescription.sizedFrom.size.by, max: prescription.sizedFrom.max })
    : null;
  return [line, own].filter(Boolean).join('\n') || null;
}
