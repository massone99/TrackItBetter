import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text, tapFeedback } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { MIN_TOUCH_TARGET, radii, spacing } from '../../../shared/theme/tokens';
import { fonts } from '../../../shared/theme/typography';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';
import { pressable } from '../../../shared/components/pressable';

/** The steps of a wizard in a row: where one is, and a way to jump to any of them. */
export function StepBar({ steps, current, onSelect }: { steps: readonly string[]; current: number; onSelect: (index: number) => void }) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette, largeText } = useTheme();
  return (
    <View accessibilityRole="tablist" style={styles.row}>
      {steps.map((name, index) => {
        const here = index === current;
        const color = here ? palette.accentStrong : palette.textMuted;
        return (
          <Pressable
            key={name}
            accessibilityRole="tab"
            accessibilityLabel={t('generator.stepLabel', { number: index + 1, total: steps.length, name })}
            accessibilityState={{ selected: here }}
            onPress={() => { tapFeedback('selection'); onSelect(index); }}
            style={pressable([styles.step, { minHeight: MIN_TOUCH_TARGET }])}
          >
            <View style={[styles.line, { backgroundColor: index <= current ? palette.accentStrong : palette.border }]} />
            {/* Large text has no room for five names: the title of the page says where one is. */}
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.name, { color, fontFamily: here ? fonts.semibold : fonts.medium }]}>{largeText ? String(index + 1) : name}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.xs },
  step: { flex: 1, gap: spacing.xs, justifyContent: 'flex-start' },
  line: { height: 4, borderRadius: radii.small },
  name: { fontSize: 12, lineHeight: 16, textAlign: 'center' },
});
