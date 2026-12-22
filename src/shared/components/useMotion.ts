import { Easing, useReducedMotion } from 'react-native-reanimated';
import { useAnimationSettings } from '../settings/AnimationProvider';
import { motion } from '../theme/tokens';

/** Fast start, long settle: the one curve of the app. A function, because worklets need it made where it is used. */
export const settleEasing = () => Easing.bezier?.(0.22, 1, 0.36, 1) ?? Easing.out(Easing.cubic);

/**
 * How things may move right now. `calm` (system reduced motion, or animations off in the app) means no movement at
 * all: set the final value. `ms` scales a duration of `motion` to the chosen speed.
 */
export function useMotion() {
  const systemReduce = useReducedMotion();
  const { speed, reducedMotion } = useAnimationSettings();
  const calm = systemReduce || reducedMotion || speed === 'off';
  const fast = speed === 'fast';
  const factor = fast ? motion.fastFactor : 1;
  return { calm, fast, factor, ms: (duration: number) => Math.round(duration * factor) };
}
