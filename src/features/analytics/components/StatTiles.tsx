import type { PropsWithChildren } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { fonts } from '../../../shared/theme/typography';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';
import { radii } from '../../../shared/theme/tokens';

/** A bordered row of big numbers with their labels: the estimates, records and week figures of an exercise, and the estimator. */
export function StatRow({ children, flat = false }: PropsWithChildren<{ /** Inside a card, which already has the border. */ flat?: boolean }>) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  return <View style={[styles.row, flat ? styles.flat : { backgroundColor: palette.surface, borderColor: palette.border }]}>{children}</View>;
}

export function StatTile({ value, label }: { value: string; label: string }) {
  const styles = useScaledStyles(baseStyles);
  const { palette, largeText } = useTheme();
  return (
    <View style={[styles.item, largeText && styles.itemLarge]}>
      <Text style={[styles.value, { color: palette.text }]}>{value}</Text>
      <Text style={[styles.label, { color: palette.textMuted }]}>{label}</Text>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12, borderRadius: radii.control, borderWidth: 1, paddingVertical: 18 },
  flat: { borderWidth: 0, paddingVertical: 4 },
  item: { flex: 1, alignItems: 'center', gap: 2, paddingHorizontal: 6 },
  // Large text: two to a row, so a label never runs into the edge.
  itemLarge: { flexGrow: 1, flexShrink: 1, flexBasis: '40%' },
  value: { fontFamily: fonts.display, fontSize: 30, lineHeight: 34, fontVariant: ['tabular-nums'] },
  label: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, textAlign: 'center' },
});
