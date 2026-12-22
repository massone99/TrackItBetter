import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PanResponder, Pressable, StyleSheet, View } from 'react-native';
import { Icon, Text, tapFeedback } from '../../shared/components/ui';
import { HeroLivePulse } from '../../shared/components/Motion';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { instrument, MIN_TOUCH_TARGET, spacing } from '../../shared/theme/tokens';
import { fonts } from '../../shared/theme/typography';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';

/**
 * Collapsible container for the workout screen's bottom dock (rest timer, ratings, hold, actions).
 * When minimized it collapses to a single compact bar that still surfaces any running timer.
 */
export function WorkoutDockFrame({
  minimized,
  collapsible = true,
  onToggle,
  activeTimer = false,
  summaryLabel,
  summaryValue,
  leading,
  trailing,
  children,
}: {
  minimized: boolean;
  /** When false and not minimized, renders the action bar flush without the collapse grabber handle. */
  collapsible?: boolean;
  onToggle: () => void;
  /** Highlights the minimized bar in hero colours while a rest or hold timer is running. */
  activeTimer?: boolean;
  summaryLabel: string;
  summaryValue?: ReactNode;
  /** On the handle's own line, at its left and right, so a title costs no height. */
  leading?: ReactNode;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const onToggleRef = useRef(onToggle);
  useEffect(() => { onToggleRef.current = onToggle; }, [onToggle]);
  const [swipeTrigger, setSwipeTrigger] = useState(0);
  useEffect(() => {
    if (swipeTrigger > 0) onToggleRef.current();
  }, [swipeTrigger]);
  const expandSwipe = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => g.dy < -8 && Math.abs(g.dy) > Math.abs(g.dx),
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_, g) => {
      if (g.dy < -24 && Math.abs(g.dy) > Math.abs(g.dx)) {
        tapFeedback();
        setSwipeTrigger((count) => count + 1);
      }
    },
  }), []);
  const collapseSwipe = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => g.dy > 8 && g.dy > Math.abs(g.dx),
    onPanResponderTerminationRequest: () => false,
    onPanResponderRelease: (_, g) => {
      if (g.dy > 24 && g.dy > Math.abs(g.dx)) {
        tapFeedback();
        setSwipeTrigger((count) => count + 1);
      }
    },
  }), []);

  if (minimized) {
    return (
      <Pressable
        {...expandSwipe.panHandlers}
        accessibilityRole="button"
        accessibilityLabel={t('liveWorkout.expandDock')}
        accessibilityState={{ expanded: false }}
        hitSlop={{ top: 8, bottom: 8 }}
        onPress={() => { tapFeedback(); onToggle(); }}
        style={({ pressed }) => [
          styles.minimized,
          activeTimer
            ? { backgroundColor: palette.hero, borderColor: palette.hero }
            : { backgroundColor: palette.surface, borderColor: palette.border },
          pressed && { opacity: 0.8 },
        ]}
      >
        <View style={styles.minLeft}>
          {activeTimer ? <HeroLivePulse color={palette.heroText} /> : null}
          {activeTimer ? <Icon name="timer-outline" size={18} color={palette.heroText} /> : null}
          <Text numberOfLines={1} style={[styles.minLabel, { color: activeTimer ? palette.heroText : palette.text }]}>
            {summaryLabel}
          </Text>
        </View>
        <View style={styles.minRight}>
          {summaryValue}
          <Icon name="chevron-up" size={18} color={activeTimer ? palette.heroText : palette.textMuted} />
        </View>
      </Pressable>
    );
  }

  return (
    <View style={styles.expanded}>
      {collapsible ? (
        <View style={styles.handleRow}>
        {leading || trailing ? <View style={styles.handleEnd}>{leading}</View> : null}
        <Pressable
          {...collapseSwipe.panHandlers}
          accessibilityRole="button"
          accessibilityLabel={t('liveWorkout.minimizeDock')}
          accessibilityState={{ expanded: true }}
          hitSlop={{ top: 16, bottom: 16, left: leading || trailing ? 0 : 16, right: leading || trailing ? 0 : 16 }}
          onPress={() => { tapFeedback(); onToggle(); }}
          style={({ pressed }) => [styles.handle, leading || trailing ? styles.handleBetween : styles.handleAlone, pressed && { opacity: 0.6 }]}
        >
          <View style={[styles.pill, { backgroundColor: palette.border }]} />
          <Icon name="chevron-down" size={16} color={palette.textMuted} />
        </Pressable>
        {leading || trailing ? <View style={styles.handleEnd}>{trailing}</View> : null}
        </View>
      ) : null}
      <View style={styles.body}>{children}</View>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  expanded: { gap: 2 },
  handle: { minHeight: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
  handleRow: { flexDirection: 'row', alignItems: 'center' },
  handleEnd: { flex: 1, minWidth: 0 },
  handleAlone: { flex: 1 },
  handleBetween: { minWidth: 64 },
  pill: { width: 32, height: 4, borderRadius: 2 },
  body: { gap: spacing.sm },
  minimized: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    borderWidth: 1,
    borderRadius: instrument.radius,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  minLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1, minWidth: 0 },
  minRight: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 0 },
  minLabel: { fontFamily: fonts.semibold, fontSize: 14, flexShrink: 1 },
});
