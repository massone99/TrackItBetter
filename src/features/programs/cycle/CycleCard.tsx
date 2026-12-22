import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import type { CycleState, ProgramCycle } from '../../../domain/programCycle';
import { Icon } from '../../../shared/components/Icon';
import { pressable } from '../../../shared/components/pressable';
import { Card, Label, Text, tapFeedback } from '../../../shared/components/ui';
import i18n from '../../../shared/i18n';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { spacing, typeScale } from '../../../shared/theme/tokens';
import { fonts } from '../../../shared/theme/typography';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';
import { WeekStrip } from './WeekStrip';
import { weekText } from './weekText';

export const formatDay = (date: Date) => date.toLocaleDateString(i18n.language, { weekday: 'short', day: 'numeric', month: 'short' });

/** Where the program is in its progression: the week, what it asks, and when the next one starts. */
export function CycleCard({ cycle, state, onPress }: { cycle: ProgramCycle; state: CycleState; onPress: () => void }) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const week = cycle.weeks[state.week];
  const title = [t('cycle.weekOf', { week: state.week + 1, total: cycle.weeks.length }), week.kind === 'train' ? null : t(`cycle.kind.${week.kind}`), state.round > 0 ? t('cycle.round', { number: state.round + 1 }) : null].filter(Boolean).join(' · ');
  const progress = !state.weekStart
    ? t('cycle.notStarted')
    : [
      t('cycle.doneOf', { done: Math.min(state.doneThisWeek, cycle.perWeek), total: cycle.perWeek }),
      state.nextWeekOn ? t('cycle.nextWeekOn', { date: formatDay(state.nextWeekOn) }) : null,
    ].filter(Boolean).join(' · ');
  const line = weekText(cycle, state.week, t);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${t('cycle.title')}, ${title}, ${line}, ${progress}`} onPress={() => { tapFeedback(); onPress(); }} style={pressable()}>
      <Card style={styles.card}>
        <View style={styles.head}>
          <Label style={[styles.flex, { color: palette.accentStrong }]}>{title}</Label>
          <Icon name="chevron-forward" size={16} color={palette.textMuted} />
        </View>
        <WeekStrip weeks={cycle.weeks} current={state.week} />
        <View style={styles.copy}>
          <Text style={[styles.line, { color: palette.text }]}>{line}</Text>
          <Label>{progress}</Label>
        </View>
      </Card>
    </Pressable>
  );
}

const baseStyles = StyleSheet.create({
  card: { gap: spacing.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1 },
  copy: { gap: spacing.xs },
  line: { fontFamily: fonts.semibold, ...typeScale.heading },
});
