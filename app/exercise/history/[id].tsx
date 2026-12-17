import { ShowMore, usePaged } from '../../../src/shared/components/paging';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import type { Exercise } from '../../../src/db/schema';
import { getExerciseHistory, type ExerciseHistorySession } from '../../../src/features/analytics/repository';
import { getExerciseById } from '../../../src/features/exercises/repository';
import { LoadError } from '../../../src/shared/components/LoadError';
import { Body, PageHeading, Screen, SectionTitle, SkeletonCard, SkeletonList } from '../../../src/shared/components/ui';
import { useTheme } from '../../../src/shared/theme/ThemeProvider';
import { useScaledStyles } from '../../../src/shared/theme/useScaledStyles';
import { HistoryRow } from '../../../src/features/exercises/HistoryRow';
import { radii } from '../../../src/shared/theme/tokens';

/** Every session of one exercise, grouped by month, newest first. */
export default function ExerciseHistoryRoute() {
  const styles = useScaledStyles(baseStyles);
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const { palette } = useTheme();
  const [exercise, setExercise] = useState<Exercise | null>(null);
  const [sessions, setSessions] = useState<ExerciseHistorySession[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(() => {
    let mounted = true;
    void Promise.all([getExerciseById(id), getExerciseHistory(id)]).then(
      ([found, history]) => {
        if (!mounted) return;
        setExercise(found);
        setSessions(history);
        setLoadFailed(false);
      },
      () => {
        if (mounted) setLoadFailed(true);
      },
    );
    return () => { mounted = false; };
  }, [id]);

  useFocusEffect(load);

  // Long histories render in pages of 40 sessions.
  const page = usePaged(sessions ?? [], 40);
  if (loadFailed) return <Screen><LoadError onRetry={() => { setLoadFailed(false); load(); }} /></Screen>;
  if (!sessions || !exercise) return <Screen><SkeletonCard lines={2} /><SkeletonList rows={5} /></Screen>;

  const months = new Map<string, ExerciseHistorySession[]>();
  for (const session of page.shown) {
    const key = session.startedAt.toLocaleDateString(i18n.language, { month: 'long', year: 'numeric' });
    months.set(key, [...(months.get(key) ?? []), session]);
  }
  const setCount = sessions.reduce((sum, session) => sum + session.sets.length, 0);

  return (
    <Screen>
      <PageHeading title={exercise.name} subtitle={`${t('exerciseManage.allHistory', { count: sessions.length })} · ${t('exerciseManage.sessionSets', { count: setCount })}`} />
      {sessions.length === 0 ? <Body>{t('exerciseManage.historyEmpty')}</Body> : null}
      {[...months].map(([month, items]) => (
        <View key={month} style={styles.month}>
          <SectionTitle title={month.charAt(0).toUpperCase() + month.slice(1)} />
          <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            {items.map((session, index) => <HistoryRow key={session.workoutId} session={session} older={sessions[sessions.indexOf(session) + 1]} exerciseId={exercise.id} metric={exercise.metric} locale={i18n.language} first={index === 0} />)}
          </View>
        </View>
      ))}
      <ShowMore remaining={page.remaining} onPress={page.more} />
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  month: { gap: 10 },
  card: { borderRadius: radii.control, borderWidth: 1, overflow: 'hidden' },
});
