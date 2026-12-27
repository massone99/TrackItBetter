import type { TFunction } from 'i18next';
import type { EstablishedMax } from '../../domain/maxSizing';
import type { RetestRule, RetestState, RetestWhen } from '../../domain/retest';
import { isTimedMetric } from '../../domain/userProgram';
import i18n from '../../shared/i18n';
import { formatNumber } from '../../shared/utils/format';

const DAY = 86_400_000;
const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

/** "45 s · 10 kg" or "12". */
export function maxText(max: Pick<EstablishedMax, 'value' | 'loadKg'>, metric: string, t: TFunction): string {
  const value = isTimedMetric(metric) ? t('userProgram.secondsValue', { value: max.value }) : t('retests.reps', { count: max.value });
  return max.loadKg ? `${value} · ${t('userProgram.kgValue', { value: formatNumber(max.loadKg) })}` : value;
}

export const whenText = (when: RetestWhen, t: TFunction): string => (when.kind === 'every' ? t('retests.every', { count: when.weeks }) : t('retests.once'));

/** "Sunday 17 January", with the year when it is another one. */
export const dayText = (day: Date, now: Date, weekday: 'long' | 'short' = 'long'): string => day.toLocaleDateString(i18n.language, {
  weekday, day: 'numeric', month: weekday, ...(day.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
});

export const timeText = (hour: number, minute: number): string => new Date(2000, 0, 1, hour, minute).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' });

/** How long before `now` a max was set: days up to two weeks, then weeks. */
export function ageText(at: string, now: Date, t: TFunction): string {
  const days = Math.max(0, Math.round((startOfDay(now).getTime() - startOfDay(new Date(at)).getTime()) / DAY));
  if (days === 0) return t('retests.ageToday');
  return days < 14 ? t('retests.ageDays', { count: days }) : t('retests.ageWeeks', { count: Math.floor(days / 7) });
}

/** "Last max 45 s, 3 weeks ago", or that there is none yet. */
export const lastMaxText = (max: EstablishedMax | null, metric: string, now: Date, t: TFunction): string => (max ? t('retests.last', { value: maxText(max, metric, t), age: ageText(max.at, now, t) }) : t('retests.noMax'));

/** One line for a list: the rule and the day of the next test. */
export function ruleLine({ rule, state, paused }: { rule: RetestRule; state: RetestState; paused: 'program' | 'exercise' | null }, now: Date, t: TFunction): string {
  const next = paused ? t(`retests.paused.${paused}`) : state.isDue ? t('retests.dueNow') : t('retests.next', { date: dayText(state.day, now, 'short') });
  return `${whenText(rule.when, t)} · ${next}`;
}
