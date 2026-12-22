import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { cycleRpeTile, formatRpe, RPE_SUB_SIX, RPE_TILES } from '../../domain/rpe';
import { Icon, Text, tapFeedback } from '../../shared/components/ui';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { MIN_TOUCH_TARGET, radii, spacing } from '../../shared/theme/tokens';
import { pressable } from '../../shared/components/pressable';
import { useInk } from '../../shared/theme/ink';
import { fonts } from '../../shared/theme/typography';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';

/**
 * Shown above the rest timer: the RPE of the set just done in one tap (a second tap on 6–9 adds a half), and a line that
 * opens the set's sheet for form, range of motion and notes. The planned RPE is outlined, so "as planned" is easy to hit.
 */
export function RateSetStrip({ setLabel, rpe, target = null, form, showRpe, onRpe, onMore }: {
  setLabel: string;
  rpe: number | null;
  /** The RPE the program planned for this set. */
  target?: number | null;
  form: number | null;
  showRpe: boolean;
  onRpe: (value: number | null) => void;
  onMore: () => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette, largeText } = useTheme();
  const complete = form !== null && (!showRpe || rpe !== null);
  const summary = [
    // With the tiles the RPE is already in view.
    !showRpe && rpe !== null ? `${t('ledger.rpe')} ${formatRpe(rpe)}` : null,
    form !== null ? `${t('ledger.form')} ${form}` : null,
  ].filter(Boolean).join(' · ');

  const head = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t('simple.rateSet', { set: setLabel })}, ${t('simple.more')}`}
      hitSlop={{ top: 6, bottom: 6 }}
      onPress={() => { tapFeedback(); onMore(); }}
      style={({ pressed }) => [
        styles.strip,
        !showRpe && { borderBottomColor: palette.border, borderBottomWidth: StyleSheet.hairlineWidth },
        pressed && { opacity: 0.7 },
      ]}
    >
      <View style={[styles.left, largeText && { flexWrap: 'wrap' }]}>
        <Text numberOfLines={largeText ? 2 : 1} style={[styles.title, { color: palette.text }]}>
          {/* Large text: the numbers right below say it is a rating. */}
          {largeText ? setLabel : t('simple.rateSet', { set: setLabel })}
        </Text>
        {summary ? (
          <Text numberOfLines={largeText ? 2 : 1} style={[styles.summary, { color: complete ? palette.success : palette.accentStrong }]}>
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
  if (!showRpe) return head;
  return (
    <View>
      {head}
      <RpeTiles rpe={rpe} target={target} onRpe={onRpe} />
    </View>
  );
}

/** Six RPE values in one row, a tap each: in the rest bar for the set just done, and on a finished set opened again. */
export function RpeTiles({ rpe, target = null, onRpe }: { rpe: number | null; target?: number | null; onRpe: (value: number | null) => void }) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const ink = useInk();
  return (
    <View style={[styles.tiles, { borderColor: ink, backgroundColor: palette.surface }]}>
      {RPE_TILES.map((tile, index) => {
        const selected = rpe !== null && (tile === RPE_SUB_SIX ? rpe < 6 : Math.floor(rpe) === tile);
        const planned = rpe === null && target !== null && (tile === RPE_SUB_SIX ? target < 6 : Math.floor(target) === tile);
        return (
          <Pressable
            key={tile}
            accessibilityRole="button"
            accessibilityLabel={`${t('ledger.rpe')} ${formatRpe(selected ? rpe : tile)}${planned ? ` · ${t('logger.rpeTargetShort')}` : ''}`}
            accessibilityHint={tile > RPE_SUB_SIX && tile < 10 ? t('hardSets.halfHint') : undefined}
            accessibilityState={{ selected }}
            onPress={() => { tapFeedback(); onRpe(cycleRpeTile(rpe, tile)); }}
            style={pressable([
              styles.tile,
              index > 0 && { borderLeftWidth: 1, borderLeftColor: ink },
              planned && { backgroundColor: palette.accentSoft },
              selected && { backgroundColor: palette.accent },
            ])}
          >
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={[styles.tileText, { color: selected ? palette.accentText : planned ? palette.accentStrong : palette.text }]}>
              {selected && rpe % 1 !== 0 ? `${tile}½` : formatRpe(tile)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** "Rate set 1", at the left of the bar's handle. */
export function RateSetLabel({ setLabel, done }: { setLabel: string; done: boolean }) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  return (
    <View style={styles.end}>
      <Text numberOfLines={1} style={[styles.title, { color: palette.text }]}>{t('simple.rateSet', { set: setLabel })}</Text>
      {done ? <Icon name="checkmark-circle" size={15} color={palette.success} /> : null}
    </View>
  );
}

/** "More", at the right of the bar's handle: form, range of motion, note and video of the set. */
export function RateSetMore({ setLabel, value, onMore }: {
  setLabel: string;
  /** The RPE given, where no tiles show it. */
  value?: string | null;
  onMore: () => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={[t('simple.rateSet', { set: setLabel }), value, t('simple.more')].filter(Boolean).join(', ')}
      hitSlop={{ top: 10, bottom: 6, left: 12, right: 8 }} onPress={() => { tapFeedback(); onMore(); }}
      style={({ pressed }) => [styles.end, styles.endRight, pressed && { opacity: 0.7 }]}>
      {value ? <Text style={[styles.summary, styles.endValue, { color: palette.textMuted }]}>{value}</Text> : null}
      <Text style={[styles.moreText, { color: palette.accentStrong }]}>{t('simple.more')}</Text>
      <Icon name="chevron-forward" size={15} color={palette.accentStrong} />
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
  },
  end: { minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.xs },
  endValue: { marginRight: spacing.sm },
  endRight: { justifyContent: 'flex-end' },
  tiles: { flexDirection: 'row', borderWidth: 1, borderRadius: radii.control, overflow: 'hidden' },
  tile: { flex: 1, minHeight: MIN_TOUCH_TARGET, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2 },
  tileText: { fontFamily: fonts.monoSemibold, fontSize: 16, lineHeight: 22, fontVariant: ['tabular-nums'] },
  left: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  right: { flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 0 },
  title: { flexShrink: 1, fontFamily: fonts.monoSemibold, fontSize: 12, lineHeight: 16, letterSpacing: 0.7, textTransform: 'uppercase' },
  summary: { flexShrink: 1, fontFamily: fonts.monoSemibold, fontSize: 12, lineHeight: 16, letterSpacing: 0.5, textTransform: 'uppercase' },
  moreText: { fontFamily: fonts.monoSemibold, fontSize: 12, letterSpacing: 0.7, textTransform: 'uppercase' },
});
