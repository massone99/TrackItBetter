import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  interpolate,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { formatRpe, RPE_SUB_SIX, RPE_VALUES } from '../../domain/rpe';
import { tapFeedback, Text } from '../../shared/components/ui';
import { useInk } from '../../shared/theme/ink';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { fonts } from '../../shared/theme/typography';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { MIN_TOUCH_TARGET, radii, spacing } from '../../shared/theme/tokens';
import { pressable } from '../../shared/components/pressable';
import { useMotion } from '../../shared/components/useMotion';

const SPRING_CONFIG = { damping: 22, stiffness: 360, mass: 0.7 };
const CALLOUT_WIDTH = 96;

function setSv(sv: { value: number }, next: number): void {
  'worklet';
  sv.value = next;
}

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
              style={pressable([styles.half, { borderColor: isHalf ? palette.accentStrong : ink, backgroundColor: isHalf ? palette.accentSoft : 'transparent', opacity: halfDisabled ? 0.4 : 1 }])}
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

function formatRpeWithRir(val: number | null): string | null {
  if (val === null) return null;
  if (val < 6) return '<6';
  const rir = 10 - val;
  const rirStr = Number.isInteger(rir) ? String(rir) : rir.toFixed(1);
  return `${formatRpe(val)} · ${rirStr} RIR`;
}

/**
 * Tactile Vernier Ruler for RPE with UI-thread Reanimated scrubbing:
 * - Single `<6` cell on the left + precision `6`–`10` ticks in `0.5` steps (10 symmetrical stops).
 * - Tap any stop directly (tap selected stop again to clear) OR drag horizontally across the ruler
 *   with a spring-gliding accent needle, floating magnified RIR callout badge, and per-step haptics.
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
  const { calm: reducedMotion } = useMotion();
  const styles = useScaledStyles(baseStyles);
  const [scrubValue, setScrubValue] = useState<number | null>(null);

  const normalizedValue = value !== null && value < 6 ? RPE_SUB_SIX : value;
  const normalizedTarget = target !== null && target < 6 ? RPE_SUB_SIX : target;
  const displayValue = scrubValue ?? normalizedValue;
  const activeIdx = displayValue !== null ? (RPE_VALUES as readonly number[]).indexOf(displayValue) : -1;

  const trackWidthSv = useSharedValue(280);
  const cursorXSv = useSharedValue(activeIdx >= 0 ? activeIdx : 0);
  const hasSelectionSv = useSharedValue(activeIdx >= 0 ? 1 : 0);
  const scrubbingSv = useSharedValue(0);
  const lastScrubIdxSv = useSharedValue(-1);

  useEffect(() => {
    if (activeIdx >= 0) {
      setSv(hasSelectionSv, reducedMotion ? 1 : withTiming(1, { duration: 120 }));
      setSv(cursorXSv, reducedMotion ? activeIdx : withSpring(activeIdx, SPRING_CONFIG));
    } else {
      setSv(hasSelectionSv, reducedMotion ? 0 : withTiming(0, { duration: 120 }));
    }
  }, [activeIdx, reducedMotion, cursorXSv, hasSelectionSv]);

  const commitScrubStep = (stop: number) => {
    tapFeedback();
    setScrubValue(stop);
    onChange(stop);
  };

  const endScrub = () => {
    setScrubValue(null);
  };

  const scrub = Gesture.Pan()
    .activeOffsetX([-4, 4])
    .failOffsetY([-18, 18])
    .onStart((e) => {
      'worklet';
      const w = Math.max(1, trackWidthSv.value);
      const count = RPE_VALUES.length;
      const ratio = Math.max(0, Math.min(1, e.x / w));
      const idx = Math.min(count - 1, Math.max(0, Math.floor(ratio * count)));
      setSv(scrubbingSv, reducedMotion ? 1 : withSpring(1, SPRING_CONFIG));
      setSv(hasSelectionSv, 1);
      setSv(cursorXSv, reducedMotion ? idx : withSpring(idx, SPRING_CONFIG));
      setSv(lastScrubIdxSv, idx);
      runOnJS(commitScrubStep)(RPE_VALUES[idx]);
    })
    .onUpdate((e) => {
      'worklet';
      const w = Math.max(1, trackWidthSv.value);
      const count = RPE_VALUES.length;
      const ratio = Math.max(0, Math.min(1, e.x / w));
      const continuous = Math.max(0, Math.min(count - 1, ratio * count - 0.5));
      setSv(cursorXSv, continuous);
      const idx = Math.min(count - 1, Math.max(0, Math.floor(ratio * count)));
      if (idx !== lastScrubIdxSv.value) {
        setSv(lastScrubIdxSv, idx);
        runOnJS(commitScrubStep)(RPE_VALUES[idx]);
      }
    })
    .onFinalize(() => {
      'worklet';
      const snapped = lastScrubIdxSv.value;
      if (snapped >= 0) {
        setSv(cursorXSv, reducedMotion ? snapped : withSpring(snapped, SPRING_CONFIG));
      }
      setSv(scrubbingSv, reducedMotion ? 0 : withTiming(0, { duration: 160 }));
      setSv(lastScrubIdxSv, -1);
      runOnJS(endScrub)();
    });

  const slidingBandStyle = useAnimatedStyle(() => {
    const stepW = Math.max(1, trackWidthSv.value / RPE_VALUES.length);
    return {
      width: stepW,
      opacity: hasSelectionSv.value,
      transform: [
        { translateX: cursorXSv.value * stepW },
        { scaleY: interpolate(scrubbingSv.value, [0, 1], [1, 1.04]) },
      ],
    };
  });

  const floatingCalloutStyle = useAnimatedStyle(() => {
    const w = Math.max(1, trackWidthSv.value);
    const stepW = w / RPE_VALUES.length;
    const rawCenter = (cursorXSv.value + 0.5) * stepW;
    const clampedLeft = Math.max(0, Math.min(w - CALLOUT_WIDTH, rawCenter - CALLOUT_WIDTH / 2));
    return {
      opacity: scrubbingSv.value,
      transform: [
        { translateX: clampedLeft },
        { translateY: interpolate(scrubbingSv.value, [0, 1], [8, 0]) },
        { scale: interpolate(scrubbingSv.value, [0, 1], [0.85, 1]) },
      ],
    };
  });

  const rirText = formatRpeWithRir(displayValue);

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

      <View style={styles.rulerAnchor}>
        {/* Floating magnified callout badge glides smoothly above the thumb while scrubbing */}
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[
            styles.floatingCallout,
            { backgroundColor: palette.accent },
            floatingCalloutStyle,
          ]}
        >
          <Text style={[styles.floatingCalloutText, { color: palette.accentText }]}>
            {rirText ?? ''}
          </Text>
        </Animated.View>

        <GestureDetector gesture={scrub}>
          <View
            onLayout={(e) => {
              const w = e.nativeEvent.layout.width;
              if (w > 40) setSv(trackWidthSv, w);
            }}
            style={[
              styles.rulerTrack,
              compact && styles.rulerTrackCompact,
              { borderColor: ink, backgroundColor: palette.surface },
            ]}
          >
            {/* Gliding accent wash + vertical Vernier needle */}
            <Animated.View
              pointerEvents="none"
              style={[
                styles.slidingBand,
                { backgroundColor: palette.accentSoft },
                slidingBandStyle,
              ]}
            >
              <View style={[styles.slidingNeedle, { backgroundColor: palette.accent }]} />
            </Animated.View>

            {RPE_VALUES.map((stop, index) => {
              const isSubSix = stop <= RPE_SUB_SIX;
              const isMajor = isSubSix || Number.isInteger(stop);
              const selected = displayValue === stop;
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
                  style={pressable([
                    styles.rulerStop,
                    compact && styles.rulerStopCompact,
                    isSubSix && { borderRightWidth: 1, borderRightColor: palette.border },
                    !selected && isTarget && { backgroundColor: palette.successSoft },
                  ])}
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
    </View>
  );
}

const baseStyles = StyleSheet.create({
  block: { gap: spacing.sm },
  rulerCompactWrap: { flex: 1 },
  rulerAnchor: { position: 'relative' },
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
  floatingCallout: {
    position: 'absolute',
    top: -32,
    left: 0,
    width: CALLOUT_WIDTH,
    height: 26,
    borderRadius: radii.control,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
    elevation: 4,
  },
  floatingCalloutText: {
    fontFamily: fonts.monoBold,
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  rulerTrack: {
    flexDirection: 'row',
    minHeight: 54,
    borderWidth: 1,
    borderRadius: radii.control,
    overflow: 'hidden',
    position: 'relative',
  },
  rulerTrackCompact: {
    minHeight: 40,
  },
  slidingBand: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
  },
  slidingNeedle: {
    width: 2.5,
    height: 18,
    marginTop: 4,
    borderRadius: 1,
  },
  rulerStop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingTop: 6,
    paddingBottom: 5,
    gap: 4,
  },
  rulerStopCompact: {
    paddingTop: 4,
    paddingBottom: 3,
    gap: 2,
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
