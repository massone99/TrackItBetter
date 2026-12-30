import { useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { DAILY_LIMITS, DAILY_STEP, MANY_SETS } from '../../../domain/dailyReps';
import type { EstablishedMax } from '../../../domain/maxSizing';
import { ActionButton, Body, Label, ListGroup, SegmentedControl, Stepper, SwitchRow, Text } from '../../../shared/components/ui';
import { Unfold } from '../../../shared/components/Unfold';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { spacing } from '../../../shared/theme/tokens';
import { fonts } from '../../../shared/theme/typography';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';
import { bringsExercise, dailyRaise, dailyWeeks, firstTrainingWeek, GROUPS, planWeeks, weekTotals, type DailyTotal, type Group, type KBogesSettings } from './kboges';

type Library = ReadonlyMap<string, { name: string; metric: string }>;
type Maxes = ReadonlyMap<string, EstablishedMax>;

const readers = (library: Library, maxes: Maxes) => ({
  metricOf: (reference: string) => library.get(reference)?.metric ?? bringsExercise(reference)?.metric,
  maxOf: (reference: string) => maxes.get(reference)?.value,
});
const listed = (values: readonly number[]) => { const [low, high] = [Math.min(...values), Math.max(...values)]; return low === high ? String(low) : `${low}–${high}`; };
/** "5 × 8", or "12 · 12 · 12 · 4" with a remainder set. */
export const dailySets = (values: readonly number[]) => (values.every((value) => value === values[0]) ? `${values.length} × ${values[0]}` : values.join(' · ')).replace(/ /g, '\u00A0');

/** "Push 75 · Pull 40": the daily targets in use; null when there are none. */
export function dailySummary(settings: KBogesSettings, library: Library, maxes: Maxes, t: TFunction): string | null {
  const { metricOf, maxOf } = readers(library, maxes);
  const parts = GROUPS.filter((group) => settings.dailyReps[group].on).map((group) => {
    const targets = settings.dailyReps[group].target ?? dailyWeeks(settings, group, maxOf, metricOf).weeks.flatMap((week) => (week ? [week.target] : []));
    const value = typeof targets === 'number' ? String(targets) : targets.length > 0 ? listed(targets) : t('dailyReps.fromMaxes');
    return t('generator.groupValue', { group: t(`generator.groups.${group}`), value });
  });
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** Daily rep target of each group: on or off, worked out or chosen, and what a week of it looks like. */
export function KBogesDailyReps({ settings, onChange, library, maxes, startWeek = 0, edited = false }: {
  settings: KBogesSettings;
  onChange: (settings: KBogesSettings) => void;
  library: Library;
  maxes: Maxes;
  /** Training week shown first, from zero. */
  startWeek?: number;
  /** Some workouts were changed by hand, so their sets can differ from the ones shown. */
  edited?: boolean;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const [picked, setPicked] = useState(startWeek);
  const week = Math.max(0, Math.min(picked, settings.weeks - 1));
  const firstWeek = firstTrainingWeek(settings);
  const { metricOf, maxOf } = readers(library, maxes);
  const nameOf = (reference: string) => library.get(reference)?.name ?? bringsExercise(reference)?.name ?? t('userProgram.exerciseMissing');
  const totals = planWeeks(settings).map((item) => weekTotals(item).groups);
  const used = GROUPS.filter((group) => totals.some((total) => total[group] > 0));
  const set = (group: Group, change: Partial<DailyTotal>) => onChange({ ...settings, dailyReps: { ...settings.dailyReps, [group]: { ...settings.dailyReps[group], ...change } } });

  /** What the maxes give for the week on screen; null while one is missing. */
  const suggestedFor = (group: Group) => {
    const own = dailyWeeks({ ...settings, dailyReps: { ...settings.dailyReps, [group]: { on: true, target: null } } }, group, maxOf, metricOf);
    return own.missing.length > 0 ? null : own.weeks[week]?.target ?? own.weeks.find((item) => item !== null)?.target ?? null;
  };
  // The number is worked out once and kept: the method adds reps only when the sets become too few.
  const turn = (group: Group, on: boolean) => set(group, { on, ...(on && settings.dailyReps[group].target === null ? { target: suggestedFor(group) } : {}) });

  const details = (group: Group) => {
    const { target } = settings.dailyReps[group];
    const { weeks, missing } = dailyWeeks(settings, group, maxOf, metricOf);
    const suggested = suggestedFor(group);
    const shown = weeks[week];
    const many = weeks.some((item) => item?.days.some(({ items }) => items.some(({ values }) => values.length > MANY_SETS)));
    const raise = dailyRaise(settings, group, maxOf, metricOf);
    return (
      <Unfold style={styles.group}>
        <SegmentedControl<'auto' | 'own'>
          value={target === null ? 'auto' : 'own'}
          onChange={(mode) => set(group, { target: mode === 'auto' ? null : target ?? suggested ?? 40 })}
          options={[{ value: 'own', label: t('dailyReps.own') }, { value: 'auto', label: t('dailyReps.auto') }]}
        />
        {target === null
          ? <Label>{t('dailyReps.autoBody')}</Label>
          : <Stepper layout="row" label={t('dailyReps.perWorkout')} spokenLabel={`${t(`generator.groups.${group}`)}, ${t('dailyReps.perWorkout')}`} value={target} step={DAILY_STEP} min={DAILY_LIMITS.min} max={DAILY_LIMITS.max} editable onChange={(value) => set(group, { target: Math.round(value) })} />}
        {missing.length > 0 ? <Label style={{ color: palette.warning }}>{t('dailyReps.missing', { names: missing.map(nameOf).join(', ') })}</Label> : null}
        {shown ? (
          <View style={styles.week}>
            <Text style={[styles.target, { color: palette.text }]}>{t('dailyReps.target', { count: shown.target })}</Text>
            {shown.days.map(({ day, items }) => (
              <View key={day} style={styles.day}>
                <Text style={[styles.dayName, { color: palette.textMuted }]}>{t('generator.day', { number: day + 1 })}</Text>
                <View style={styles.items}>
                  {items.map(({ letter, values }, index) => (
                    <View key={index} style={styles.item}>
                      <Text style={[styles.name, { color: palette.text }]}>{nameOf(settings.exercises[group][letter].exercise)}</Text>
                      <Text style={[styles.sets, { color: palette.text }]}>{dailySets(values)}</Text>
                    </View>
                  ))}
                </View>
              </View>
            ))}
            <Label>{t('dailyReps.volume', { hard: shown.hard, planned: shown.planned })}</Label>
          </View>
        ) : null}
        {many ? <Label style={{ color: palette.warning }}>{t('dailyReps.many')}</Label> : null}
        {raise !== null ? (
          <View style={styles.week}>
            <Label style={{ color: palette.warning }}>{t('dailyReps.raiseBody')}</Label>
            <ActionButton compact secondary label={t('dailyReps.raise', { value: raise })} onPress={() => set(group, { target: raise })} />
          </View>
        ) : target !== null && missing.length === 0 ? <Label>{t('dailyReps.hold')}</Label> : null}
      </Unfold>
    );
  };

  const anyOn = used.some((group) => settings.dailyReps[group].on);
  return (
    <>
      <Body>{t('dailyReps.body')}</Body>
      {anyOn && settings.weeks > 1 ? <SegmentedControl value={String(week)} onChange={(value) => setPicked(Number(value))} options={Array.from({ length: settings.weeks }, (_, index) => ({ value: String(index), label: t('generator.week', { number: index + firstWeek }) }))} /> : null}
      {used.map((group) => {
        const { on } = settings.dailyReps[group];
        return (
          <View key={group} style={styles.group}>
            <ListGroup>
              <SwitchRow title={t(`generator.groups.${group}`)} subtitle={on ? undefined : t('dailyReps.off', { value: listed(totals.map((total) => total[group])) })} value={on} onChange={(next) => turn(group, next)} />
            </ListGroup>
            {on ? details(group) : null}
          </View>
        );
      })}
      {edited ? <Label>{t('dailyReps.edited')}</Label> : null}
      <Label>{t('dailyReps.scope')}</Label>
    </>
  );
}

const baseStyles = StyleSheet.create({
  group: { gap: spacing.sm },
  week: { gap: spacing.sm },
  target: { fontFamily: fonts.display, fontSize: 24, lineHeight: 28, textTransform: 'uppercase' },
  day: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.md, rowGap: spacing.xs },
  dayName: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 20, minWidth: 96 },
  items: { flexGrow: 1, flexShrink: 1, flexBasis: 180, gap: spacing.xs },
  item: { gap: 0 },
  name: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20 },
  sets: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 18 },
});
