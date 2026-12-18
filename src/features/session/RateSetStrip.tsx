import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { formatRpe } from '../../domain/rpe';
import { Icon, Text, tapFeedback } from '../../shared/components/ui';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { spacing } from '../../shared/theme/tokens';
import { fonts } from '../../shared/theme/typography';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';

/**
 * Shown above the rest timer: a compact 1-line shortcut to rate/inspect the set just done in SetSheet.
 */
export function RateSetStrip({ setLabel, rpe, form, showRpe, onMore }: {
  setLabel: string;
  rpe: number | null;
  form: number | null;
  showRpe: boolean;
  onMore: () => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const complete = form !== null && (!showRpe || rpe !== null);
  const summary = [
    showRpe && rpe !== null ? `${t('ledger.rpe')} ${formatRpe(rpe)}` : null,
    form !== null ? `${t('ledger.form')} ${form}` : null,
  ].filter(Boolean).join(' · ');

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t('simple.rateSet', { set: setLabel })}, ${t('simple.more')}`}
      hitSlop={{ top: 6, bottom: 6 }}
      onPress={() => { tapFeedback(); onMore(); }}
      style={({ pressed }) => [
        styles.strip,
        { borderBottomColor: palette.border },
        pressed && { opacity: 0.7 },
      ]}
    >
      <View style={styles.left}>
        <Text numberOfLines={1} style={[styles.title, { color: palette.text }]}>
          {t('simple.rateSet', { set: setLabel })}
        </Text>
        {summary ? (
          <Text numberOfLines={1} style={[styles.summary, { color: complete ? palette.success : palette.accentStrong }]}>
            {summary}
          </Text>
        ) : null}
        {complete ? <Icon name="checkmark-circle" size={15} color={palette.success} /> : null}
      </View>
      <View style={styles.right}>
        <Text style={[styles.moreText, { color: palette.accentStrong }]}>{t('simple.more')}</Text>
        <Icon name="chevron-forward" size={15} color={palette.accentStrong} />
      </View>
    </Pressable>
  );
}

const baseStyles = StyleSheet.create({
  strip: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  left: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  right: { flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 0 },
  title: { flexShrink: 1, fontFamily: fonts.monoSemibold, fontSize: 12, lineHeight: 16, letterSpacing: 0.7, textTransform: 'uppercase' },
  summary: { flexShrink: 1, fontFamily: fonts.monoSemibold, fontSize: 12, lineHeight: 16, letterSpacing: 0.5, textTransform: 'uppercase' },
  moreText: { fontFamily: fonts.monoSemibold, fontSize: 12, letterSpacing: 0.7, textTransform: 'uppercase' },
});
