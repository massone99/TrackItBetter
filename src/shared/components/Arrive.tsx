import { useEffect, type PropsWithChildren } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useAnimationSettings } from '../settings/AnimationProvider';
import { useTheme } from '../theme/ThemeProvider';
import { radii } from '../theme/tokens';

const easeOutExpo = () => Easing.bezier?.(0.22, 1, 0.36, 1) ?? Easing.out(Easing.cubic);
const ARRIVE_SPRING = { damping: 26, stiffness: 280, mass: 0.85 } as const;

function useArriveConfig() {
  const systemReduce = useReducedMotion();
  const { reducedMotion, speed } = useAnimationSettings();
  const calm = systemReduce || reducedMotion || speed === 'off';
  const factor = speed === 'fast' ? 0.6 : 1;
  return { calm, factor };
}

/**
 * Architectural entrance for earned moments: settles into place with a crisp fade, subtle lift,
 * and critically damped spring. Instant when reduced motion or speed "off" is active.
 */
export function Arrive({ children, delay = 0 }: PropsWithChildren<{ delay?: number }>) {
  const { calm, factor } = useArriveConfig();
  const opacity = useSharedValue(calm ? 1 : 0);
  const translateY = useSharedValue(calm ? 0 : 10);
  const scale = useSharedValue(calm ? 1 : 0.985);

  useEffect(() => {
    if (calm) {
      opacity.value = 1;
      translateY.value = 0;
      scale.value = 1;
      return;
    }
    const wait = Math.round(delay * factor);
    const fade = withTiming(1, { duration: Math.round(180 * factor), easing: easeOutExpo() });
    const slide = withSpring(0, ARRIVE_SPRING);
    const settle = withSpring(1, ARRIVE_SPRING);
    opacity.value = wait > 0 ? withDelay(wait, fade) : fade;
    translateY.value = wait > 0 ? withDelay(wait, slide) : slide;
    scale.value = wait > 0 ? withDelay(wait, settle) : settle;
  }, [calm, factor, delay, opacity, translateY, scale]);

  const style = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }, { scale: scale.value }],
  }));

  return <Animated.View style={style}>{children}</Animated.View>;
}

/**
 * Kinetic reveal for Personal Record cards: staggered entrance followed by a single, restrained
 * sheen pass across the surface. Omitted when `active` is false or reduced motion is enabled.
 */
export function RecordReveal({
  children,
  delay = 0,
  active = true,
}: PropsWithChildren<{ delay?: number; active?: boolean }>) {
  const { calm, factor } = useArriveConfig();
  const { palette } = useTheme();
  const shouldAnimate = active && !calm;
  const opacity = useSharedValue(shouldAnimate ? 0 : 1);
  const translateY = useSharedValue(shouldAnimate ? 12 : 0);
  const scale = useSharedValue(shouldAnimate ? 0.99 : 1);
  const sheen = useSharedValue(-1);

  useEffect(() => {
    if (!shouldAnimate) {
      opacity.value = 1;
      translateY.value = 0;
      scale.value = 1;
      sheen.value = 2;
      return;
    }
    const wait = Math.round(delay * factor);
    const fade = withTiming(1, { duration: Math.round(200 * factor), easing: easeOutExpo() });
    const slide = withSpring(0, ARRIVE_SPRING);
    const settle = withSpring(1, ARRIVE_SPRING);
    const sweep = withTiming(2, { duration: Math.round(650 * factor), easing: easeOutExpo() });

    opacity.value = wait > 0 ? withDelay(wait, fade) : fade;
    translateY.value = wait > 0 ? withDelay(wait, slide) : slide;
    scale.value = wait > 0 ? withDelay(wait, settle) : settle;
    sheen.value = -1;
    sheen.value = withDelay(wait + Math.round(140 * factor), sweep);
  }, [shouldAnimate, factor, delay, opacity, translateY, scale, sheen]);

  const cardStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
    transform: [{ translateY: translateY.value }, { scale: scale.value }],
  }));

  const sheenStyle = useAnimatedStyle(() => ({
    opacity: sheen.value > -0.95 && sheen.value < 1.95 ? 0.14 : 0,
    transform: [
      { translateX: sheen.value * 240 },
      { skewX: '-20deg' },
    ],
  }));

  return (
    <Animated.View style={[styles.recordWrap, cardStyle]}>
      {children}
      {shouldAnimate ? (
        <View pointerEvents="none" style={styles.sheenClip}>
          <Animated.View
            style={[
              styles.sheenBand,
              { backgroundColor: palette.record },
              sheenStyle,
            ]}
          />
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  recordWrap: {
    position: 'relative',
    borderRadius: radii.surface,
    overflow: 'hidden',
  },
  sheenClip: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    overflow: 'hidden',
  },
  sheenBand: {
    position: 'absolute',
    top: -16,
    bottom: -16,
    left: 0,
    width: 72,
  },
});
