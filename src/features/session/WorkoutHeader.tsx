import { countHardSets } from '../../domain/hardSets';
import { readHardRpe } from '../../shared/settings/preferences';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { Icon, IconButton, Text, tapFeedback } from '../../shared/components/ui';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { spacing } from '../../shared/theme/tokens';
import { fonts } from '../../shared/theme/typography';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { ExerciseSegments } from './ExerciseSegments';
import type { SessionExercise } from './repository';
import { WorkoutStopwatch } from './WorkoutStopwatch';

/**
 * Top of the workout: back, program and workout name, the clock and the one workout menu; under it one segment per
 * exercise. On an exercise the segments and the line under them are one button that opens all exercises.
 */
export function WorkoutHeader({ title, startedAt, done, total, exercises, currentId, position, onBack, onLeave, onOpenExercises, onTitleLongPress, titleLongPressLabel, onMenu, onEdit, editing = false }: {
  /** Turns the list's edit mode on or off; the button sits beside the set count. */
  onEdit?: () => void;
  editing?: boolean;
  title: string;
  startedAt: Date;
  done: number;
  total: number;
  exercises: SessionExercise[];
  currentId: string | null;
  /** 1-based place of the exercise in hand; set only on an exercise, where the progress opens the overview. */
  position?: number;
  /** On an exercise: back to all exercises. */
  onBack?: () => void;
  /** On all exercises: leaves the workout, which stays in progress unless it is empty. */
  onLeave: () => void;
  onOpenExercises?: () => void;
  onTitleLongPress: () => void;
  titleLongPressLabel: string;
  onMenu: () => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette, largeText } = useTheme();
  // "Push Pull Legs · Push": the program goes above, the workout is the title.
  const split = title.indexOf(' · ');
  const eyebrow = split > 0 ? title.slice(0, split) : null;
  const name = split > 0 ? title.slice(split + 3) : title;
  const hardSets = countHardSets(exercises.flatMap((exercise) => exercise.sets.filter((set) => set.completedAt)), readHardRpe());
  const sets = [t('simple.setsCount', { done, total }), hardSets.rated > 0 ? t('hardSets.short', { value: hardSets.hard }) : null].filter(Boolean).join(' · ');
  const progressLine = position ? `${t('simple.exercisePosition', { current: position, total: exercises.length })} · ${sets}` : sets;
  const openOutline = onOpenExercises ?? onBack;
  // On an exercise the title is the way to the others: "1 of 7 · 4/22 sets" over the workout's name, and a chevron.
  const onExercise = !largeText && Boolean(position && openOutline);
  const titleBlock = onExercise ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${progressLine}. ${t('simple.allExercises')}`}
      accessibilityHint={titleLongPressLabel}
      onPress={() => { tapFeedback(); openOutline?.(); }}
      onLongPress={onTitleLongPress}
      delayLongPress={500}
      style={({ pressed }) => [styles.middle, pressed && { opacity: 0.72 }]}
    >
      <Text numberOfLines={1} style={[styles.mono, { color: palette.textMuted }]}>{`${position}/${exercises.length} · ${t('simple.setsCount', { done, total })}`}</Text>
      <View style={styles.titleRow}>
        <Text numberOfLines={1} style={[styles.title, styles.titleShrink, { color: palette.text }]}>{name}</Text>
        <Icon name="chevron-down" size={18} color={palette.accentStrong} />
      </View>
    </Pressable>
  ) : (
    <Pressable
      accessibilityRole="header"
      accessibilityLabel={title}
      accessibilityHint={titleLongPressLabel}
      onLongPress={onTitleLongPress}
      delayLongPress={500}
      style={largeText ? styles.middleFull : styles.middle}
    >
      {eyebrow ? <Text style={[styles.mono, { color: palette.textMuted }]}>{eyebrow}</Text> : null}
      {/* Between the back and menu buttons a long word in capitals may not fit: it shrinks to fit, up to two lines. */}
      <Text numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.65} style={[styles.title, { color: palette.text }]}>{name}</Text>
    </Pressable>
  );
  const progress = onExercise ? (
    <ExerciseSegments exercises={exercises} currentId={currentId} done={done} total={total} />
  ) : (
    <>
      {exercises.length > 0 ? <ExerciseSegments exercises={exercises} currentId={currentId} done={done} total={total} /> : null}
      <View style={[styles.progressText, largeText && styles.progressTextStacked]}>
        <Text style={[styles.mono, !largeText && styles.progressLine, { color: palette.textMuted }]}>{progressLine}</Text>
        {position && openOutline ? <Text style={[styles.mono, styles.allLink, { color: palette.accentStrong }]}>{t('simple.allExercisesLink')}</Text> : null}
      </View>
    </>
  );
  return (
    <View style={[styles.wrap, { borderBottomColor: palette.border }]}>
      {largeText ? (
        /* Large text / max UI zoom: toolbar row (back, stopwatch, menu) stays crisp and full-width title sits right below so words never split mid-syllable. */
        <>
          <View style={styles.toolbarRow}>
            <IconButton icon="arrow-back" tone="plain" label={t(onBack ? 'liveWorkout.overview' : 'common.back')} onPress={onBack ?? onLeave} />
            <View style={styles.trailing}>
              <WorkoutStopwatch startedAt={startedAt} size={15} bare />
              <IconButton icon="ellipsis-horizontal" tone="plain" label={t('workout.menu')} onPress={onMenu} />
            </View>
          </View>
          {titleBlock}
        </>
      ) : (
        <View style={styles.topRow}>
          <View style={styles.leading}>
            <IconButton icon="arrow-back" tone="plain" label={t(onBack ? 'liveWorkout.overview' : 'common.back')} onPress={onBack ?? onLeave} />
            {titleBlock}
          </View>
          <View style={styles.trailing}>
            <WorkoutStopwatch startedAt={startedAt} size={15} bare />
            <IconButton icon="ellipsis-horizontal" tone="plain" label={t('workout.menu')} onPress={onMenu} />
          </View>
        </View>
      )}
      {onExercise ? <View accessible={false} style={styles.segmentsOnly}>{progress}</View> : position && openOutline ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${progressLine}. ${t('simple.allExercises')}`}
          hitSlop={{ top: 8, bottom: 8 }}
          onPress={() => { tapFeedback(); openOutline(); }}
          style={({ pressed }) => [styles.progress, pressed && { opacity: 0.72 }]}
        >
          {progress}
        </Pressable>
      ) : (
        <View style={styles.progress}>
          {exercises.length > 0 ? <ExerciseSegments exercises={exercises} currentId={currentId} done={done} total={total} /> : null}
          <View style={styles.progressText}>
            <Text accessibilityLabel={progressLine} style={[styles.mono, { color: palette.textMuted }]}>{progressLine}</Text>
            {onEdit ? (
              <Pressable accessibilityRole="button" accessibilityState={{ selected: editing }} hitSlop={{ top: 12, bottom: 12, left: 12, right: 8 }}
                onPress={() => { tapFeedback(); onEdit(); }} style={({ pressed }) => [styles.edit, pressed && { opacity: 0.6 }]}>
                <Text style={[styles.mono, { color: palette.accentStrong }]}>{t(editing ? 'simple.done' : 'simple.edit')}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      )}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  wrap: { gap: 2, borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: 6 },
  topRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  toolbarRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  leading: { flexDirection: 'row', flexGrow: 1, flexShrink: 1, flexBasis: 176, minWidth: 0, alignItems: 'center', gap: spacing.sm },
  trailing: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 0 },
  middle: { flex: 1, minWidth: 0, justifyContent: 'center', minHeight: 42 },
  middleFull: { width: '100%', justifyContent: 'center', minHeight: 36, paddingHorizontal: spacing.xs },
  title: { fontFamily: fonts.display, fontSize: 21, lineHeight: 24, textTransform: 'uppercase' },
  edit: { minHeight: 36, justifyContent: 'center', paddingLeft: spacing.md, marginLeft: 'auto' },
  segmentsOnly: { paddingTop: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  titleShrink: { flexShrink: 1 },
  progress: { gap: 4, paddingVertical: 2, minHeight: 28, justifyContent: 'center' },
  progressInlineRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  segmentsFlex: { flex: 1, minWidth: 0 },
  progressText: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: spacing.sm, rowGap: spacing.xs },
  progressTextStacked: { flexDirection: 'column', flexWrap: 'nowrap', alignItems: 'flex-start' },
  progressLine: { flexGrow: 1, flexShrink: 1, flexBasis: 160 },
  allLink: { flexShrink: 0 },
  mono: { fontFamily: fonts.monoSemibold, fontSize: 12, lineHeight: 16, letterSpacing: 0.7, textTransform: 'uppercase' },
});
