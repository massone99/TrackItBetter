import type { PressableStateCallbackType, StyleProp, ViewStyle } from 'react-native';
import { PRESSED_OPACITY } from '../theme/tokens';

/**
 * Style of a `Pressable` that answers the finger: the given style, dimmed while pressed. Every tappable element
 * uses this, a `pressed` style of its own, or a spring press (`uiStandards.test.ts` checks it).
 */
export const pressable = (style?: StyleProp<ViewStyle>) => ({ pressed }: PressableStateCallbackType): StyleProp<ViewStyle> => (pressed ? [style, { opacity: PRESSED_OPACITY }] : style);
