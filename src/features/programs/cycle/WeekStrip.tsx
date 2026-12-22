import { StyleSheet, View } from 'react-native';
import type { CycleWeek } from '../../../domain/programCycle';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { radii } from '../../../shared/theme/tokens';

/**
 * The weeks as a row of bars, like a training log at a glance: full bars train, short ones are easy, open ones
 * test. Weeks behind are filled, this one is in the accent colour. Decoration: the text beside it says the same.
 */
export function WeekStrip({ weeks, current, onHero = false }: { weeks: readonly CycleWeek[]; current: number; /** On the coloured card of Today. */ onHero?: boolean }) {
  const { palette } = useTheme();
  const ahead = onHero ? palette.heroOverlay : palette.border;
  const behind = onHero ? palette.heroTextMuted : palette.textMuted;
  const now = onHero ? palette.heroText : palette.accentStrong;
  return (
    <View style={styles.row} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {weeks.map((week, index) => {
        const color = index === current ? now : index < current ? behind : ahead;
        return (
          <View key={index} style={styles.cell}>
            <View style={[styles.bar, week.kind === 'easy' && styles.easy, week.kind === 'test' ? { borderWidth: 2, borderColor: color } : { backgroundColor: color }]} />
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 16 },
  cell: { flex: 1, height: 16, justifyContent: 'flex-end' },
  bar: { height: 16, borderRadius: radii.small },
  easy: { height: 8 },
});
