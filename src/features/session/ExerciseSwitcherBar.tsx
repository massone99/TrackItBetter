import { useCallback, useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { completedSetCount, groupSets } from '../../domain/setPairs';
import { Icon, IconButton, Text, tapFeedback } from '../../shared/components/ui';
import { useInk } from '../../shared/theme/ink';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { radii, spacing } from '../../shared/theme/tokens';
import { fonts } from '../../shared/theme/typography';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import type { SessionExercise } from './repository';

/**
 * Compact 1-tap exercise switcher shown under the workout header when focused on an exercise:
 * previous/next buttons flanking a horizontally scrollable strip of every exercise in the workout.
 */
export function ExerciseSwitcherBar({ exercises, currentId, onSelect }: {
  exercises: SessionExercise[];
  currentId: string;
  onSelect: (exercise: SessionExercise) => void;
}) {
  const { t } = useTranslation();
  const { palette } = useTheme();
  const ink = useInk();
  const styles = useScaledStyles(baseStyles);
  const scrollRef = useRef<ScrollView>(null);
  const chipLayouts = useRef(new Map<string, { x: number; width: number }>());
  const viewportWidth = useRef(0);

  const currentIndex = exercises.findIndex((item) => item.entryId === currentId);
  const previous = currentIndex > 0 ? exercises[currentIndex - 1] : null;
  const next = currentIndex >= 0 && currentIndex < exercises.length - 1 ? exercises[currentIndex + 1] : null;

  const centerChip = useCallback((entryId: string, animated: boolean) => {
    const layout = chipLayouts.current.get(entryId);
    if (!layout || viewportWidth.current <= 0) return;
    const targetX = Math.max(0, layout.x - (viewportWidth.current - layout.width) / 2);
    scrollRef.current?.scrollTo({ x: targetX, animated });
  }, []);

  useEffect(() => {
    centerChip(currentId, true);
  }, [currentId, centerChip]);

  if (exercises.length <= 1) return null;

  return (
    <View style={styles.bar}>
      <View style={[styles.navFrame, { borderColor: previous ? ink : palette.border, backgroundColor: palette.surface }]}>
        <IconButton
          icon="chevron-back"
          tone="plain"
          size={36}
          label={previous ? `${t('liveWorkout.previousMovement')}: ${previous.name}` : t('liveWorkout.previousMovement')}
          disabled={!previous}
          onPress={() => { if (previous) onSelect(previous); }}
        />
      </View>
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        onLayout={(event) => { viewportWidth.current = event.nativeEvent.layout.width; }}
        style={styles.scroller}
        contentContainerStyle={styles.strip}
      >
        {exercises.map((exercise, index) => {
          const active = exercise.entryId === currentId;
          const total = groupSets(exercise.sets).length;
          const done = completedSetCount(exercise.sets);
          const finished = total > 0 && done === total;
          return (
            <Pressable
              key={exercise.entryId}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${index + 1}. ${exercise.name}, ${t('liveWorkout.count', { done, total })}`}
              hitSlop={{ top: 4, bottom: 4 }}
              onLayout={(event) => {
                const { x, width } = event.nativeEvent.layout;
                chipLayouts.current.set(exercise.entryId, { x, width });
                if (active) centerChip(exercise.entryId, false);
              }}
              onPress={() => {
                if (active) return;
                tapFeedback();
                onSelect(exercise);
              }}
              style={({ pressed }) => [
                styles.chip,
                {
                  borderColor: active ? palette.accentStrong : finished ? palette.success : palette.border,
                  backgroundColor: active ? palette.accentSoft : palette.surface,
                  opacity: pressed ? 0.75 : 1,
                },
                active && styles.chipActive,
              ]}
            >
              <View style={styles.chipRow}>
                {finished ? (
                  <Icon name="checkmark-circle" size={15} color={palette.success} />
                ) : (
                  <Text style={[styles.index, { color: active ? palette.accentStrong : palette.textMuted }]}>
                    {index + 1}
                  </Text>
                )}
                <Text
                  numberOfLines={1}
                  style={[styles.name, { color: active ? palette.accentStrong : palette.text }]}
                >
                  {exercise.name}
                </Text>
                <Text style={[styles.progress, { color: finished ? palette.success : active ? palette.accentStrong : palette.textMuted }]}>
                  {done}/{total}
                </Text>
              </View>
              {done > 0 && total > 0 ? (
                <View style={styles.progressTrack} pointerEvents="none">
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width: `${Math.min(100, Math.round((done / total) * 100))}%`,
                        backgroundColor: finished ? palette.success : palette.accent,
                      },
                    ]}
                  />
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={[styles.navFrame, { borderColor: next ? ink : palette.border, backgroundColor: palette.surface }]}>
        <IconButton
          icon="chevron-forward"
          tone="plain"
          size={36}
          label={next ? `${t('liveWorkout.nextMovement')}: ${next.name}` : t('liveWorkout.nextMovement')}
          disabled={!next}
          onPress={() => { if (next) onSelect(next); }}
        />
      </View>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  navFrame: { borderWidth: 1, borderRadius: radii.control, flexShrink: 0 },
  scroller: { flex: 1, minWidth: 0 },
  strip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingVertical: 1 },
  chip: {
    minHeight: 36,
    maxWidth: 220,
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: radii.control,
    overflow: 'hidden',
  },
  chipRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  progressTrack: {
    width: '100%',
    height: 3,
  },
  progressFill: {
    height: '100%',
  },
  chipActive: { borderWidth: 1.5 },
  index: { fontFamily: fonts.monoBold, fontSize: 12, lineHeight: 16 },
  name: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18, flexShrink: 1 },
  progress: { fontFamily: fonts.monoSemibold, fontSize: 12, lineHeight: 16 },
});
