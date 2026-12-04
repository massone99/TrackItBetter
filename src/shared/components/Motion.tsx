import { useCallback, useEffect, type PropsWithChildren, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type AccessibilityState, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useAnimationSettings } from '../settings/AnimationProvider';
import { radii } from '../theme/tokens';
import { tapFeedback } from './ui';

const easeOutExpo = () => Easing.bezier?.(0.22, 1, 0.36, 1) ?? Easing.out(Easing.cubic);
const PRESS_SPRING = { damping: 22, stiffness: 420, mass: 0.55 } as const;
const REVEAL_SPRING = { damping: 26, stiffness: 280, mass: 0.85 } as const;

function useMotionConfig() {
  const systemReduce = useReducedMotion();
  const { speed, reducedMotion } = useAnimationSettings();
  const calm = systemReduce || reducedMotion || speed === 'off';
  const factor = speed === 'fast' ? 0.55 : 1;
  return { calm, factor };
}

function setShared<V>(shared: SharedValue<V>, value: V): void {
  shared.value = value;
}

/**
 * Tactile UI-thread spring press hook for buttons, chips, and interactive rows.
 * Returns static identity when reduced motion or animation speed "off" is active.
 */
export function useSpringPress(scaleTo = 0.975) {
  const { calm } = useMotionConfig();
  const scale = useSharedValue(1);

  const onPressIn = useCallback(() => {
    if (calm) return;
    setShared(scale, withSpring(scaleTo, PRESS_SPRING));
  }, [calm, scale, scaleTo]);

  const onPressOut = useCallback(() => {
    if (calm) {
      setShared(scale, 1);
      return;
    }
    setShared(scale, withSpring(1, PRESS_SPRING));
  }, [calm, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: calm ? 1 : scale.value }],
  }));

  return { animatedStyle, onPressIn, onPressOut };
}

/**
 * Choreographed entrance: slides up slightly while fading and settling into scale 1.
 * Runs on the UI thread via Reanimated 4 and respects reduced motion.
 */
export function StaggerReveal({
  children,
  delay = 0,
  distance = 14,
  style,
}: PropsWithChildren<{ delay?: number; distance?: number; style?: StyleProp<ViewStyle> }>) {
  const { calm, factor } = useMotionConfig();
  const opacity = useSharedValue(calm ? 1 : 0);
  const translateY = useSharedValue(calm ? 0 : distance);
  const scale = useSharedValue(calm ? 1 : 0.985);

  useEffect(() => {
    if (calm) {
      opacity.value = 1;
      translateY.value = 0;
      scale.value = 1;
      return;
    }
    const wait = Math.round(delay * factor);
    const fade = withTiming(1, { duration: Math.round(240 * factor), easing: easeOutExpo() });
    const slide = withSpring(0, REVEAL_SPRING);
    const settle = withSpring(1, REVEAL_SPRING);
    opacity.value = wait > 0 ? withDelay(wait, fade) : fade;
    translateY.value = wait > 0 ? withDelay(wait, slide) : slide;
    scale.value = wait > 0 ? withDelay(wait, settle) : settle;
  }, [calm, factor, delay, opacity, translateY, scale]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }, { scale: scale.value }],
  }));

  return (
    <Animated.View style={[style, animatedStyle]}>
      {children}
    </Animated.View>
  );
}

/** Smoothly fills a squared progress track from 0 to `progress` (0..1) on the UI thread. */
export function AnimatedProgressFill({
  progress,
  color,
  trackColor,
  height = 6,
  delay = 0,
}: {
  progress: number;
  color: string;
  trackColor: string;
  height?: number;
  delay?: number;
}) {
  const { calm, factor } = useMotionConfig();
  const clamped = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  const fill = useSharedValue(calm ? clamped : 0);

  useEffect(() => {
    if (calm) {
      fill.value = clamped;
      return;
    }
    const wait = Math.round(delay * factor);
    const anim = withTiming(clamped, { duration: Math.round(440 * factor), easing: easeOutExpo() });
    fill.value = wait > 0 ? withDelay(wait, anim) : anim;
  }, [calm, factor, clamped, delay, fill]);

  const fillStyle = useAnimatedStyle(() => ({
    width: `${fill.value * 100}%`,
  }));

  return (
    <View style={[styles.progressTrack, { height, backgroundColor: trackColor }]}>
      <Animated.View style={[styles.progressFill, { backgroundColor: color }, fillStyle]} />
    </View>
  );
}

/** Concentric live pulse indicator for an active workout in progress. */
export function HeroLivePulse({ color }: { color: string }) {
  const { calm } = useMotionConfig();
  const progress = useSharedValue(0);

  useEffect(() => {
    if (calm) {
      cancelAnimation(progress);
      progress.value = 0;
      return;
    }
    progress.value = 0;
    progress.value = withRepeat(
      withTiming(1, { duration: 1400, easing: Easing.out(Easing.cubic) }),
      -1,
      false,
    );
    return () => {
      cancelAnimation(progress);
    };
  }, [calm, progress]);

  const ringStyle = useAnimatedStyle(() => ({
    opacity: 0.7 * (1 - progress.value),
    transform: [{ scale: 1 + 1.1 * progress.value }],
  }));

  return (
    <View style={styles.pulseWrap}>
      {calm ? null : (
        <Animated.View
          style={[
            styles.pulseRing,
            { backgroundColor: color },
            ringStyle,
          ]}
        />
      )}
      <View style={[styles.pulseCore, { backgroundColor: color }]} />
    </View>
  );
}

/** Staggered spring-in square for a day in the weekly rhythm strip. */
export function AnimatedDayBadge({
  index,
  backgroundColor,
  borderColor,
  children,
}: {
  index: number;
  trained: boolean;
  isToday: boolean;
  backgroundColor: string;
  borderColor: string;
  children?: ReactNode;
}) {
  const { calm, factor } = useMotionConfig();
  const scale = useSharedValue(calm ? 1 : 0.9);
  const opacity = useSharedValue(calm ? 1 : 0);

  useEffect(() => {
    if (calm) {
      scale.value = 1;
      opacity.value = 1;
      return;
    }
    const wait = Math.round(index * 40 * factor);
    const spring = withSpring(1, { damping: 20, stiffness: 260, mass: 0.75 });
    const fade = withTiming(1, { duration: Math.round(180 * factor), easing: easeOutExpo() });
    scale.value = wait > 0 ? withDelay(wait, spring) : spring;
    opacity.value = wait > 0 ? withDelay(wait, fade) : fade;
  }, [calm, factor, index, scale, opacity]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ scale: scale.value }],
  }));

  return (
    <Animated.View
      style={[
        styles.dayDot,
        { backgroundColor, borderColor },
        animatedStyle,
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** Tactile spring press wrapper for cards, quick-action tiles, and pill buttons. */
export function SpringPress({
  children,
  onPress,
  onLongPress,
  style,
  accessibilityLabel,
  accessibilityHint,
  accessibilityState,
  disabled = false,
}: PropsWithChildren<{
  onPress?: () => void;
  onLongPress?: () => void;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityState?: AccessibilityState;
  disabled?: boolean;
}>) {
  const { animatedStyle, onPressIn, onPressOut } = useSpringPress(0.975);

  return (
    <Animated.View style={[style, animatedStyle]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        accessibilityState={accessibilityState}
        disabled={disabled}
        onPressIn={disabled ? undefined : onPressIn}
        onPressOut={onPressOut}
        onPress={() => {
          if (disabled) return;
          tapFeedback();
          onPress?.();
        }}
        onLongPress={onLongPress}
        style={styles.springFill}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  progressTrack: {
    width: '100%',
    borderRadius: radii.pill,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: radii.pill,
  },
  pulseWrap: {
    width: 10,
    height: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseRing: {
    position: 'absolute',
    width: 6,
    height: 6,
    borderRadius: radii.pill,
  },
  pulseCore: {
    width: 6,
    height: 6,
    borderRadius: radii.pill,
  },
  dayDot: {
    width: '100%',
    maxWidth: 36,
    aspectRatio: 1,
    borderRadius: radii.control,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  springFill: {
    flex: 1,
  },
});
