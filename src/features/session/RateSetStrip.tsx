import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { formatRpe } from '../../domain/rpe';
import { Icon, Text, tapFeedback } from '../../shared/components/ui';
import { useInk } from '../../shared/theme/ink';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { MIN_TOUCH_TARGET, radii, spacing } from '../../shared/theme/tokens';
import { fonts } from '../../shared/theme/typography';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { RpeVernierRuler } from './ScaleRow';

const FORM = [1, 2, 3, 4, 5];

/**
 * Shown above the rest timer: rate the set just done with a tactile Vernier RPE ruler
 * (`<6` + `6`–`10` in `0.5` steps) and a matching hairline-tiled Form bar (`1`–`5`).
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
  const [collapsed, setCollapsed] = useState(true);
  const complete = form !== null && (!showRpe || rpe !== null);
  const prevCompleteRef = useRef(complete);
  useEffect(() => {
    const becameComplete = complete && !prevCompleteRef.current;
    prevCompleteRef.current = complete;
    if (!becameComplete || collapsed) return;
    const timer = setTimeout(() => {
      tapFeedback('success');
      setCollapsed(true);
    }, 550);
    return () => clearTimeout(timer);
  }, [complete, collapsed]);
  const summary = [
    showRpe && rpe !== null ? `${t('ledger.rpe')} ${formatRpe(rpe)}` : null,
    form !== null ? `${t('ledger.form')} ${form}` : null,
  ].filter(Boolean).join(' · ');

  const rpeRow = (
    <View style={styles.row}>
      <Text style={[styles.label, { color: palette.textMuted }]}>{t('ledger.rpe')}</Text>
      <RpeVernierRuler
        compact
        value={rpe}
        target={target}
        onChange={onRpe}
        valueLabel={(v) => `${t('ledger.rpe')} ${formatRpe(v)}`}
      />
    </View>
  );

  const formRow = (
    <View style={styles.row}>
      <Text style={[styles.label, { color: palette.textMuted }]}>{t('ledger.form')}</Text>
      <View style={[styles.tiledBar, { borderColor: ink, backgroundColor: palette.surface }]}>
        {FORM.map((option, index) => {
          const selected = form === option;
          return (
              <Pressable
              key={option}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={`${t('ledger.form')} ${option}`}
              hitSlop={{ top: 4, bottom: 4 }}
              onPress={() => { tapFeedback(); onForm(selected ? null : option); }}
              style={[
                styles.tile,
                index > 0 && { borderLeftWidth: 1, borderLeftColor: ink },
                { backgroundColor: selected ? palette.accent : palette.surface },
              ]}
            >
              <Text style={[styles.cellText, { color: selected ? palette.accentText : palette.text }]}>{option}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );

  // Very large text: the two scales would push the timer off screen, so one row opens the set's sheet instead.
  if (largeText) {
    return (
      <Pressable accessibilityRole="button" onPress={() => { tapFeedback(); onMore(); }} style={[styles.strip, styles.compactRow, { backgroundColor: 'transparent', borderBottomColor: palette.border }]}>
        <Text style={[styles.title, styles.flex, { color: palette.accentStrong }]}>{t('simple.rateSet', { set: setLabel })}</Text>
        <Text style={[styles.moreText, { color: palette.accentStrong }]}>›</Text>
      </Pressable>
    );
  }
  return (
    <View style={[styles.strip, { backgroundColor: 'transparent', borderBottomColor: palette.border }]}>
      <View style={styles.head}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('simple.rateSet', { set: setLabel })}
          accessibilityState={{ expanded: !collapsed }}
          hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
          onPress={() => { tapFeedback(); setCollapsed((current) => !current); }}
          style={({ pressed }) => [styles.headToggle, pressed && { opacity: 0.7 }]}
        >
          <Text numberOfLines={1} style={[styles.title, { color: palette.text }]}>{t('simple.rateSet', { set: setLabel })}</Text>
          {summary ? (
            <Text numberOfLines={1} style={[styles.summary, { color: complete ? palette.success : palette.accentStrong }]}>{summary}</Text>
          ) : collapsed ? (
            <Text numberOfLines={1} style={[styles.summary, { color: palette.textMuted }]}>
              {showRpe ? `${t('ledger.rpe')} · ${t('ledger.form')}` : t('ledger.form')}
            </Text>
          ) : null}
          {complete ? <Icon name="checkmark-circle" size={15} color={palette.success} /> : null}
          <Icon name={collapsed ? 'chevron-down' : 'chevron-up'} size={16} color={palette.textMuted} />
        </Pressable>
        <Pressable accessibilityRole="button" hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }} onPress={() => { tapFeedback(); onMore(); }} style={styles.more}>
          <Text style={[styles.moreText, { color: palette.accentStrong }]}>{t('simple.more')}</Text>
        </Pressable>
      </View>
      {collapsed ? null : (
        <>
          {showRpe ? rpeRow : null}
          {formRow}
        </>
      )}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  strip: { paddingHorizontal: spacing.sm, paddingVertical: 6, gap: 6, borderBottomWidth: 1 },
  compactRow: { flexDirection: 'row', alignItems: 'center', minHeight: MIN_TOUCH_TARGET, gap: spacing.sm },
  flex: { flex: 1 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  headToggle: { flex: 1, minWidth: 0, minHeight: 30, flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  title: { flexShrink: 1, fontFamily: fonts.monoSemibold, fontSize: 12, lineHeight: 16, letterSpacing: 0.7, textTransform: 'uppercase' },
  summary: { flexShrink: 1, fontFamily: fonts.monoSemibold, fontSize: 12, lineHeight: 16, letterSpacing: 0.5, textTransform: 'uppercase' },
  more: { minHeight: 30, justifyContent: 'center', paddingLeft: spacing.sm },
  moreText: { fontFamily: fonts.monoSemibold, fontSize: 12, letterSpacing: 0.7, textTransform: 'uppercase' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  label: { width: 42, fontFamily: fonts.monoSemibold, fontSize: 12, letterSpacing: 0.7, textTransform: 'uppercase' },
  tiledBar: {
    flex: 1,
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: radii.control,
    overflow: 'hidden',
  },
  tile: {
    flex: 1,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  cellText: { fontFamily: fonts.monoBold, fontSize: 15, fontVariant: ['tabular-nums'] },
});
