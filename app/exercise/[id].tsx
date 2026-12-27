import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { Exercise } from '../../src/db/schema';
import { openReferenceVideo, ReferenceLinkSheet } from '../../src/features/exercises/ReferenceLinkSheet';
import { movementTagLabel } from '../../src/features/exercises/ClassificationChoices';
import { exerciseMovementTags } from '../../src/features/exercises/movementCatalog';
import { getExerciseById, setExerciseFavourite } from '../../src/features/exercises/repository';
import { canTransfer, deleteExerciseWithHistory, getExerciseUsage, hideExercise, metricAfterTransfer, transferExerciseHistory, type ExerciseUsage } from '../../src/features/exercises/lifecycle';
import { ExercisePicker, type ExerciseChoice } from '../../src/features/exercises/ExercisePicker';
import { HistoryRow } from '../../src/features/exercises/HistoryRow';
import { ExerciseImagesSection } from '../../src/features/exercises/ExerciseImages';
import { exerciseGoalMeasure } from '../../src/domain/dailyGoals';
import { ExerciseGoalsSection } from '../../src/features/dailyGoals/ExerciseGoalsSection';
import { ExerciseRetestSection } from '../../src/features/retests/ExerciseRetestSection';
import { useRetestSheet } from '../../src/features/retests/RetestSheet';
import { RetestToast } from '../../src/features/retests/RetestToast';
import { ExerciseProgressionsSection } from '../../src/features/progressions/ExerciseProgressionsSection';
import { addExerciseToWorkout, getActiveWorkout, startWorkout } from '../../src/features/session/repository';
import { getExerciseCycle, getExerciseEstimate, getExerciseOneRepMax, getExerciseHistory, getExerciseHistoryOverview, getExerciseRecordSummary, getExerciseRepsAtLoad, getExerciseWeekStats, type ExerciseHistoryOverview, type ExerciseHistorySession } from '../../src/features/analytics/repository';
import type { ExerciseRecordBreakdown, ExerciseRecordSummary } from '../../src/features/analytics/records';
import type { RepsAtLoadGroup } from '../../src/features/analytics/repsAtLoad';
import { RepsAtLoadCard } from '../../src/features/analytics/components/RepsAtLoadCard';
import { bandsById, describeSetBands, useEquipment } from '../../src/features/equipment/useEquipment';
import { Paged } from '../../src/shared/components/paging';
import { formatRecordValue } from '../../src/features/analytics/recordLabels';
import type { ExerciseEstimate, OneRepMaxEstimate } from '../../src/features/analytics/estimates';
import { StatRow, StatTile } from '../../src/features/analytics/components/StatTiles';
import type { ExerciseCycle, ExerciseWeek } from '../../src/features/analytics/mobility';
import { formatMinutes, formatNumber } from '../../src/shared/utils/format';
import { formatRpe } from '../../src/domain';
import { poseDetectionAvailable } from '../../src/features/pose/detectPose';
import { countPoseCapturesForExercise } from '../../src/features/pose/repository';
import { ActionButton, Body, Chip, FooterAction, Icon, IconButton, Card, Label, ListGroup, ListRow, PageHeading, Screen, SectionTitle, SegmentedControl, Sheet, SkeletonCard, SkeletonList, SwitchRow, Text, Toast } from '../../src/shared/components/ui';
import type { PairScope } from '../../src/domain/setPairs';
import { useTheme } from '../../src/shared/theme/ThemeProvider';
import { fonts } from '../../src/shared/theme/typography';
import { linkHost } from '../../src/shared/utils/url';
import { useScaledStyles } from '../../src/shared/theme/useScaledStyles';
import { goBack } from '../../src/shared/navigation/goBack';
import { radii } from '../../src/shared/theme/tokens';

function readList(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

/** Sessions listed on the page; the rest are one tap away in the full history. */
const HISTORY_SHOWN = 5;

export default function ExerciseRoute() {
  const styles = useScaledStyles(baseStyles);
  const { id, notice } = useLocalSearchParams<{ id: string; notice?: string }>();
  const { t, i18n } = useTranslation();
  const { palette } = useTheme();
  const [exercise, setExercise] = useState<Exercise | null>(null);
  const [loading, setLoading] = useState(true);
  const [week, setWeek] = useState<ExerciseWeek | null>(null);
  const [cycle, setCycle] = useState<{ current: ExerciseCycle | null; previous: ExerciseCycle | null } | null>(null);
  const [estimate, setEstimate] = useState<ExerciseEstimate | null>(null);
  const [oneRepMax, setOneRepMax] = useState<OneRepMaxEstimate | null>(null);
  // The load the estimated max is read at; null follows the most recent set.
  const estimateLoad = useRef<number | null>(null);
  // Chips of the estimate's loads: where each sits, so the chosen one is scrolled into view.
  const estimateChips = useRef<ScrollView>(null);
  const estimateChipX = useRef(new Map<number, number>());
  const [records, setRecords] = useState<ExerciseRecordBreakdown | null>(null);
  const { catalog } = useEquipment();
  const [editingReference, setEditingReference] = useState(false);
  const [history, setHistory] = useState<ExerciseHistorySession[]>([]);
  const [overview, setOverview] = useState<ExerciseHistoryOverview | null>(null);
  const [poseCount, setPoseCount] = useState(0);
  const [pairScope, setPairScope] = useState<PairScope>('average');
  // Read by the loaders (never during render), so a refocus reloads with the side view on screen.
  const scopeRef = useRef<PairScope>('average');
  const scopedRequest = useRef(0);
  const [loadProgress, setLoadProgress] = useState<RepsAtLoadGroup[]>([]);
  const [usage, setUsage] = useState<ExerciseUsage | null>(null);
  // Removal: 'choose' offers hide or delete, 'delete' asks once more before deleting history.
  const [removal, setRemoval] = useState<'choose' | 'delete' | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferTo, setTransferTo] = useState<ExerciseChoice | null>(null);
  const [deleteSource, setDeleteSource] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(notice ?? null);
  const [retestVersion, setRetestVersion] = useState(0);
  const reloadRetest = () => setRetestVersion((value) => value + 1);
  const retests = useRetestSheet(reloadRetest);

  /** Loads that depend on the side view (L/R average, one side, sets without side). */
  const loadScoped = useCallback(async (found: Exercise, scope: PairScope) => {
    const request = ++scopedRequest.current;
    // Mobility and stretching count their own week from the first day trained; the rest the last 7 days.
    const mobility = [found.category, ...readList(found.extraCategories)].includes('mobility');
    const [cycle, week, estimate, records, progress, oneRm] = await Promise.all([
      mobility ? getExerciseCycle(found.id, undefined, scope).catch(() => null) : null,
      mobility ? null : getExerciseWeekStats(found.id, found.metric, undefined, scope).catch(() => null),
      getExerciseEstimate(found.id, undefined, scope, estimateLoad.current).catch(() => null),
      getExerciseRecordSummary(found.id, scope).catch(() => null),
      found.metric === 'reps' || found.metric === 'reps_load' ? getExerciseRepsAtLoad(found.id, scope).catch(() => []) : [],
      found.metric === 'reps' || found.metric === 'reps_load' ? getExerciseOneRepMax(found.id, undefined, scope).catch(() => null) : null,
    ]);
    // A newer side view was chosen while this one loaded: its results win.
    if (request !== scopedRequest.current) return;
    if (mobility) setCycle(cycle); else setWeek(week);
    setEstimate(estimate);
    setOneRepMax(oneRm);
    setRecords(records);
    setLoadProgress(progress);
  }, []);

  const reload = useCallback(async () => {
    const found = await getExerciseById(id).catch(() => null);
    setExercise(found);
    setLoading(false);
    if (!found) return;
    const [, history, overview, usage, poses] = await Promise.all([
      loadScoped(found, scopeRef.current),
      getExerciseHistory(found.id, HISTORY_SHOWN).catch(() => []),
      getExerciseHistoryOverview(found.id).catch(() => null),
      getExerciseUsage(found.id).catch(() => null),
      countPoseCapturesForExercise(found.id).catch(() => 0),
    ]);
    setHistory(history);
    setOverview(overview);
    setUsage(usage);
    setPoseCount(poses);
  }, [id, loadScoped]);

  useFocusEffect(useCallback(() => { void reload(); }, [reload]));

  const changeScope = (scope: PairScope) => {
    scopeRef.current = scope;
    setPairScope(scope);
    if (exercise) void loadScoped(exercise, scope);
  };

  const beginWithExercise = async () => {
    if (!exercise || busy) return;
    setBusy(true);
    try {
      const active = await getActiveWorkout();
      const workoutId = active?.id ?? await startWorkout();
      await addExerciseToWorkout(workoutId, exercise.id);
      router.push({ pathname: '/workout/[id]', params: { id: workoutId } });
    } catch {
      setToast(t('exerciseManage.addError'));
    } finally {
      setBusy(false);
    }
  };

  const hide = async () => {
    if (!exercise || busy) return;
    setBusy(true);
    try {
      await hideExercise(exercise.id);
      setRemoval(null);
      goBack({ pathname: '/programs', params: { view: 'exercises' } });
    } catch {
      setRemoval(null);
      setToast(t('exerciseManage.hideError'));
    } finally {
      setBusy(false);
    }
  };

  const deleteAll = async () => {
    if (!exercise || busy) return;
    setBusy(true);
    try {
      await deleteExerciseWithHistory(exercise.id);
      setRemoval(null);
      goBack({ pathname: '/programs', params: { view: 'exercises' } });
    } catch {
      setRemoval(null);
      setToast(t('exerciseManage.deleteError'));
      void reload();
    } finally {
      setBusy(false);
    }
  };

  const transfer = async () => {
    if (!exercise || !transferTo || busy) return;
    setBusy(true);
    try {
      await transferExerciseHistory(exercise.id, transferTo.id, { deleteSource });
      const target = transferTo;
      setTransferTo(null);
      router.replace({ pathname: '/exercise/[id]', params: { id: target.id, notice: t('exerciseManage.transferred', { name: target.name }) } });
    } catch {
      setTransferTo(null);
      setToast(t('exerciseManage.transferError'));
      void reload();
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Screen><SkeletonCard lines={3} /><SkeletonList rows={4} /></Screen>;
  if (!exercise) return <Screen><PageHeading title={t('details.exercise')} subtitle={t('library.empty')} /></Screen>;
  const goalMeasure = exerciseGoalMeasure(exercise.metric);

  const cues = readList(exercise.cues);
  const equipment = readList(exercise.equipment);
  const muscles = readList(exercise.primaryMuscles);
  const extraCategories = readList(exercise.extraCategories).filter((item) => item !== exercise.category);
  const movementTags = exerciseMovementTags(exercise);
  const kind = exercise.level ? t('progression.level', { number: exercise.level }) : exercise.isCustom ? t('exercise.custom') : t('exercise.foundation');
  const scopeTitle = t('exerciseAnalytics.scope', { defaultValue: i18n.language.startsWith('it') ? 'Vista' : 'View' });
  const scopeLabels: Record<PairScope, string> = {
    average: t('exerciseAnalytics.average', { defaultValue: i18n.language.startsWith('it') ? 'Media L/R' : 'L/R average' }),
    left: t('exerciseAnalytics.left', { defaultValue: 'L' }),
    right: t('exerciseAnalytics.right', { defaultValue: 'R' }),
    legacy: t('exerciseAnalytics.legacy', { defaultValue: i18n.language.startsWith('it') ? 'Senza lato' : 'Without side' }),
  };
  // Side views only mean something for an exercise done one side at a time (or logged that way before).
  const lateral = exercise.unilateral === true || overview?.sided === true;
  const hasSidelessSets = overview?.sideless === true;
  const sessionCount = Math.max(overview?.sessions ?? 0, history.length);
  const scopeOptions = (['average', 'left', 'right', ...(hasSidelessSets ? ['legacy' as const] : [])] as PairScope[]);
  const compareTitle = t('exerciseAnalytics.compareSides', { defaultValue: i18n.language.startsWith('it') ? 'Confronto L/R' : 'Compare L/R' });
  const compareBody = t('exerciseAnalytics.compareSidesBody', { defaultValue: i18n.language.startsWith('it') ? 'Confronta le due serie sulla stessa scala.' : 'Compare both sides on the same scale.' });
  return (
    <Screen
      footer={(
        <>
          <FooterAction icon="create-outline" label={t('exercise.editShort')} secondary onPress={() => router.push({ pathname: '/exercise/new', params: { edit: exercise.id } })} />
          <FooterAction icon="add" label={t('exercise.addToWorkout')} disabled={busy} onPress={() => void beginWithExercise()} />
        </>
      )}
      overlay={<><Toast message={toast} onHide={() => setToast(null)} /><RetestToast retests={retests} onChange={reloadRetest} bottomOffset={72} /></>}
    >
      <PageHeading
        title={exercise.name}
        subtitle={[[exercise.category, ...extraCategories].map((category) => t(`library.category.${category}`)).join(' + '), t(`metric.${exercise.metric}`), kind].join(' · ')}
        action={
          <IconButton
            icon={exercise.favourite ? 'star' : 'star-outline'}
            label={exercise.favourite ? t('library.removeFavourite') : t('library.addFavourite')}
            onPress={() => void setExerciseFavourite(exercise.id, !exercise.favourite).then(reload)}
          />
        }
      />

      {lateral ? <View style={styles.section}>
        <SectionTitle title={scopeTitle} />
        <SegmentedControl<PairScope>
          value={scopeOptions.includes(pairScope) ? pairScope : 'average'}
          options={scopeOptions.map((value) => ({ value, label: scopeLabels[value] }))}
          onChange={changeScope}
        />
      </View> : null}

      {cycle ? (
        <View style={styles.section}>
          <SectionTitle title={t('exerciseCycle.title')} />
          {cycle.current ? (
            <>
              <Body>{t('exerciseCycle.progress', {
                day: cycle.current.day,
                start: cycle.current.start.toLocaleDateString(i18n.language, { weekday: 'short', day: 'numeric', month: 'short' }),
                end: new Date(cycle.current.end.getTime() - 1).toLocaleDateString(i18n.language, { weekday: 'short', day: 'numeric', month: 'short' }),
              })}</Body>
              <StatRow>
                {cycle.current.seconds !== null ? <StatTile value={formatMinutes(cycle.current.seconds)} label={t('mobilityStats.exerciseTime')} /> : null}
                <StatTile value={String(cycle.current.sets)} label={t('mobilityStats.exerciseSets', { count: cycle.current.sets })} />
                <StatTile value={String(cycle.current.sessions)} label={t('mobilityStats.exerciseSessions', { count: cycle.current.sessions })} />
              </StatRow>
            </>
          ) : (
            <Body>{t('exerciseCycle.none')}</Body>
          )}
          {cycle.previous ? (
            <Body>{t('exerciseCycle.previous', {
              start: cycle.previous.start.toLocaleDateString(i18n.language, { day: 'numeric', month: 'short' }),
              value: cycle.previous.seconds !== null ? formatMinutes(cycle.previous.seconds) : t('exerciseCycle.sets', { count: cycle.previous.sets }),
              count: cycle.previous.sessions,
            })}</Body>
          ) : null}
        </View>
      ) : null}

      {week ? (
        <View style={styles.section}>
          <SectionTitle title={t('mobilityStats.exerciseTitle')} />
          {week.sets === 0 ? (
            <Body>{t('mobilityStats.exerciseNone')}</Body>
          ) : (
            <StatRow>
              <StatTile value={String(week.sets)} label={t('mobilityStats.exerciseSets', { count: week.sets })} />
              <StatTile value={week.rated > 0 ? String(week.hard) : '—'} label={t('hardSets.label', { count: week.hard })} />
              <StatTile value={String(week.sessions)} label={t('mobilityStats.exerciseSessions', { count: week.sessions })} />
              {week.seconds !== null ? <StatTile value={formatMinutes(week.seconds)} label={t('mobilityStats.exerciseTime')} /> : null}
            </StatRow>
          )}
        </View>
      ) : null}

      {records && (records.bestAmount !== null || records.assisted.length > 0) ? (
        <View style={styles.section}>
          <SectionTitle title={t('records.title')} />
          {records.bestAmount !== null ? (
            <RecordStats name={t('records.withoutBands')} records={records} metric={exercise.metric} />
          ) : null}
          {records.assisted.length > 0 ? (
            <>
              <Label>{t('records.withBands')}</Label>
              <Paged items={records.assisted} pageSize={4} resetKey={`${exercise.id}:${pairScope}`}>
                {(groups) => {
                  const byId = catalog ? bandsById(catalog) : new Map();
                  return (
                    <ListGroup>
                      {groups.map((group) => (
                        <AssistedRecordRow
                          key={group.key}
                          name={group.conditions.map((condition) => (
                            condition.bands.length === 0 ? t('records.withoutBands')
                              : condition.assistKg !== null ? t('bands.assist', { value: formatNumber(condition.assistKg) })
                                : describeSetBands(condition, byId, t)!.text
                          )).join(' / ')}
                          records={group}
                          metric={exercise.metric}
                        />
                      ))}
                    </ListGroup>
                  );
                }}
              </Paged>
            </>
          ) : null}
        </View>
      ) : null}

      {exercise.metric === 'reps' || exercise.metric === 'reps_load' ? <RepsAtLoadCard key={exercise.id} groups={loadProgress} /> : null}

      <View style={styles.section}>
        <SectionTitle title={t('exerciseManage.history')} />
        {history.length > 0 ? (
          <View style={[styles.history, { backgroundColor: palette.surface, borderColor: palette.border }]}>
            {history.slice(0, HISTORY_SHOWN).map((session, index) => (
              <HistoryRow key={session.workoutId} session={session} older={history[index + 1]} exerciseId={exercise.id} metric={exercise.metric} locale={i18n.language} first={index === 0} />
            ))}
            {sessionCount > HISTORY_SHOWN ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push({ pathname: '/exercise/history/[id]', params: { id: exercise.id } })}
                style={({ pressed }) => [styles.historyMore, { borderTopColor: palette.border, opacity: pressed ? 0.6 : 1 }]}
              >
                <Text style={[styles.historyMoreText, { color: palette.accentStrong }]}>{t('exerciseManage.allHistory', { count: sessionCount })}</Text>
                <Icon name="chevron-forward" size={16} color={palette.accentStrong} />
              </Pressable>
            ) : null}
          </View>
        ) : <Body>{t('exerciseManage.historyEmpty')}</Body>}
        {history.length > 0 ? (
          <ListGroup>
            <ListRow icon="analytics-outline" title={t('exerciseManage.fullAnalysis')} subtitle={t('exerciseManage.fullAnalysisBody')} onPress={() => router.push({ pathname: '/stats', params: { exerciseId: exercise.id, pairScope } })} />
            {lateral ? <ListRow icon="git-branch-outline" title={compareTitle} subtitle={compareBody} onPress={() => router.push({ pathname: '/stats', params: { exerciseId: exercise.id, pairScope: 'comparison' } })} /> : null}
          </ListGroup>
        ) : null}

      </View>

      {estimate ? (
        <View style={styles.section}>
          <SectionTitle title={t('estimate.title')} />
          {estimate.latest ? (
            <>
              <StatRow>
                <StatTile
                  value={formatEstimate(estimate.kind, estimate.latest.value)}
                  label={`${t('estimate.latest')} · ${t(estimate.kind === 'reps' ? 'estimate.sourceReps' : 'estimate.sourceHold', { done: estimate.kind === 'reps' ? estimate.latest.done : formatMinutes(estimate.latest.done), rpe: formatRpe(estimate.latest.rpe) })}`}
                />
                {estimate.recentBest ? <StatTile value={formatEstimate(estimate.kind, estimate.recentBest.value)} label={t('estimate.recentBest')} /> : null}
              </StatRow>
              {estimate.conditions.length > 1 ? (
                // Which load the estimate is read at: every trained net load, lowest (most help) to highest.
                <ScrollView
                  ref={estimateChips}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.estimateChips}
                  onContentSizeChange={() => {
                    const chosen = estimate.selectedNetLoadKg;
                    const x = chosen === null ? undefined : [...estimateChipX.current].find(([kg]) => Math.abs(kg - chosen) < 0.05)?.[1];
                    if (x !== undefined) estimateChips.current?.scrollTo({ x: Math.max(0, x - 24), animated: false });
                  }}
                >
                  {estimate.conditions.map((kg) => (
                    <View key={kg} onLayout={(event) => { estimateChipX.current.set(kg, event.nativeEvent.layout.x); }}>
                    <Chip
                      label={kg === 0 ? t('repsAtLoad.zeroShort') : kg < 0 ? t('repsAtLoad.assistedShort', { weight: formatNumber(-kg) }) : `+${formatNumber(kg)}`}
                      accessibilityLabel={kg === 0 ? t('estimate.bodyOnly') : kg > 0 ? t('estimate.atLoad', { value: formatNumber(kg) }) : t('estimate.withHelp', { value: formatNumber(-kg) })}
                      selected={estimate.selectedNetLoadKg !== null && Math.abs(kg - estimate.selectedNetLoadKg) < 0.05}
                      onPress={() => {
                        estimateLoad.current = kg;
                        void getExerciseEstimate(exercise.id, undefined, pairScope, kg).then(setEstimate).catch(() => undefined);
                      }}
                    />
                    </View>
                  ))}
                </ScrollView>
              ) : null}
              {estimate.selectedNetLoadKg !== null ? (
                <Body>{estimate.selectedNetLoadKg > 0
                  ? t('estimate.atLoad', { value: formatNumber(estimate.selectedNetLoadKg) })
                  : estimate.selectedNetLoadKg < 0 ? t('estimate.withHelp', { value: formatNumber(-estimate.selectedNetLoadKg) }) : t('estimate.bodyOnly')}</Body>
              ) : null}
              <Body>{t('estimate.body')}</Body>
              {estimate.condition === null ? (
                <ListGroup>
                  <ListRow
                    icon="stats-chart-outline"
                    title={t('estimate.seeTrend')}
                    onPress={() => router.push({ pathname: '/stats', params: { exerciseId: exercise.id, metric: estimate.kind === 'reps' ? 'estMaxReps' : 'estMaxHold', pairScope } })}
                  />
                </ListGroup>
              ) : null}
            </>
          ) : <Body>{t('estimate.hint')}</Body>}
        </View>
      ) : null}

      {oneRepMax?.latest ? (
        <View style={styles.section}>
          <SectionTitle title={t('oneRm.title')} />
          <StatRow>
            <StatTile
              value={`${formatNumber(Math.round(oneRepMax.latest.value * 10) / 10)} kg`}
              label={`${t('estimate.latest')} · ${t(oneRepMax.latest.rpe !== null ? 'oneRm.sourceRpe' : 'oneRm.source', { reps: oneRepMax.latest.reps, load: formatNumber(Math.round(oneRepMax.latest.loadKg * 10) / 10), rpe: oneRepMax.latest.rpe !== null ? formatRpe(oneRepMax.latest.rpe) : '' })}`}
            />
            {oneRepMax.best && oneRepMax.best.value > oneRepMax.latest.value + 0.05 ? <StatTile value={`${formatNumber(Math.round(oneRepMax.best.value * 10) / 10)} kg`} label={t('oneRm.best')} /> : null}
          </StatRow>
          {oneRepMax.vsBodyKg !== null ? (
            <Body>{oneRepMax.vsBodyKg >= 0 ? t('oneRm.addable', { value: formatNumber(oneRepMax.vsBodyKg) }) : t('oneRm.needsHelp', { value: formatNumber(-oneRepMax.vsBodyKg) })}</Body>
          ) : null}
          <Body>{t('oneRm.body')}</Body>
          {exercise.metric === 'reps_load' ? (
            <ListGroup>
              <ListRow icon="stats-chart-outline" title={t('estimate.seeTrend')} onPress={() => router.push({ pathname: '/stats', params: { exerciseId: exercise.id, metric: 'bestE1rm', pairScope } })} />
            </ListGroup>
          ) : null}
        </View>
      ) : null}

      <ExerciseGoalsSection key={`goals-${exercise.id}`} exerciseId={exercise.id} exerciseName={exercise.name} measure={goalMeasure} />

      <ExerciseRetestSection key={`retest-${exercise.id}`} exerciseId={exercise.id} name={exercise.name} metric={exercise.metric} version={retestVersion} onOpen={retests.open} />
      {retests.sheet}

      <ExerciseProgressionsSection key={`progressions-${exercise.id}`} exerciseId={exercise.id} exerciseName={exercise.name} metric={exercise.metric} />

      <View style={styles.section}>
        <SectionTitle title={t('exercise.form')} />
        {cues.length > 0 ? (
            <View style={[styles.cues, { backgroundColor: palette.surface, borderColor: palette.border }]}>
              {cues.map((cue) => (
                <View key={cue} style={styles.cue}>
                  <Icon name="checkmark-circle-outline" size={18} color={palette.accentStrong} />
                  <Body style={styles.cueText}>{cue}</Body>
                </View>
              ))}
            </View>
        ) : null}
        {muscles.length > 0 || equipment.length > 0 ? (
          <View style={styles.tags}>
            {muscles.map((muscle) => <Tag key={`m-${muscle}`} icon="body-outline" label={muscle.replaceAll('-', ' ')} />)}
            {equipment.map((item) => <Tag key={`e-${item}`} icon="construct-outline" label={item.replaceAll('-', ' ')} />)}
          </View>
        ) : null}
        <ListGroup>
          {exercise.demoUrl ? (
            <ListRow
              icon="play-circle"
              title={t('logger.referenceOpen')}
              subtitle={linkHost(exercise.demoUrl)}
              onPress={() => openReferenceVideo(exercise.demoUrl!)}
              trailing={<IconButton icon="create-outline" label={t('logger.reference')} tone="plain" size={36} onPress={() => setEditingReference(true)} />}
            />
          ) : (
            <ListRow icon="link" title={t('exercise.addReference')} subtitle={t('exercise.referenceBody')} onPress={() => setEditingReference(true)} />
          )}
        </ListGroup>
        <ExerciseImagesSection key={`images-${exercise.id}`} exerciseId={exercise.id} />
      </View>

      {/* Pose analyses of this exercise: open them to compare or manage, or add one already linked. */}
      {poseDetectionAvailable || poseCount > 0 ? (
        <View style={styles.section}>
          <SectionTitle title={t('poseLink.exerciseRow')} />
          <ListGroup>
            {poseCount > 0 ? (
              <ListRow icon="scan-outline" title={t('poseLink.exerciseOpen', { count: poseCount })} subtitle={t('poseLink.exerciseOpenBody')} onPress={() => router.push({ pathname: '/pose/[positionId]', params: { positionId: 'free', exerciseId: exercise.id } })} />
            ) : null}
            {poseDetectionAvailable ? (
              <ListRow icon="add-circle-outline" title={t('poseLink.exerciseNew')} subtitle={poseCount > 0 ? undefined : t('poseLink.exerciseNewBody')} onPress={() => router.push({ pathname: '/pose/new', params: { positionId: 'free', exerciseId: exercise.id } })} />
            ) : null}
          </ListGroup>
        </View>
      ) : null}

      <View style={styles.section}>
        <SectionTitle title={t('exerciseManage.manage')} />
        <ListGroup>
          <ListRow
            icon="layers-outline"
            title={t('movement.classification')}
            subtitle={`${t('movement.groupTitle')}: ${exercise.movementGroup ? t(`movement.groups.${exercise.movementGroup}`) : t('movement.none')} · ${t('exerciseGrouping.tagsTitle')}: ${movementTags.length ? movementTags.map((tag) => movementTagLabel(tag, t)).join(', ') : t('movement.none')}`}
            onPress={() => router.push({ pathname: '/exercise/new', params: { edit: exercise.id } })}
          />
          {exercise.chainId ? (
            <ListRow icon="git-branch-outline" title={t('exercise.viewProgression')} onPress={() => router.push({ pathname: '/skill/[chainId]', params: { chainId: exercise.chainId! } })} />
          ) : null}
          <ListRow icon="speedometer-outline" title={t('vbt.historyAction')} onPress={() => router.push({ pathname: '/vbt/exercise/[exerciseId]', params: { exerciseId: exercise.id } } as never)} />
          <ListRow icon="git-merge-outline" title={t('exerciseManage.transfer')} subtitle={t('exerciseManage.transferBody')} onPress={() => setTransferOpen(true)} />
          <ListRow icon="trash-outline" tint={palette.warning} title={t('exerciseManage.remove')} subtitle={t('exerciseManage.removeBody')} onPress={() => setRemoval('choose')} />
        </ListGroup>
      </View>

      {editingReference ? (
        <ReferenceLinkSheet
          visible
          exerciseId={exercise.id}
          exerciseName={exercise.name}
          currentUrl={exercise.demoUrl}
          onClose={() => setEditingReference(false)}
          onSaved={() => { setEditingReference(false); void reload(); }}
        />
      ) : null}

      <Sheet
        visible={removal === 'choose'}
        onClose={() => setRemoval(null)}
        title={t('exerciseManage.removeTitle', { name: exercise.name })}
        body={usage && usage.sets > 0 ? t('exerciseManage.removeUsage', { count: usage.sets, workouts: usage.workouts }) : t('exerciseManage.removeUnused')}
      >
        {usage && usage.sets > 0 ? (
          <>
            <ActionButton icon="eye-off-outline" label={t('exerciseManage.hide')} secondary disabled={busy} onPress={() => void hide()} />
            <Body style={styles.choiceHint}>{t('exerciseManage.hideBody')}</Body>
            <ActionButton icon="trash-outline" label={t('exerciseManage.deleteAll')} variant="danger" onPress={() => setRemoval('delete')} />
          </>
        ) : (
          <ActionButton icon="trash-outline" label={t('exerciseManage.deleteNow')} variant="danger" disabled={busy} onPress={() => void deleteAll()} />
        )}
        <ActionButton label={t('common.cancel')} variant="ghost" onPress={() => setRemoval(null)} />
      </Sheet>

      <Sheet visible={removal === 'delete'} onClose={() => setRemoval(null)} title={t('exerciseManage.deleteTitle', { name: exercise.name })} body={t('exerciseManage.deleteBody')}>
        <ActionButton icon="trash-outline" label={t('exerciseManage.deleteConfirm')} variant="danger" disabled={busy} onPress={() => void deleteAll()} />
        <ActionButton label={t('common.cancel')} secondary onPress={() => setRemoval(null)} />
      </Sheet>

      <ExercisePicker
        visible={transferOpen}
        title={t('exerciseManage.transferPick')}
        subtitle={t('exerciseManage.transferPickBody')}
        include={(choice) => choice.id !== exercise.id && canTransfer(exercise.metric, choice.metric)}
        onChoose={(choice) => { setTransferOpen(false); setDeleteSource(true); setTransferTo(choice); }}
        onClose={() => setTransferOpen(false)}
      />

      {transferTo ? (
        <Sheet
          visible
          onClose={() => setTransferTo(null)}
          title={t('exerciseManage.transferTitle')}
          body={usage && usage.sets > 0
            ? t('exerciseManage.transferSummary', { count: usage.sets, workouts: usage.workouts, from: exercise.name, to: transferTo.name })
            : t('exerciseManage.transferNothing', { from: exercise.name, to: transferTo.name })}
        >
          <View style={[styles.transferPair, { backgroundColor: palette.surfaceMuted }]}>
            <Text numberOfLines={2} style={[styles.transferName, { color: palette.textMuted }]}>{exercise.name}</Text>
            <Icon name="arrow-forward" size={18} color={palette.accentStrong} />
            <Text numberOfLines={2} style={[styles.transferName, { color: palette.text }]}>{transferTo.name}</Text>
          </View>
          {metricAfterTransfer(transferTo.metric, Boolean(usage?.hasLoad) || exercise.metric.endsWith('_load')) !== transferTo.metric ? (
            <View style={styles.transferNote}>
              <Icon name="barbell-outline" size={16} color={palette.accentStrong} />
              <Body style={styles.flex}>{t('exerciseManage.transferLoad', { to: transferTo.name })}</Body>
            </View>
          ) : null}
          <SwitchRow icon="trash-outline" title={t('exerciseManage.deleteSource', { name: exercise.name })} subtitle={t('exerciseManage.deleteSourceBody')} value={deleteSource} onChange={setDeleteSource} />
          <ActionButton icon="git-merge-outline" label={t('exerciseManage.transferConfirm')} disabled={busy} onPress={() => void transfer()} />
          <ActionButton label={t('common.cancel')} secondary onPress={() => setTransferTo(null)} />
        </Sheet>
      ) : null}

    </Screen>
  );
}

function formatEstimate(kind: ExerciseEstimate['kind'], value: number): string {
  return kind === 'reps' ? `${formatNumber(Math.round(value * 2) / 2)} reps` : formatMinutes(value);
}

function Tag({ label, icon }: { label: string; icon: 'body-outline' | 'construct-outline' }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  return (
    <View style={[styles.tag, { backgroundColor: palette.surfaceMuted }]}>
      <Icon name={icon} size={13} color={palette.textMuted} />
      <Text style={[styles.tagText, { color: palette.text }]}>{label}</Text>
    </View>
  );
}

function RecordStats({ name, records, metric }: { name: string; records: ExerciseRecordSummary; metric: string }) {
  const { t } = useTranslation();
  if (records.bestAmount === null) return null;
  return (
    <Card>
      <Label>{name}</Label>
      <StatRow flat>
        <StatTile
          value={formatRecordValue(metric === 'time' || metric === 'time_load' ? 'holdAtLoad' : 'repsAtLoad', records.bestAmount, metric, t)}
          label={t('records.bestAmount')}
        />
        {records.bestE1rm !== null ? <StatTile value={formatRecordValue('e1rm', records.bestE1rm, metric, t)} label={t('records.bestE1rm')} /> : null}
        {records.bestVolume !== null ? <StatTile value={formatRecordValue('volume', records.bestVolume, metric, t)} label={t('records.bestVolume')} /> : null}
      </StatRow>
      {records.repMaxes.length > 0 ? (
        <Body>{t('records.repMaxes')} · {records.repMaxes.map((item) => t('records.repMax', { reps: item.reps, load: formatNumber(item.loadKg) })).join(' · ')}</Body>
      ) : null}
    </Card>
  );
}

/** The records at one level of help, on one row: levels are compared by reading down the column of best sets. */
function AssistedRecordRow({ name, records, metric }: { name: string; records: ExerciseRecordSummary; metric: string }) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  if (records.bestAmount === null) return null;
  const details = [
    records.bestVolume !== null ? `${t('records.bestVolume')} ${formatRecordValue('volume', records.bestVolume, metric, t)}` : null,
    records.bestE1rm !== null ? `${t('records.bestE1rm')} ${formatRecordValue('e1rm', records.bestE1rm, metric, t)}` : null,
    records.repMaxes.length > 0 ? `${t('records.repMaxes')}: ${records.repMaxes.map((item) => t('records.repMax', { reps: item.reps, load: formatNumber(item.loadKg) })).join(' · ')}` : null,
  ].filter(Boolean).join('\n');
  return (
    <ListRow
      title={name}
      subtitle={details || undefined}
      trailing={<Text style={[styles.assistedBest, { color: palette.text }]}>{formatRecordValue(metric === 'time' || metric === 'time_load' ? 'holdAtLoad' : 'repsAtLoad', records.bestAmount, metric, t)}</Text>}
    />
  );
}

const baseStyles = StyleSheet.create({
  assistedBest: { fontFamily: fonts.display, fontSize: 22, lineHeight: 28, fontVariant: ['tabular-nums'] },
  estimateChips: { flexDirection: 'row', gap: 8, paddingRight: 8 },
  section: { gap: 10 },
  flex: { flex: 1 },
  history: { borderRadius: radii.control, borderWidth: 1, overflow: 'hidden' },
  historyMore: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 48, borderTopWidth: StyleSheet.hairlineWidth },
  historyMoreText: { fontFamily: fonts.semibold, fontSize: 14 },
  choiceHint: { marginTop: -4, marginBottom: 4 },
  transferPair: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: radii.control, paddingHorizontal: 16, paddingVertical: 14 },
  transferName: { flex: 1, fontFamily: fonts.semibold, fontSize: 16 },
  transferNote: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  cues: { borderRadius: radii.control, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 8 },
  cue: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 9 },
  cueText: { flex: 1 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 11, minHeight: 30, borderRadius: radii.pill },
  tagText: { fontFamily: fonts.medium, fontSize: 13, textTransform: 'capitalize' },
});
