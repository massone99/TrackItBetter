import { StyleSheet, View } from 'react-native';
import { Label, Text } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { spacing } from '../../../shared/theme/tokens';
import { fonts } from '../../../shared/theme/typography';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';

/** Values week by week, each under the name of its week; many weeks wrap onto more lines. */
export function WeekValues({ title, weeks }: { title: string; weeks: readonly { name: string; value: string }[] }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const spoken = `${title}. ${weeks.map((week) => `${week.name}: ${week.value}`).join(', ')}`;
  return (
    <View accessible accessibilityLabel={spoken} style={styles.block}>
      <Label>{title}</Label>
      <View style={styles.weeks}>
        {weeks.map((week) => (
          <View key={week.name} style={styles.week}>
            <Text style={[styles.name, { color: palette.textMuted }]}>{week.name}</Text>
            <Text style={[styles.value, { color: palette.text }]}>{week.value}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  block: { gap: spacing.xs },
  weeks: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.md, rowGap: spacing.xs },
  week: { minWidth: 32 },
  name: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 16 },
  value: { fontFamily: fonts.monoSemibold, fontSize: 15, lineHeight: 20 },
});
