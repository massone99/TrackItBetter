import { useTranslation } from 'react-i18next';
import { useRef, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { formatRpe, RPE_VALUES } from '../../domain/rpe';
import { Icon, Label, tapFeedback, Text } from '../../shared/components/ui';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { fonts } from '../../shared/theme/typography';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { radii } from '../../shared/theme/tokens';
import { pressable } from '../../shared/components/pressable';

/**
 * RPE chips from 6 to 10. `inline` is the one-line strip shown under a just-completed set;
 * otherwise it wraps, for sheets.
 */
export function RpePicker({ value, onChange, inline = false, compact = false, grid = false, integers = false, wrap = false, onDismiss, sideLabel = '', target = null, label }: {
  sideLabel?: string;
  /** Compact only: replaces "RPE" in the label column (e.g. "1" for set 1 in the program editor). */
  label?: string;
  /** The RPE the program planned: drawn with a dashed outline until a value is chosen. */
  target?: number | null;
  /** The always-visible second row of a set in the workout: small chips, no dismiss. */
  compact?: boolean;
  /** With `compact`: the values wrap in rows (very large text) instead of scrolling sideways. */
  grid?: boolean;
  /** Whole values only (6–10), plus the chosen one if it is a half point; halves stay in the set's sheet. */
  integers?: boolean;
  /** With `compact`: the values wrap onto further lines instead of scrolling sideways, all in view. */
  wrap?: boolean;
  value: number | null;
  onChange: (value: number | null) => void;
  inline?: boolean;
  onDismiss?: () => void;
}) {
  const { t } = useTranslation();
  const { palette } = useTheme();
  const styles = useScaledStyles(baseStyles);
  const chips = RPE_VALUES.filter((rpe) => !integers || Number.isInteger(rpe) || rpe === value).map((rpe) => {
    const selected = value === rpe;
    const planned = target === rpe;
    // Harder than planned keeps its fill but gets the warning edge: a gentle cue, not an error.
    const over = selected && target !== null && rpe > target;
    return (
      <Pressable
        key={rpe}
        accessibilityRole="button"
        accessibilityLabel={`${sideLabel} ${t('logger.rpeTag', { value: formatRpe(rpe) })}${planned ? ` · ${t('logger.rpeTargetShort')}` : ''}`.trim()}
        accessibilityState={{ selected }}
        hitSlop={compact ? { top: 6, bottom: 6, left: 4, right: 4 } : 6}
        onPress={() => { tapFeedback(); onChange(selected ? null : rpe); }}
        style={pressable([
          grid ? styles.gridChip : compact ? styles.compactChip : inline ? styles.stripChip : styles.chip,
          { backgroundColor: selected ? palette.accent : compact ? 'transparent' : palette.surface, borderColor: over ? palette.warning : selected ? palette.accent : planned ? palette.accentStrong : palette.border },
          planned && !selected ? styles.plannedChip : null,
          over ? styles.overChip : null,
        ])}
      >
        <Text style={[compact ? styles.compactChipText : styles.chipText, { color: selected ? palette.accentText : palette.text }]}>{formatRpe(rpe)}</Text>
      </Pressable>
    );
  });

  if (compact && grid) {
    return (
      <View style={styles.gridBlock}>
        <Label>{t('logger.rpeLabel')}</Label>
        <View style={styles.gridWrap}>{chips}</View>
      </View>
    );
  }

  if (compact) {
    return <CompactRpe value={value ?? target} sideLabel={sideLabel} chips={chips} label={label} fits={integers || wrap} />;
  }

  if (!inline) {
    return (
      <View style={styles.block}>
        <Label>{t('logger.rpeLabel')}</Label>
        <View style={styles.wrap}>{chips}</View>
        <Text style={[styles.hint, { color: palette.textMuted }]}>{t('logger.rpeHint')}</Text>
      </View>
    );
  }

  return (
    <View style={styles.strip}>
      <Text style={[styles.stripLabel, { color: palette.textMuted }]}>{t('logger.rpe')}</Text>
      <ScrollView horizontal style={styles.scroll} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.row}>
        {chips}
      </ScrollView>
      {onDismiss ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('logger.rpeSkip')} hitSlop={8} onPress={onDismiss} style={pressable(styles.dismiss)}>
          <Icon name="close" size={16} color={palette.textMuted} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** Width of one compact chip plus the gap after it, so the strip can scroll to a value. */
const COMPACT_STEP = 40 + 8;

/**
 * The RPE row of a set: a fixed strip that shows about five values and a sliver of the next (a cue
 * that it scrolls sideways). It opens on the chosen value, or around 7–8 (where most working sets
 * land), so the likely values are in view.
 */
function CompactRpe({ value, sideLabel, chips, label, fits = false }: { value: number | null; sideLabel: string; chips: ReactNode[]; label?: string; fits?: boolean }) {
  const { t } = useTranslation();
  const { palette } = useTheme();
  const styles = useScaledStyles(baseStyles);
  const scroll = useRef<ScrollView>(null);
  const focus = Math.max(0, (RPE_VALUES as readonly number[]).indexOf(value ?? 7) - 1);
  return (
    <View style={styles.compactRow}>
      {/* Same width as the set number column, so "RPE" sits right under the set number. */}
      <View style={styles.compactLabel}>
        <Text accessibilityLabel={`${label ?? t('logger.rpe')} ${sideLabel}`.trim()} style={[styles.stripLabel, { color: palette.textMuted }]}>{label ?? t('logger.rpe')}</Text>
      </View>
      {/* Five whole values fit the row: no sideways scrolling, nothing cut at the edge. */}
      {fits ? <View style={[styles.compactStrip, styles.compactFit]}>{chips}</View> : <ScrollView
        ref={scroll}
        horizontal
        style={styles.compactStrip}
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.compactChips}
        onLayout={() => scroll.current?.scrollTo({ x: focus * COMPACT_STEP, animated: false })}
      >
        {chips}
      </ScrollView>}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  block: { gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  hint: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
  strip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 40, paddingRight: 4, paddingBottom: 10 },
  stripLabel: { fontFamily: fonts.semibold, fontSize: 12 },
  scroll: { flex: 1 },
  row: { gap: 4, paddingRight: 4 },
  stripChip: { minWidth: 44, minHeight: 48, paddingHorizontal: 8, paddingVertical: 8, borderRadius: radii.control, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  chip: { minWidth: 48, minHeight: 48, paddingHorizontal: 10, paddingVertical: 8, borderRadius: radii.control, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  chipText: { fontFamily: fonts.display, fontSize: 20 },
  compactRow: { flexDirection: 'row', alignItems: 'flex-start' },
  // Spans the reps and kg columns; the done and menu columns (44 + 32) stay clear.
  compactStrip: { flex: 1, marginRight: 76 },
  compactFit: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginRight: 0 },
  compactLabel: { minWidth: 40, minHeight: 36, paddingRight: 4, alignItems: 'center', justifyContent: 'center' },
  compactChips: { gap: 8, paddingRight: 8 },
  // Width grows with the text (large system fonts); the strip scrolls sideways.
  compactChip: { minWidth: 40, minHeight: 36, paddingHorizontal: 4, borderRadius: radii.control, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  gridBlock: { gap: 8, paddingBottom: 12 },
  gridWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  // Five to a row: every value in view, none cut at the edge.
  gridChip: { width: '17.5%', minHeight: 48, borderRadius: radii.control, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  plannedChip: { borderStyle: 'dashed', borderWidth: 1.5 },
  overChip: { borderWidth: 2 },
  compactChipText: { fontFamily: fonts.semibold, fontSize: 14, fontVariant: ['tabular-nums'] },
  dismiss: { width: 40, height: 48, alignItems: 'center', justifyContent: 'center' },
});
