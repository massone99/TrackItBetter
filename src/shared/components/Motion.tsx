import { useEffect, useState, type PropsWithChildren, type ReactNode } from 'react';
import { Animated, Easing, Platform, Pressable, StyleSheet, View, type AccessibilityState, type StyleProp, type ViewStyle } from 'react-native';
import { useAnimationSettings } from '../settings/AnimationProvider';
import { radii } from '../theme/tokens';
import { tapFeedback } from './ui';

function useMotionConfig() {
  const { speed, reducedMotion } = useAnimationSettings();
  const calm = reducedMotion || speed === 'off';
  const factor = speed === 'fast' ? 0.55 : 1;
  return { calm, factor, native: Platform.OS !== 'web' };
}

/**
 * Choreographed entrance: slides up slightly while fading and settling into scale 1.
 * Respects reduced motion and animation speed preferences.
 */
export function StaggerReveal({
  children,
  delay = 0,
  distance = 14,
  style,
}: PropsWithChildren<{ delay?: number; distance?: number; style?: StyleProp<ViewStyle> }>) {
  const { calm, factor, native } = useMotionConfig();
  const [opacity] = useState(() => new Animated.Value(calm ? 1 : 0));
  const [translateY] = useState(() => new Animated.Value(calm ? 0 : distance));
  const [scale] = useState(() => new Animated.Value(calm ? 1 : 0.985));

  useEffect(() => {
    if (calm) {
      opacity.setValue(1);
      translateY.setValue(0);
      scale.setValue(1);
      return;
    }
    const anim = Animated.parallel([
      Animated.timing(opacity, {
        toValue: 1,
        duration: Math.round(280 * factor),
        delay: Math.round(delay * factor),
        easing: Easing.out(Easing.cubic),
        useNativeDriver: native,
      }),
      Animated.spring(translateY, {
        toValue: 0,
        delay: Math.round(delay * factor),
        friction: 8,
        tension: 90,
        useNativeDriver: native,
      }),
      Animated.spring(scale, {
        toValue: 1,
        delay: Math.round(delay * factor),
        friction: 8,
        tension: 90,
        useNativeDriver: native,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [calm, factor, native, delay, opacity, translateY, scale]);

  return (
    <Animated.View style={[style, { opacity, transform: [{ translateY }, { scale }] }]}>
      {children}
    </Animated.View>
  );
}

/** Smoothly fills a squared progress track from 0 to `progress` (0..1) with cubic easing. */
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
  const clamped = Math.max(0, Math.min(1, progress));
  const [value] = useState(() => new Animated.Value(calm ? clamped : 0));

  useEffect(() => {
    if (calm) {
      value.setValue(clamped);
      return;
    }
    const anim = Animated.timing(value, {
      toValue: clamped,
      duration: Math.round(480 * factor),
      delay: Math.round(delay * factor),
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    anim.start();
    return () => anim.stop();
  }, [calm, factor, clamped, delay, value]);

  const width = value.interpolate({
    inputRange: [0, 1],
    outputRange: ['0%', '100%'],
  });

  return (
    <View style={[styles.progressTrack, { height, backgroundColor: trackColor }]}>
      <Animated.View style={[styles.progressFill, { width, backgroundColor: color }]} />
    </View>
  );
}

/** Concentric live pulse indicator for an active workout in progress. */
export function HeroLivePulse({ color }: { color: string }) {
  const { calm, native } = useMotionConfig();
  const [ringScale] = useState(() => new Animated.Value(1));
  const [ringOpacity] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (calm) {
      ringScale.setValue(1);
      ringOpacity.setValue(0);
      return;
    }
    ringScale.setValue(1);
    ringOpacity.setValue(0.7);
    const loop = Animated.loop(
      Animated.parallel([
        Animated.timing(ringScale, {
          toValue: 2.1,
          duration: 1400,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: native,
        }),
        Animated.timing(ringOpacity, {
          toValue: 0,
          duration: 1400,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: native,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [calm, native, ringScale, ringOpacity]);

  return (
    <View style={styles.pulseWrap}>
      {calm ? null : (
        <Animated.View
          style={[
            styles.pulseRing,
            { backgroundColor: color, opacity: ringOpacity, transform: [{ scale: ringScale }] },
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
  const { calm, factor, native } = useMotionConfig();
  const [scale] = useState(() => new Animated.Value(calm ? 1 : 0.72));

  useEffect(() => {
    if (calm) {
      scale.setValue(1);
      return;
    }
    const anim = Animated.spring(scale, {
      toValue: 1,
      delay: Math.round(index * 45 * factor),
      friction: 7,
      tension: 130,
      useNativeDriver: native,
    });
    anim.start();
    return () => anim.stop();
  }, [calm, factor, native, index, scale]);

  return (
    <Animated.View
      style={[
        styles.dayDot,
        { backgroundColor, borderColor, transform: [{ scale }] },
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
  const { calm, native } = useMotionConfig();
  const [scale] = useState(() => new Animated.Value(1));

  const pressIn = () => {
    if (calm || disabled) return;
    Animated.spring(scale, {
      toValue: 0.975,
      friction: 6,
      tension: 260,
      useNativeDriver: native,
    }).start();
  };

  const pressOut = () => {
    if (calm) {
      scale.setValue(1);
      return;
    }
    Animated.spring(scale, {
      toValue: 1,
      friction: 5,
      tension: 240,
      useNativeDriver: native,
    }).start();
  };

  return (
    <Animated.View style={[style, { transform: [{ scale }] }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        accessibilityState={accessibilityState}
        disabled={disabled}
        onPressIn={pressIn}
        onPressOut={pressOut}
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
