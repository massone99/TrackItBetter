import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { isTimedMetric } from '../../../domain/userProgram';
import { Label, SegmentedControl, Stepper, SwitchRow, Text } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { spacing } from '../../../shared/theme/tokens';
import { fonts } from '../../../shared/theme/typography';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';
import { AFTER_LIMITS, afterReps, afterValues, withSize, type AfterTest } from './afterTest';

/** How one or more sets are sized: "max − 4", "max − 3/4/5", "70 % of max"; on a hold every step is a tenth of it. */
const sizeText = (after: Pick<AfterTest, 'kind'>, values: readonly number[], timed: boolean, t: TFunction) => {
  const list = values.map((value) => (after.kind === 'short' && timed ? Math.min(90, value * 10) : value));
  const value = list.every((item) => item === list[0]) ? list[0] : list.join('/');
  return t(after.kind === 'percent' ? 'cycle.describe.percent' : timed ? 'cycle.describe.shortHold' : 'cycle.describe.short', { value });
};

/** "2 sets, max − 4", or that the test stands alone. */
export const afterText = (after: AfterTest, metric: string | undefined, t: TFunction): string => (after.sets === 0
  ? t('generator.afterNone')
  : t('generator.afterSets', { count: after.sets, size: sizeText(after, afterValues(after), isTimedMetric(metric), t) }));

/** What a max test gives: the numbers of every set, from the person's max or an example. */
export function AfterTestOutcome({ after, metric, max }: { after: AfterTest; metric: string | undefined; max: number | null }) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const timed = isTimedMetric(metric);
  const from = max ?? (timed ? 30 : 12);
  const unit = (value: number | string) => (timed ? t('generator.seconds', { value }) : String(value));
  const reps = afterReps(after, from, metric);
  return (
    <View style={styles.field}>
      <Label>{t(max === null ? 'generator.afterExample' : 'generator.afterYours', { max: unit(from) })}</Label>
      <Text style={[styles.sets, { color: palette.text }]}>{reps.length === 0 ? t('generator.afterOnly', { max: unit(from) }) : t('generator.afterThen', { max: unit(from), sets: unit(reps.join(' · ')) })}</Text>
    </View>
  );
}

/** The sets after a max test: how many, how far from it, all alike or one by one, and the rest between them. */
export function AfterTestEditor({ after, onChange, testRest, metric }: {
  after: AfterTest;
  onChange: (after: AfterTest) => void;
  /** Rest after the all-out set, which these sets take when they have none of their own. */
  testRest: number;
  metric: string | undefined;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const timed = isTimedMetric(metric);
  const list = after[after.kind];
  const { each } = after;
  // On a hold every step is a tenth, and ten of them would leave nothing.
  const limits = after.kind === 'short' && timed ? { min: 1, max: 9 } : AFTER_LIMITS[after.kind];
  const size = (label: string, index: number | null) => {
    const value = Math.min(limits.max, list[index ?? 0]);
    // Fewer reps short of the max is harder, so − and + follow the number that is shown.
    return <Stepper key={label} layout="row" label={label} value={value} display={after.kind === 'percent' ? t('generator.percentValue', { value }) : `− ${timed ? t('generator.percentValue', { value: value * 10 }) : value}`} step={after.kind === 'percent' ? 5 : 1} min={limits.min} max={limits.max} onChange={(next) => onChange(withSize(after, index, next))} />;
  };
  return (
    <>
      <Stepper layout="row" label={t('generator.afterCount')} value={after.sets} min={AFTER_LIMITS.sets.min} max={AFTER_LIMITS.sets.max} onChange={(sets) => onChange({ ...after, sets })} />
      {after.sets > 0 ? (
        <>
          <View style={styles.field}>
            <SegmentedControl value={after.kind} onChange={(kind) => onChange({ ...after, kind })} options={[{ value: 'short', label: t(timed ? 'generator.afterShortHold' : 'generator.afterShort') }, { value: 'percent', label: t('generator.afterPercent') }]} />
            <Label>{t(after.kind === 'percent' ? 'generator.afterPercentBody' : timed ? 'generator.afterShortHoldBody' : 'generator.afterShortBody')}</Label>
          </View>
          {after.sets > 1 ? <SwitchRow title={t('generator.afterEach')} subtitle={t(each ? 'generator.afterEachOn' : 'generator.afterEachOff')} value={each} onChange={(on) => onChange({ ...after, each: on })} /> : null}
          {each && after.sets > 1 ? Array.from({ length: after.sets }, (_, index) => size(t('generator.afterSet', { number: index + 1 }), index)) : size(t('generator.afterSize'), null)}
          <View style={styles.field}>
            <Stepper layout="row" label={t('generator.afterRest')} value={after.rest ?? testRest} step={15} min={AFTER_LIMITS.rest.min} max={AFTER_LIMITS.rest.max} editable onChange={(rest) => onChange({ ...after, rest: rest === testRest ? null : rest })} />
            {after.rest === null ? <Label>{t('generator.afterRestLike')}</Label> : null}
          </View>
        </>
      ) : null}
    </>
  );
}

const baseStyles = StyleSheet.create({
  field: { gap: spacing.xs },
  sets: { fontFamily: fonts.monoSemibold, fontSize: 15, lineHeight: 20 },
});
