import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';
import { formatRpe, RPE_SUB_SIX, RPE_VALUES } from '../../domain/rpe';
import { tapFeedback, Text } from '../../shared/components/ui';
import { useInk } from '../../shared/theme/ink';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { fonts } from '../../shared/theme/typography';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { MIN_TOUCH_TARGET, radii, spacing } from '../../shared/theme/tokens';

/**
 * A rating as one unified hairline-tiled bar (form or ROM 1–5): a tap sets a whole value, a tap
 * on the chosen one clears it. `half` adds a "+½" toggle beside the label (4 → 4.5).
 */
export function ScaleRow({ label, hint, values, value, onChange, half = false, halfLabel, valueLabel }: {
  label: string;
  hint?: string | null;
  values: readonly number[];
  value: number | null;
  onChange: (value: number | null) => void;
  half?: boolean;
  halfLabel?: string;
  valueLabel: (value: number) => string;
}) {
  const { palette, largeText } = useTheme();
  const ink = useInk();
  const styles = useScaledStyles(baseStyles);
  const whole = value === null ? null : Math.floor(value);
  const isHalf = value !== null && value % 1 !== 0;
  const max = values[values.length - 1];
  const halfDisabled = whole === null || whole >= max;
  return (
    <View style={styles.block}>
      <View style={styles.head}>
        <Text style={[styles.label, { color: palette.text }]}>{label}</Text>
        <View style={styles.headEnd}>
          {hint ? <Text style={[styles.hint, { color: palette.textMuted }]}>{hint}</Text> : null}
          {half ? (
            <Pressable
              accessibilityRole="switch"
              accessibilityLabel={halfLabel}
              accessibilityState={{ checked: isHalf, disabled: halfDisabled }}
              disabled={halfDisabled}
              hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
              onPress={() => { if (whole === null) return; tapFeedback(); onChange(isHalf ? whole : whole + 0.5); }}
              style={[styles.half, { borderColor: isHalf ? palette.accentStrong : ink, backgroundColor: isHalf ? palette.accentSoft : 'transparent', opacity: halfDisabled ? 0.4 : 1 }]}
            >
              <Text style={[styles.halfText, { color: isHalf ? palette.accentStrong : palette.text }]}>+½</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      <View style={[styles.tiledFrame, largeText && styles.tiledWrap, { borderColor: ink, backgroundColor: palette.surface }]}>
        {values.map((item, index) => {
          const selected = whole === item;
          return (
            <Pressable
              key={item}
              accessibilityRole="button"
              accessibilityLabel={valueLabel(selected && isHalf ? item + 0.5 : item)}
              accessibilityState={{ selected }}
              onPress={() => { tapFeedback(); onChange(selected ? null : item); }}
              style={({ pressed }) => [
                styles.tile,
                largeText && styles.tileLarge,
                !largeText && index > 0 && { borderLeftWidth: 1, borderLeftColor: ink },
                largeText && { borderWidth: StyleSheet.hairlineWidth, borderColor: ink },
                { backgroundColor: selected ? palette.accent : pressed ? palette.surfaceMuted : palette.surface },
              ]}
            >
              <Text style={[styles.tileText, { color: selected ? palette.accentText : palette.text }, selected && styles.tileSelected]}>
                {selected && isHalf ? `${item}½` : String(item)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Maps a horizontal x position inside the ruler track to the closest RPE stop (`<6`, `6`..`10` in 0.5 steps). */
export function rpeAtTrackPosition(x: number, width: number): number {
  const safeW = Math.max(1, width);
  const ratio = Math.max(0, Math.min(1, x / safeW));
  const idx = Math.min(RPE_VALUES.length - 1, Math.max(0, Math.floor(ratio * RPE_VALUES.length)));
  return RPE_VALUES[idx];
}

/**
 * Tactile Vernier Ruler for RPE:
 * - Single `<6` cell on the left + precision `6`–`10` ticks in `0.5` steps (10 symmetrical stops).
 * - Tap any stop directly (tap selected stop again to clear) OR scrub your thumb horizontally
 *   with a subtle haptic tick on every `0.5` step.
 * - Planned target RPE is marked with a crisp `success` tick notch.
 */
export function RpeVernierRuler({
  label,
  hint,
  value,
  target = null,
  compact = false,
  onChange,
  valueLabel,
}: {
  label?: string;
  hint?: string | null;
  value: number | null;
  target?: number | null;
  /** Compact inline mode (used inside RateSetStrip alongside the Form bar). */
  compact?: boolean;
  onChange: (value: number | null) => void;
  valueLabel: (value: number) => string;
}) {
  const { palette } = useTheme();
  const ink = useInk();
  const styles = useScaledStyles(baseStyles);
  const [trackWidth, setTrackWidth] = useState(280);
  const lastScrubSv = useSharedValue<number | null>(null);

  const normalizedValue = value !== null && value < 6 ? RPE_SUB_SIX : value;
  const normalizedTarget = target !== null && target < 6 ? RPE_SUB_SIX : target;

  const scrub = Gesture.Pan()
    .minDistance(6)
    .runOnJS(true)
    .onStart((e) => {
      const next = rpeAtTrackPosition(e.x, trackWidth);
      lastScrubSv.value = next;
      if (next !== normalizedValue) {
        tapFeedback();
        onChange(next);
      }
    })
    .onUpdate((e) => {
      const next = rpeAtTrackPosition(e.x, trackWidth);
      if (next !== lastScrubSv.value) {
        lastScrubSv.value = next;
        tapFeedback();
        onChange(next);
      }
    })
    .onFinalize(() => {
      lastScrubSv.value = null;
    });

  const rirVal = normalizedValue !== null && normalizedValue >= 6 ? 10 - normalizedValue : null;
  const rirText =
    normalizedValue === null
      ? null
      : normalizedValue < 6
        ? '<6'
        : `${formatRpe(normalizedValue)} · ${Number.isInteger(rirVal) ? String(rirVal) : rirVal!.toFixed(1)} RIR`;

  return (
    <View style={compact ? styles.rulerCompactWrap : styles.block}>
      {!compact && (label || hint || rirText) ? (
        <View style={styles.head}>
          {label ? <Text style={[styles.label, { color: palette.text }]}>{label}</Text> : null}
          <View style={styles.headEnd}>
            {hint ? <Text style={[styles.hint, { color: palette.textMuted }]}>{hint}</Text> : null}
            {rirText ? (
              <View style={[styles.readoutPill, { backgroundColor: palette.accentSoft, borderColor: palette.accent }]}>
                <Text style={[styles.readoutText, { color: palette.accentStrong }]}>{rirText}</Text>
              </View>
            ) : null}
          </View>
        </View>
      ) : null}

      <GestureDetector gesture={scrub}>
        <View
          onLayout={(e) => {
            const w = e.nativeEvent.layout.width;
            if (w > 40) setTrackWidth(w);
          }}
          style={[
            styles.rulerTrack,
            compact && styles.rulerTrackCompact,
            { borderColor: ink, backgroundColor: palette.surface },
          ]}
        >
          {RPE_VALUES.map((stop, index) => {
            const isSubSix = stop <= RPE_SUB_SIX;
            const isMajor = isSubSix || Number.isInteger(stop);
            const selected = normalizedValue === stop;
            const isTarget = normalizedTarget === stop;
            const labelText = isSubSix ? '<6' : Number.isInteger(stop) ? String(stop) : selected ? '½' : '';

            return (
              <Pressable
                key={stop}
                accessibilityRole="button"
                accessibilityLabel={valueLabel(stop)}
                accessibilityState={{ selected }}
                onPress={() => {
                  tapFeedback();
                  onChange(selected ? null : stop);
                }}
                style={[
                  styles.rulerStop,
                  isSubSix && { borderRightWidth: 1, borderRightColor: palette.border },
                  selected && { backgroundColor: palette.accentSoft },
                  !selected && isTarget && { backgroundColor: palette.successSoft },
                ]}
              >
                <View
                  style={[
                    styles.tick,
                    isMajor ? styles.tickMajor : styles.tickMinor,
                    isTarget && !selected && [styles.tickTarget, { backgroundColor: palette.success }],
                    selected && [styles.tickActive, { backgroundColor: palette.accent }],
                    !selected && !isTarget && { backgroundColor: isMajor ? palette.textMuted : palette.border },
                  ]}
                />
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                  style={[
                    styles.tickLabel,
                    !isMajor && styles.tickLabelHalf,
                    {
                      color: selected
                        ? palette.accentStrong
                        : isTarget
                          ? palette.success
                          : index === 0
                            ? palette.textMuted
                            : palette.text,
                    },
                    selected && styles.tickLabelActive,
                  ]}
                >
                  {labelText}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </GestureDetector>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  block: { gap: spacing.sm },
  rulerCompactWrap: { flex: 1 },
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, minHeight: 24 },
  headEnd: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, maxWidth: '100%' },
  label: { fontFamily: fonts.monoSemibold, fontSize: 12, letterSpacing: 1, textTransform: 'uppercase' },
  hint: { fontFamily: fonts.mono, fontSize: 12, letterSpacing: 0.8, textTransform: 'uppercase' },
  readoutPill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radii.control,
    borderWidth: 1,
  },
  readoutText: { fontFamily: fonts.monoBold, fontSize: 12, fontVariant: ['tabular-nums'] },
  half: { minWidth: 36, minHeight: 28, paddingHorizontal: spacing.sm, borderWidth: 1, borderRadius: radii.control, alignItems: 'center', justifyContent: 'center' },
  halfText: { fontFamily: fonts.monoSemibold, fontSize: 13 },
  tiledFrame: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: radii.control,
    overflow: 'hidden',
  },
  tiledWrap: {
    flexWrap: 'wrap',
  },
  tile: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
  },
  tileLarge: {
    flexBasis: '20%',
    flexGrow: 1,
  },
  tileText: {
    fontFamily: fonts.mono,
    fontSize: 15,
    fontVariant: ['tabular-nums'],
  },
  tileSelected: {
    fontFamily: fonts.monoBold,
  },
  rulerTrack: {
    flexDirection: 'row',
    minHeight: 54,
    borderWidth: 1,
    borderRadius: radii.control,
    overflow: 'hidden',
  },
  rulerTrackCompact: {
    minHeight: MIN_TOUCH_TARGET,
  },
  rulerStop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingTop: 6,
    paddingBottom: 5,
    gap: 4,
  },
  tick: {
    width: 1.5,
    borderRadius: 1,
  },
  tickMajor: {
    height: 15,
  },
  tickMinor: {
    height: 8,
    marginBottom: 4,
  },
  tickTarget: {
    width: 2,
    height: 18,
  },
  tickActive: {
    width: 2.5,
    height: 22,
    marginBottom: 0,
  },
  tickLabel: {
    fontFamily: fonts.mono,
    fontSize: 11,
    lineHeight: 14,
    fontVariant: ['tabular-nums'],
    minHeight: 14,
    textAlign: 'center',
  },
  tickLabelHalf: {
    fontSize: 10,
  },
  tickLabelActive: {
    fontFamily: fonts.monoBold,
  },
});
