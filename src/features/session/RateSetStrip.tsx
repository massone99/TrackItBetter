import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon, Text, tapFeedback } from '../../shared/components/ui';
import { useInk } from '../../shared/theme/ink';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { MIN_TOUCH_TARGET, radii, spacing } from '../../shared/theme/tokens';
import { fonts } from '../../shared/theme/typography';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';

const RPE_HIGH = [6, 7, 8, 9, 10];
const RPE_LOW = [1, 2, 3, 4, 5];
const FORM = [1, 2, 3, 4, 5];

/**
 * Shown above the rest timer: rate the set just done (effort and form) with one tap each, while resting.
 * Optional; "More" opens the set's sheet (ROM, note, bands, video).
 */
export function RateSetStrip({ setLabel, rpe, target, form, showRpe, onRpe, onForm, onMore }: {
  setLabel: string;
  rpe: number | null;
  target: number | null;
  form: number | null;
  showRpe: boolean;
  onRpe: (value: number | null) => void;
  onForm: (value: number | null) => void;
  onMore: () => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette, largeText } = useTheme();
  const ink = useInk();
  const [collapsed, setCollapsed] = useState(false);
  const [lowRpe, setLowRpe] = useState(false);
  const showLowRpe = lowRpe || (rpe !== null && rpe < 6);
  const complete = form !== null && (!showRpe || rpe !== null);
  const summary = [
    showRpe && rpe !== null ? `${t('ledger.rpe')} ${rpe}` : null,
    form !== null ? `${t('ledger.form')} ${form}` : null,
  ].filter(Boolean).join(' · ');
  const row = (label: string, values: number[], value: number | null, onChange: (value: number | null) => void, targetValue: number | null = null, rangeToggle?: { active: boolean; label: string; onPress: () => void }) => (
    <View style={styles.row}>
      {rangeToggle ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label} ${rangeToggle.label}`}
          accessibilityState={{ selected: rangeToggle.active }}
          hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
          onPress={() => { tapFeedback(); rangeToggle.onPress(); }}
          style={[styles.rangeToggle, { borderColor: rangeToggle.active ? palette.accentStrong : ink, backgroundColor: rangeToggle.active ? palette.accentSoft : palette.surface }]}
        >
          <Text style={[styles.label, { color: rangeToggle.active ? palette.accentStrong : palette.textMuted }]}>{rangeToggle.label}</Text>
        </Pressable>
      ) : (
        <Text style={[styles.label, { color: palette.textMuted }]}>{label}</Text>
      )}
      <View style={styles.scale}>
        {values.map((option) => {
          const selected = value === option;
          const isTarget = targetValue === option;
          return (
            <Pressable key={option} accessibilityRole="button" accessibilityState={{ selected }}
              accessibilityLabel={`${label} ${option}${isTarget ? `, ${t('simple.targetMark')}` : ''}`}
              onPress={() => { tapFeedback(); onChange(selected ? null : option); }}
              style={[styles.cell, { borderColor: ink },
                { backgroundColor: selected ? palette.accent : isTarget ? palette.accentSoft : palette.surface },
                isTarget && !selected && { borderBottomWidth: 3, borderBottomColor: palette.accentStrong }]}>
              <Text style={[styles.cellText, { color: selected ? palette.accentText : isTarget ? palette.accentStrong : palette.text }]}>{option}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
  // Very large text: the two scales would push the timer off screen, so one row opens the set's sheet instead.
  if (largeText) {
    return (
      <Pressable accessibilityRole="button" onPress={() => { tapFeedback(); onMore(); }} style={[styles.strip, styles.compactRow, { backgroundColor: palette.background, borderBottomColor: palette.border }]}>
        <Text style={[styles.title, styles.flex, { color: palette.accentStrong }]}>{t('simple.rateSet', { set: setLabel })}</Text>
        <Text style={[styles.moreText, { color: palette.accentStrong }]}>›</Text>
      </Pressable>
    );
  }
  return (
    <View style={[styles.strip, { backgroundColor: palette.background, borderBottomColor: palette.border }]}>
      <View style={styles.head}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('simple.rateSet', { set: setLabel })}
          accessibilityState={{ expanded: !collapsed }}
          hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
          onPress={() => { tapFeedback(); setCollapsed((current) => !current); }}
          style={({ pressed }) => [styles.headToggle, pressed && { opacity: 0.7 }]}
        >
          <Text style={[styles.title, { color: palette.text }]}>{t('simple.rateSet', { set: setLabel })}</Text>
          {summary ? <Text style={[styles.summary, { color: complete ? palette.success : palette.accentStrong }]}>{summary}</Text> : null}
          {complete ? <Icon name="checkmark-circle" size={15} color={palette.success} /> : null}
          <Icon name={collapsed ? 'chevron-down' : 'chevron-up'} size={16} color={palette.textMuted} />
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => { tapFeedback(); onMore(); }} style={styles.more}>
          <Text style={[styles.moreText, { color: palette.accentStrong }]}>{t('simple.more')}</Text>
        </Pressable>
      </View>
      {collapsed ? null : (
        <>
          {showRpe ? row(
            t('ledger.rpe'),
            showLowRpe ? RPE_LOW : RPE_HIGH,
            rpe,
            onRpe,
            target,
            { active: showLowRpe, label: showLowRpe ? '6–10' : '1–5', onPress: () => setLowRpe((v) => !v) },
          ) : null}
          {row(t('ledger.form'), FORM, form, onForm)}
        </>
      )}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  strip: { paddingHorizontal: spacing.sm, paddingVertical: spacing.sm, gap: spacing.sm, borderBottomWidth: 1 },
  compactRow: { flexDirection: 'row', alignItems: 'center', minHeight: MIN_TOUCH_TARGET, gap: spacing.sm },
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, flexWrap: 'wrap' },
  headToggle: { flexGrow: 1, flexShrink: 1, minHeight: MIN_TOUCH_TARGET, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
  title: { flexShrink: 1, fontFamily: fonts.monoSemibold, fontSize: 12, lineHeight: 16, letterSpacing: 0.7, textTransform: 'uppercase' },
  summary: { fontFamily: fonts.monoSemibold, fontSize: 12, lineHeight: 16, letterSpacing: 0.5, textTransform: 'uppercase' },
  more: { minHeight: MIN_TOUCH_TARGET, justifyContent: 'center', paddingLeft: spacing.sm },
  moreText: { fontFamily: fonts.monoSemibold, fontSize: 12, letterSpacing: 0.7, textTransform: 'uppercase' },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  label: { minWidth: 44, fontFamily: fonts.monoSemibold, fontSize: 12, letterSpacing: 0.7, textTransform: 'uppercase' },
  rangeToggle: { minWidth: 48, minHeight: MIN_TOUCH_TARGET, paddingHorizontal: spacing.xs, borderWidth: 1, borderRadius: radii.control, alignItems: 'center', justifyContent: 'center' },
  scale: { flexGrow: 1, flexBasis: 5 * MIN_TOUCH_TARGET + 4 * spacing.xs, flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  cell: { flexGrow: 1, flexBasis: MIN_TOUCH_TARGET, minHeight: MIN_TOUCH_TARGET, borderWidth: 1, borderRadius: radii.control, alignItems: 'center', justifyContent: 'center' },
  cellText: { fontFamily: fonts.monoBold, fontSize: 15 },
});
