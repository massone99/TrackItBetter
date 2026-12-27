import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { goalMatches, sameGoalTarget, type DailyGoal, type DailyGoalProgress, type GoalPeriod } from '../../domain/dailyGoals';
import { formatRpe } from '../../domain/rpe';
import { readHardRpe } from '../../shared/settings/preferences';
import { rowCategories } from '../analytics/summary';
import { goalsOf } from './repository';
import type { GoalChange } from '../../domain/tagGoals';
import { DailyGoalSheet } from './DailyGoalSheet';
import { useGoalText } from './DailyGoalViews';
import { useGoalT } from './period';
import { goalAmount, goalAmountUnit } from './labels';
import { listExercises } from '../exercises/repository';
import { exerciseMovementTags } from '../exercises/movementCatalog';
import { openExercisePage } from '../exercises/openExercise';
import { startMicroSession } from '../session/microSession';
import { useStartGuard } from '../session/useStartGuard';
import { Body, Chip, EmptyState, FooterAction, IconButton, Label, ListGroup, ListRow, PageHeading, ProgressMeter, Screen, SectionTitle, Text } from '../../shared/components/ui';
import { ShowMore, usePaged } from '../../shared/components/paging';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { fonts } from '../../shared/theme/typography';

type Choice = { id: string; name: string };

/** One goal of the day or the week: the total so far, where it came from, and the exercises that count toward it. */
export function GoalDetailPage({ period }: { period: GoalPeriod }) {
  const store = goalsOf(period);
  const tg = useGoalT(period);
  const styles = useScaledStyles(baseStyles);
  const { t, i18n } = useTranslation();
  const { palette } = useTheme();
  const goalText = useGoalText();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [progress, setProgress] = useState<DailyGoalProgress | null | undefined>(undefined);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [allGoals, setAllGoals] = useState<DailyGoal[]>([]);
  const [hardRpe, setHardRpe] = useState(readHardRpe);
  const [picked, setPicked] = useState<string[]>([]);
  const [editing, setEditing] = useState(false);
  const { block, sheet } = useStartGuard();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** `last`: the goal shown before a save that may have replaced it with another one. */
  const load = useCallback((last?: DailyGoal) => {
    void Promise.all([store.snapshot(), listExercises()]).then(([snapshot, all]) => {
      // An every-day goal set aside by a goal for today only: the page shows the one that counts today.
      const wanted = snapshot.goals.find((goal) => goal.id === id) ?? last;
      const found = snapshot.progress.find((item) => item.goal.id === id)
        ?? (wanted ? snapshot.progress.find((item) => sameGoalTarget(item.goal, wanted)) : undefined) ?? null;
      if (last && found && found.goal.id !== id) router.setParams({ id: found.goal.id });
      setProgress(found);
      setHardRpe(readHardRpe());
      setAllGoals(snapshot.goals);
      if (!found) return;
      // Exercises used today for this goal first, then favourites, then the rest by name.
      const usedToday = new Set(found.contributions.map((item) => item.exerciseId));
      const matching = all.filter((exercise) => goalMatches(found.goal, {
        exerciseId: exercise.id, categories: rowCategories(exercise), group: exercise.movementGroup, tags: exerciseMovementTags(exercise), mobilityMode: exercise.mobilityMode,
      }));
      matching.sort((a, b) => Number(usedToday.has(b.id)) - Number(usedToday.has(a.id)) || Number(b.favourite) - Number(a.favourite) || a.name.localeCompare(b.name));
      setChoices(matching.map((exercise) => ({ id: exercise.id, name: exercise.name })));
    }, () => setError(t('common.loadError')));
  }, [id, t, store]);
  useFocusEffect(useCallback(() => load(), [load]));

  const save = async (change: GoalChange) => {
    setEditing(false);
    try { await store.apply(change); } catch { setError(t('dailyGoals.saveError')); }
    load(progress?.goal);
  };
  const start = async () => {
    if (starting) return;
    setStarting(true);
    try {
      const result = await startMicroSession(picked);
      if ('active' in result) { block(result.active, () => void start()); return; }
      router.push({ pathname: '/workout/[id]', params: { id: result.workoutId } });
    } catch (reason) {
      setError(`${t('micro.error')} (${reason instanceof Error ? reason.message : String(reason)})`);
    } finally {
      setStarting(false);
    }
  };
  const page = usePaged(choices, 12, id);
  const toggle = (exerciseId: string) => setPicked((current) => (current.includes(exerciseId) ? current.filter((item) => item !== exerciseId) : [...current, exerciseId]));

  if (progress === undefined) return <Screen><PageHeading title={tg('title')} /><ActivityIndicator color={palette.accent} /></Screen>;
  if (progress === null) {
    return <Screen><PageHeading title={tg('title')} /><EmptyState icon="flag-outline" title={t('dailyGoals.notFound')} body={t('dailyGoals.emptyBody')} /></Screen>;
  }

  const { goal } = progress;
  const text = goalText(progress);
  return (
    <Screen
      footer={<FooterAction icon="flash-outline" label={starting ? t('programBuilder.starting') : picked.length === 0 ? t('dailyGoals.miniSession') : t('dailyGoals.startFor', { count: picked.length })} disabled={starting} onPress={() => (picked.length === 0 ? router.push('/micro-session') : void start())} />}
    >
      {sheet}
      <PageHeading
        title={text.name}
        subtitle={text.days ? `${text.days} · ${text.kind}` : text.kind}
        action={<IconButton icon="create-outline" label={t('dailyGoals.editTitle')} onPress={() => setEditing(true)} />}
      />
      {error ? <Body style={{ color: palette.warning }}>{error}</Body> : null}
      <View style={styles.total}>
        <View style={styles.totalRow}>
          <Text style={[styles.done, { color: progress.reached ? palette.success : palette.text }]}>{goalAmount(goal.measure, progress.done)}</Text>
          <Text style={[styles.of, { color: palette.textMuted }]}>{t('dailyGoals.of', { amount: goalAmountUnit(goal.measure, goal.target, t) })}</Text>
          <Text style={[styles.status, { color: progress.reached ? palette.success : palette.accentStrong }]}>
            {progress.reached
              ? progress.done > goal.target ? t('dailyGoals.reachedOver', { amount: goalAmountUnit(goal.measure, progress.done - goal.target, t) }) : t('dailyGoals.reachedShort')
              : text.remaining}
          </Text>
        </View>
        <ProgressMeter value={progress.done} total={goal.target} label={text.amount} tone={progress.reached ? 'success' : 'accent'} />
      </View>

      <SectionTitle title={t('dailyGoals.fromWhere')} />
      {progress.contributions.length === 0 ? (
        <Body>{goal.measure === 'hardSets' ? tg('nothingHardSets', { rpe: formatRpe(hardRpe) }) : tg(goal.measure === 'minutes' ? 'nothingMinutes' : 'nothingReps')}</Body>
      ) : (
        <ListGroup>
          {progress.contributions.map((item) => (
            <ListRow
              key={`${item.workoutId}:${item.exerciseId}`}
              title={`${item.exerciseName} · ${goalAmountUnit(goal.measure, item.amount, t)}`}
              subtitle={`${period === 'week' ? `${item.at.toLocaleDateString(i18n.language, { weekday: 'short' })} ` : ''}${item.at.toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' })} · ${item.workoutName}${goal.measure === 'hardSets' ? '' : ` · ${t('dailyGoals.sets', { count: item.sets })}`}`}
              onPress={() => openExercisePage(item.exerciseId)}
            />
          ))}
        </ListGroup>
      )}

      <SectionTitle title={t('dailyGoals.exercisesTitle')} />
      {choices.length === 0 ? <Body>{t('dailyGoals.noExercises')}</Body> : (
        <View style={styles.group}>
          <Label>{t('dailyGoals.pickHint')}</Label>
          <View style={styles.chips}>
            {page.shown.map((choice) => <Chip key={choice.id} label={choice.name} selected={picked.includes(choice.id)} icon={picked.includes(choice.id) ? 'checkmark' : undefined} onPress={() => toggle(choice.id)} />)}
          </View>
          <ShowMore remaining={page.remaining} onPress={page.more} />
        </View>
      )}
      <DailyGoalSheet period={period} key={editing ? `edit-${goal.id}` : 'closed'} visible={editing} initial={goal} goals={allGoals} onSave={(change) => void save(change)} onClose={() => setEditing(false)} />
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  total: { gap: 8 },
  totalRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8 },
  done: { fontFamily: fonts.display, fontSize: 36 },
  of: { fontSize: 16 },
  status: { flexGrow: 1, textAlign: 'right', fontSize: 14, fontFamily: fonts.semibold },
  group: { gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
