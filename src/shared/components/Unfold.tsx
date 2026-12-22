import { useEffect, type PropsWithChildren } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { motion } from '../theme/tokens';
import { Icon } from './Icon';
import { settleEasing, useMotion } from './useMotion';

/** Never from zero: should the animation not run (a row moved or mounted again), the content is still readable. */
const START_OPACITY = 0.35;

/**
 * Content that appears because the user opened it (a section, a folded card, another tab) settles into place
 * instead of snapping in. Mount it when open: `{open ? <Unfold>…</Unfold> : null}`; give it a `key` to play again
 * when the content is swapped.
 */
export function Unfold({ children, style }: PropsWithChildren<{ style?: StyleProp<ViewStyle> }>) {
  const { calm, ms } = useMotion();
  const duration = ms(motion.enter);
  const progress = useSharedValue(calm ? 1 : 0);
  useEffect(() => {
    progress.value = calm ? 1 : withTiming(1, { duration, easing: settleEasing() });
  }, [calm, duration, progress]);
  const animated = useAnimatedStyle(() => ({
    opacity: START_OPACITY + (1 - START_OPACITY) * progress.value,
    transform: [{ translateY: (progress.value - 1) * motion.shift }],
  }));
  return <Animated.View style={[style, animated]}>{children}</Animated.View>;
}

/** The arrow of something that opens in place: it turns with the state instead of being swapped for another icon. */
export function Chevron({ open, from = 'down', size = 18, color }: { open: boolean; /** Where it points while closed. */ from?: 'down' | 'forward'; size?: number; color: string }) {
  const { calm, ms } = useMotion();
  const duration = ms(motion.enter);
  const target = open ? (from === 'down' ? 180 : 90) : 0;
  const turn = useSharedValue(target);
  useEffect(() => {
    turn.value = calm ? target : withTiming(target, { duration, easing: settleEasing() });
  }, [calm, duration, target, turn]);
  const animated = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value}deg` }] }));
  // The outer view takes whatever room the layout gives; the inner one hugs the icon, so it turns around its own centre.
  return <View><Animated.View style={[{ alignSelf: 'flex-start' }, animated]}><Icon name={from === 'down' ? 'chevron-down' : 'chevron-forward'} size={size} color={color} /></Animated.View></View>;
}
