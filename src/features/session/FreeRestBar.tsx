import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { ActionButton, IconButton, Text } from '../../shared/components/ui';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { fonts } from '../../shared/theme/typography';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { formatClock } from '../../shared/utils/format';
import { radii, spacing } from '../../shared/theme/tokens';

/**
 * Self-regulated rest after a set under a total goal: a clock counting up from the set, with the
 * ordinary rest countdown one tap away.
 */
export function FreeRestBar({ since, restSec, onStartRest, onClose }: { since: number; restSec: number; onStartRest: () => void; onClose: () => void }) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const elapsed = formatClock(Math.max(0, Math.floor((now - since) / 1000)));
  return (
    <View style={[styles.bar, { backgroundColor: palette.surface, borderColor: palette.border }]}>
      <View style={styles.headerRow}>
        <Text numberOfLines={1} style={[styles.label, { color: palette.textMuted }]}>{t('totalGoal.freeRest')}</Text>
        <IconButton icon="close" size={32} label={t('totalGoal.closeFreeRest')} tone="plain" onPress={onClose} />
      </View>
      <View style={styles.controlRow}>
        <View accessible accessibilityRole="timer" accessibilityLabel={`${t('totalGoal.freeRest')} ${elapsed}`} style={styles.copy}>
          <Text style={[styles.value, { color: palette.text }]}>{elapsed}</Text>
        </View>
        <View style={styles.action}>
          <ActionButton compact icon="timer-outline" label={t('totalGoal.startRest', { time: formatClock(restSec) })} secondary onPress={onStartRest} />
        </View>
      </View>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  bar: { gap: spacing.xs, borderRadius: radii.control, borderWidth: 1, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  controlRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  copy: { flexShrink: 0 },
  label: { flex: 1, minWidth: 0, fontFamily: fonts.medium, fontSize: 12 },
  value: { fontFamily: fonts.monoBold, fontSize: 26, lineHeight: 30, fontVariant: ['tabular-nums'] },
  action: { flexShrink: 1, maxWidth: '100%' },
});
