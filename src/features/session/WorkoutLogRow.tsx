import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon, Text } from '../../shared/components/ui';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { fonts } from '../../shared/theme/typography';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import type { WorkoutHistoryItem } from './repository';
import { displayWorkoutName } from './workoutName';

/**
 * A finished workout as one compact row of the Log: the day in its own column, then the name (over "83 min · 20 sets"
 * unless only names are shown). The day is what tells ten "Pull day" rows apart, so it stays in both views; a second
 * workout on the same day leaves it out. Opens the workout.
 */
export function WorkoutLogRow({ workout, locale, first, sameDay = false, barebone = false }: { workout: WorkoutHistoryItem; locale: string; first: boolean; sameDay?: boolean; barebone?: boolean }) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette, largeText } = useTheme();
  const name = displayWorkoutName(workout.name, t('log.pastName'));
  const minutes = Math.max(0, Math.round((workout.endedAt.getTime() - workout.startedAt.getTime()) / 60_000));
  const date = workout.startedAt.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' });
  const meta = [`${minutes} min`, t('log.setCount', { count: workout.setCount }), workout.hardSets?.rated ? t('hardSets.short', { value: workout.hardSets.hard }) : null].filter(Boolean).join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t('log.openWorkout', { name })}, ${date}, ${meta}`}
      onPress={() => router.push({ pathname: '/workout/recap/[id]', params: { id: workout.id } })}
      style={({ pressed }) => [
        styles.row,
        barebone && styles.bareboneRow,
        largeText && styles.rowLarge,
        !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border },
        pressed && { backgroundColor: palette.surfaceMuted },
      ]}
    >
      {/* Large text: the day goes over the name, which then has the row's width. */}
      <View style={[styles.date, largeText && styles.dateLarge]}>
        {sameDay && !largeText ? null : (
          <>
            <Text style={[styles.day, { color: palette.text }]}>{workout.startedAt.getDate()}</Text>
            <Text style={[styles.weekday, { color: palette.textMuted }]}>{workout.startedAt.toLocaleDateString(locale, { weekday: 'short' })}</Text>
          </>
        )}
      </View>
      <View style={styles.copy}>
        <Text numberOfLines={largeText ? 3 : 1} style={[styles.name, { color: palette.text }]}>{name}</Text>
        {barebone ? null : <Text style={[styles.meta, { color: palette.textMuted }]}>{meta}</Text>}
      </View>
      {largeText ? null : <Icon name="chevron-forward" size={18} color={palette.textMuted} />}
    </Pressable>
  );
}

const baseStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 8, paddingHorizontal: 12 },
  bareboneRow: { minHeight: 48, paddingVertical: 4 },
  date: { minWidth: 60, flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  rowLarge: { flexDirection: 'column', alignItems: 'stretch', gap: 0, paddingVertical: 8 },
  dateLarge: { minWidth: 0 },
  day: { minWidth: 24, textAlign: 'right', fontFamily: fonts.display, fontSize: 20, lineHeight: 24, fontVariant: ['tabular-nums'] },
  weekday: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16 },
  copy: { flexGrow: 1, flexShrink: 1, gap: 2 },
  name: { fontFamily: fonts.semibold, fontSize: 16 },
  meta: { fontFamily: fonts.body, fontSize: 13 },
});
