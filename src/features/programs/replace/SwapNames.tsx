import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Arrive } from '../../../shared/components/Arrive';
import { Icon, Text } from '../../../shared/components/ui';
import { settleEasing, useMotion } from '../../../shared/components/useMotion';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { motion, spacing } from '../../../shared/theme/tokens';
import { fonts } from '../../../shared/theme/typography';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';

/** The old name steps back and the new one takes its place; another choice plays it again. */
export function SwapNames({ from, to, detail }: { from: string; to: string; detail: string }) {
  const { t } = useTranslation();
  const { palette } = useTheme();
  const styles = useScaledStyles(baseStyles);
  const { calm, ms } = useMotion();
  const duration = ms(motion.reveal);
  const gone = useSharedValue(calm ? 1 : 0);
  useEffect(() => { gone.value = calm ? 1 : withTiming(1, { duration, easing: settleEasing() }); }, [calm, duration, gone]);
  const leaving = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - gone.value) * motion.shift * 2 }, { scale: 1.12 - 0.12 * gone.value }] }));
  return (
    <View accessible accessibilityLabel={`${t('replaceAhead.swapLabel', { from, to })}. ${detail}`} style={styles.names}>
      <Animated.View style={[styles.old, leaving]}>
        <Text style={[styles.oldName, { color: palette.textMuted }]}>{from}</Text>
      </Animated.View>
      <Arrive key={to} delay={60}>
        <View style={styles.now}>
          <Icon name="arrow-forward" size={20} color={palette.accentStrong} />
          <View style={styles.copy}>
            <Text style={[styles.newName, { color: palette.text }]}>{to}</Text>
            <Text style={[styles.detail, { color: palette.textMuted }]}>{detail}</Text>
          </View>
        </View>
      </Arrive>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  names: { gap: spacing.xs },
  old: { transformOrigin: 'left center' },
  oldName: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 20, textDecorationLine: 'line-through' },
  now: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  newName: { fontFamily: fonts.display, fontSize: 22, lineHeight: 28 },
  detail: { fontFamily: fonts.mono, fontSize: 12, lineHeight: 18 },
});
