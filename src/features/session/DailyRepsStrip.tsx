import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { ActionButton, Icon, Label, ProgressMeter, Text } from '../../shared/components/ui';
import { formatNumber } from '../../shared/utils/format';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { radii, spacing } from '../../shared/theme/tokens';
import { fonts } from '../../shared/theme/typography';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import type { DailyRepsProgress } from './dailyReps';

/** The muscle group of a target; an imported program may use a word of its own. */
const groupName = (mark: string, t: TFunction) => (['push', 'pull', 'legs'].includes(mark) ? t(`generator.groups.${mark}`) : mark);

export interface DailyRepsView extends DailyRepsProgress { mark: string }

/** On the card of an exercise: how far its group is towards the reps of the day, and one more set when they fall short. */
export function DailyRepsStrip({ view, addReps, onAdd }: { view: DailyRepsView; /** Reps of the set that can be added. */ addReps: number; onAdd: () => void }) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const { done, target, left, reached, open } = view;
  const amount = `${formatNumber(done)} / ${target}`;
  return (
    <View style={[styles.card, { backgroundColor: reached ? palette.successSoft : palette.surface, borderColor: reached ? palette.success : palette.border }]}>
      <View style={styles.row}>
        <Text style={[styles.name, { color: palette.text }]}>{t('dailyReps.live', { group: groupName(view.mark, t) })}</Text>
        <Text style={[styles.amount, { color: reached ? palette.success : palette.text }]}>{amount}</Text>
      </View>
      <ProgressMeter value={done} total={target} label={t('dailyReps.liveSpoken', { group: groupName(view.mark, t), done: formatNumber(done), target })} tone={reached ? 'success' : 'accent'} />
      {reached ? <Label>{t(open > 0 ? 'dailyReps.reachedOpen' : 'dailyReps.reached')}</Label> : open > 0 ? <Label>{t('dailyReps.left', { count: left })}</Label> : null}
      {!reached && open === 0 ? <ActionButton compact secondary icon="add" label={t('dailyReps.addSet', { count: addReps })} onPress={onAdd} /> : null}
    </View>
  );
}

/** Every group of the workout in one line each, over the list of exercises. */
export function DailyRepsOverview({ views }: { views: readonly DailyRepsView[] }) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  if (views.length === 0) return null;
  return (
    <View style={styles.chips}>
      {views.map(({ mark, done, target, reached }) => (
        <View key={mark} accessible accessibilityLabel={t('dailyReps.liveSpoken', { group: groupName(mark, t), done: formatNumber(done), target })}
          style={[styles.chip, { backgroundColor: reached ? palette.successSoft : palette.surfaceMuted, borderColor: reached ? palette.success : palette.border }]}>
          {reached ? <Icon name="checkmark-circle" size={14} color={palette.success} /> : <Icon name="flag-outline" size={14} color={palette.textMuted} />}
          <Text style={[styles.chipText, { color: reached ? palette.success : palette.text }]}>{`${groupName(mark, t)} ${formatNumber(done)} / ${target}`}</Text>
        </View>
      ))}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  card: { gap: spacing.sm, borderWidth: 1, borderRadius: radii.control, padding: spacing.md, marginTop: spacing.xs },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', columnGap: spacing.md },
  name: { flexGrow: 1, flexShrink: 1, flexBasis: 140, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20 },
  amount: { fontFamily: fonts.monoSemibold, fontSize: 16, lineHeight: 20 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, maxWidth: '100%', borderRadius: radii.control, borderWidth: 1, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, minHeight: 28 },
  chipText: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18 },
});
