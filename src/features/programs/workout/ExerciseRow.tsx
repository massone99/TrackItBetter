import type { ReactElement, ReactNode } from 'react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { Icon, IconButton, Text } from '../../../shared/components/ui';
import { settleEasing, useMotion } from '../../../shared/components/useMotion';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { motion } from '../../../shared/theme/tokens';
import { fonts } from '../../../shared/theme/typography';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';
import { pressable } from '../../../shared/components/pressable';

/** Lights the row up once. It lies behind the row's content, which never fades: should it stop halfway, only the tint is left. */
function Glow() {
  const { palette } = useTheme();
  const { calm, ms } = useMotion();
  const duration = ms(motion.fill * 2);
  const light = useSharedValue(calm ? 0 : 1);
  useEffect(() => { light.value = calm ? 0 : withDelay(duration / 2, withTiming(0, { duration, easing: settleEasing() })); }, [calm, duration, light]);
  const style = useAnimatedStyle(() => ({ opacity: light.value }));
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: palette.accentSoft }, style]} />;
}

/** One exercise of the workout: name over its prescription in mono. Grip, tap to edit, three dots for the rest. */
export function ExerciseRow({ name, line, hasNote, invalid, lit = false, selecting, picked, handle, wrapDrag, onPress, onMenu, onOpenExercise }: {
  name: string;
  line: string;
  hasNote: boolean;
  invalid: boolean;
  /** It just took the place of another exercise. */
  lit?: boolean;
  selecting: boolean;
  picked: boolean;
  handle: ReactNode;
  wrapDrag?: (content: ReactElement) => ReactElement;
  onPress: () => void;
  onMenu: () => void;
  onOpenExercise: () => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const row = (
    <View collapsable={false} style={[styles.row, { borderTopColor: palette.border }, picked && { backgroundColor: palette.accentSoft }]}>
      {lit ? <Glow /> : null}
      {selecting ? (
        <View style={styles.check}><Icon name={picked ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={picked ? palette.accentStrong : palette.textMuted} /></View>
      ) : handle}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('programBuilder.editExercise', { name })}
        accessibilityState={selecting ? { selected: picked } : undefined}
        onPress={onPress}
        onLongPress={wrapDrag ? (() => {}) : onOpenExercise}
        delayLongPress={wrapDrag ? 240 : undefined}
        accessibilityActions={wrapDrag ? undefined : [{ name: 'longpress', label: t('logger.openExercise') }]}
        onAccessibilityAction={wrapDrag ? undefined : (event) => { if (event.nativeEvent.actionName === 'longpress') onOpenExercise(); }}
        style={pressable(styles.main)}
      >
        <Text style={styles.name} numberOfLines={2}>{name}</Text>
        <View style={styles.lineRow}>
          <Text style={[styles.line, { color: palette.textMuted }]}>{line}</Text>
          {hasNote ? <Icon name="chatbubble-ellipses-outline" size={14} color={palette.textMuted} /> : null}
        </View>
        {invalid ? <Text style={[styles.error, { color: palette.warning }]}>{t('userProgram.errors.invalidValue')}</Text> : null}
      </Pressable>
      {selecting ? null : <IconButton icon="ellipsis-vertical" tone="plain" size={44} label={t('workoutBuilder.rowMenu', { name })} onPress={onMenu} />}
    </View>
  );
  return wrapDrag ? wrapDrag(row) : row;
}

const baseStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 56, borderTopWidth: StyleSheet.hairlineWidth },
  check: { width: 32, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  main: { flex: 1, minWidth: 0, minHeight: 48, justifyContent: 'center', gap: 2, paddingVertical: 6 },
  name: { fontFamily: fonts.semibold, fontSize: 16 },
  lineRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  line: { fontFamily: fonts.mono, fontSize: 13 },
  error: { fontFamily: fonts.medium, fontSize: 14 },
});
