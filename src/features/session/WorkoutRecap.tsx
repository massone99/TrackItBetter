import { readHardRpe } from '../../shared/settings/preferences';
import { countHardSets } from '../../domain/hardSets';
import { ExerciseInolStrip } from './ExerciseInolStrip';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { getSessionRecords, getWorkoutMobilitySeconds, getWorkoutRecords } from '../analytics/repository';
import type { SetRecord, VolumeRecord } from '../analytics/records';
import { formatRecordValue } from '../analytics/recordLabels';
import type { WorkoutRecord } from '../analytics/summary';
import { CompletedWorkout, getCompletedWorkout, getPreviousPerformance, repeatWorkoutIfIdle, type PreviousPerformance } from './repository';
import { compareWithLast, sessionStats } from '../../domain/lastTime';
import { bandRanks, compareBandHelp, type SetBand } from '../../domain/equipment';
import { getEquipment } from '../equipment/repository';
import { restForSet } from './restDefaults';
import { displayWorkoutName } from './workoutName';
import { aggregatePairs, groupSets } from '../../domain/setPairs';
import { describeSets, describeSetToken } from '../exercises/describeSets';
import { BandsLine } from '../equipment/BandsLine';
import { ActionButton, Body, FooterAction, Icon, IconButton, Label, ListGroup, ListRow, Numeral, Screen, SectionTitle, SkeletonCard, SkeletonList, tapFeedback, Text, Title, Toast } from '../../shared/components/ui';
import type { EstablishedMax } from '../../domain/maxSizing';
import { isTimedMetric } from '../../domain/userProgram';
import { listMaxes } from '../programs/maxes';
import { PrescriptionSyncSheet } from '../programs/PrescriptionSyncSheet';
import { listUserPrograms } from '../programs/userPrograms';
import { inProgram, usePrescribed } from '../programs/replace/usePrescribed';
import { useReplaceFromHere } from '../programs/replace/useReplaceFromHere';
import { comparableExercises, findPrescribedWorkout, hasStructureChange, prescriptionChanges, type PrescribedMatch } from '../../domain/prescriptionSync';
import { LoadError } from '../../shared/components/LoadError';
import { useStartGuard } from './useStartGuard';
import { Arrive, RecordReveal } from '../../shared/components/Arrive';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { fonts } from '../../shared/theme/typography';
import { formatBestValue, formatClock, formatNumber } from '../../shared/utils/format';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { averageRpe, formatRpe } from '../../domain/rpe';
import { openExercisePage } from '../exercises/openExercise';
import { radii } from '../../shared/theme/tokens';
import { Chevron, Unfold } from '../../shared/components/Unfold';

/**
 * The recap of one finished workout: its numbers, records, what beat last time and every exercise
 * (each opens its own detail). `finish` is the screen right after finishing (Done goes to Today);
 * `log` is the same recap opened from the Log, with Edit and Repeat.
 */
export function WorkoutRecap({ mode }: { mode: 'finish' | 'log' }) {
  const styles = useScaledStyles(baseStyles);
  const { id } = useLocalSearchParams<{ id: string }>();
  const focused = useIsFocused();
  const { t, i18n } = useTranslation();
  const { palette, largeText } = useTheme();
  const [workout, setWorkout] = useState<CompletedWorkout | null>(null);
  const [records, setRecords] = useState<WorkoutRecord[]>([]);
  const [prs, setPrs] = useState<{ sets: SetRecord[]; volume: VolumeRecord[] }>({ sets: [], volume: [] });
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [mobilitySeconds, setMobilitySeconds] = useState(0);
  const [previous, setPrevious] = useState<Map<string, PreviousPerformance>>(new Map());
  const [compareBands, setCompareBands] = useState<((a: readonly SetBand[], b: readonly SetBand[]) => -1 | 0 | 1 | null) | undefined>(undefined);
  const [notice, setNotice] = useState<string | null>(null);
  const [prescribed, setPrescribed] = useState<PrescribedMatch | null>(null);
  const [syncOpen, setSyncOpen] = useState(false);
  const [updatedProgram, setUpdatedProgram] = useState<{ name: string; ahead: boolean } | null>(null);
  const [newMaxes, setNewMaxes] = useState<Map<string, EstablishedMax>>(new Map());
  const [expandedEntries, setExpandedEntries] = useState<ReadonlySet<string>>(() => new Set());
  const toggleEntry = (entryId: string) => setExpandedEntries((current) => {
    const next = new Set(current);
    if (next.has(entryId)) next.delete(entryId);
    else next.add(entryId);
    return next;
  });
  const { block, sheet: inProgressSheet } = useStartGuard();
  const announcedWorkout = useRef<string | null>(null);
  const plannedIn = usePrescribed(workout?.name);
  const replacement = useReplaceFromHere({ onChanged: plannedIn.reload });

  useEffect(() => {
    if (!focused) return;
    let mounted = true;
    const showFinishFeedback = mode === 'finish' && announcedWorkout.current !== id;
    void listMaxes().then((maxes) => { if (mounted) setNewMaxes(new Map([...maxes].filter(([, max]) => max.workoutId === id))); }).catch(() => undefined);
    void Promise.all([
      getCompletedWorkout(id),
      getWorkoutRecords(id),
      getWorkoutMobilitySeconds(id),
      getSessionRecords(id),
      showFinishFeedback ? listUserPrograms().catch(() => null) : null,
    ]).then(async ([completed, found, mobility, session, programs]) => {
      const last = completed ? await getPreviousPerformance(completed.exercises.map((exercise) => exercise.exerciseId), completed.id, new Map(completed.exercises.map((exercise) => [exercise.exerciseId, exercise.apparatusId ?? null] as const))) : new Map<string, PreviousPerformance>();
      const catalog = await getEquipment();
      const ranks = bandRanks(catalog.bandSets, catalog.bandOrder);
      const comparer = (a: readonly SetBand[], b: readonly SetBand[]) => compareBandHelp(a, b, ranks);
      if (!mounted) return;
      setCompareBands(() => comparer);
      setPrevious(last);
      setMobilitySeconds(mobility);
      setWorkout(completed);
      // Distance bests come from the older summary; every other record from the per-set comparison.
      const distance = found.filter((record) => record.kind === 'distance');
      setRecords(distance);
      setPrs(session);
      setLoadFailed(false);
      setLoading(false);
      if (!showFinishFeedback) return;
      announcedWorkout.current = id;
      if (completed && programs) {
        const match = findPrescribedWorkout(programs, completed.name);
        setPrescribed(match);
        if (match && hasStructureChange(prescriptionChanges(match.session, comparableExercises(match.session, completed.exercises), Boolean(match.program.cycle)))) {
          setSyncOpen(true);
        }
      }
      const beatLastTime = (completed?.exercises ?? []).some((exercise) => {
        const before = last.get(exercise.exerciseId);
        const { improved } = compareWithLast(exercise.sets, before?.sets ?? null, exercise.metric, { defaultRest: restForSet(exercise.exerciseId, { kind: 'working', restSec: null }), compareBands: comparer });
        return improved.total || improved.rest || improved.form || improved.rom || improved.rpe || improved.tempo || improved.assist;
      });
      if (distance.length + session.sets.length + session.volume.length > 0 || beatLastTime) tapFeedback('success');
    }).catch(() => { if (mounted) { setLoadFailed(true); setLoading(false); } });
    return () => { mounted = false; };
  }, [id, attempt, mode, focused]);

  const done = () => router.replace('/(tabs)/today');
  const edit = () => router.push({ pathname: '/workout/history/[id]', params: { id } });
  const repeat = () => void repeatWorkoutIfIdle(id)
    .then((result) => {
      if ('workoutId' in result) router.push({ pathname: '/workout/[id]', params: { id: result.workoutId } });
      else block(result.active, repeat);
    })
    .catch(() => setNotice(t('history.repeatError')));

  if (loading) return <Screen><SkeletonCard lines={3} /><SkeletonList rows={3} /></Screen>;
  if (loadFailed) return <Screen><LoadError onRetry={() => { setLoadFailed(false); setLoading(true); setAttempt((count) => count + 1); }} /></Screen>;
  if (!workout) return <Screen><Title>{t('summary.title')}</Title><ActionButton label={t('summary.done')} onPress={done} /></Screen>;

  const completedSets = aggregatePairs(workout.exercises.flatMap((exercise) => exercise.sets.filter((set) => set.completedAt)));
  const hardSets = countHardSets(completedSets, readHardRpe());
  const avgRpe = averageRpe(completedSets.map((set) => set.rpe));
  const minutes = Math.max(1, Math.round((workout.endedAt.getTime() - workout.startedAt.getTime()) / 60_000));
  const exerciseById = new Map(workout.exercises.map((exercise) => [exercise.exerciseId, exercise]));
  const doneExercises = workout.exercises.filter((exercise) => exercise.sets.some((set) => set.completedAt));
  const stats = doneExercises.map((exercise) => ({ exercise, stats: sessionStats(exercise.sets, exercise.metric, restForSet(exercise.exerciseId, { kind: 'working', restSec: null })) }));
  const repExercises = stats.filter(({ exercise }) => exercise.metric !== 'time' && exercise.metric !== 'time_load' && exercise.metric !== 'distance');
  const totalReps = repExercises.reduce((sum, { stats: item }) => sum + (item.total ?? 0), 0);
  const volumeKg = stats.reduce((sum, { stats: item }) => sum + (item.volumeKg ?? 0), 0);
  const forms = completedSets.filter((set) => set.kind === 'working' && set.formRating !== null).map((set) => set.formRating as number);
  const roms = completedSets.filter((set) => set.kind === 'working' && set.romRating !== null).map((set) => set.romRating as number);
  const avgRom = roms.length ? Math.round((roms.reduce((sum, value) => sum + value, 0) / roms.length) * 10) / 10 : null;
  const avgForm = forms.length ? Math.round((forms.reduce((sum, value) => sum + value, 0) / forms.length) * 10) / 10 : null;
  // One line per exercise and record kind: the best of the session (shortest, for rest).
  const bestPrs = new Map<string, SetRecord>();
  const recordKey = (record: SetRecord) => `${record.exerciseId}:${record.kind}:${Boolean(record.withBands)}`;
  for (const record of prs.sets) {
    const key = recordKey(record);
    const current = bestPrs.get(key);
    const lowerIsBetter = record.kind === 'shorterRest' || record.kind === 'lessAssist';
    const knownValue = (value: number) => record.kind === 'lessAssist' && value < 0 ? Infinity : value;
    const better = !current || (lowerIsBetter ? knownValue(record.value) < knownValue(current.value) : record.value > current.value);
    if (better) bestPrs.set(key, record);
  }
  const prLines = [
    ...[...bestPrs.values()].map((record) => ({ key: recordKey(record), withBands: record.withBands, exerciseId: record.exerciseId, kind: record.kind, value: record.value, previous: record.previous })),
    ...prs.volume.map((record, index) => ({ key: `${record.exerciseId}:volume:${index}`, withBands: record.withBands, exerciseId: record.exerciseId, kind: 'volume' as const, value: record.value, previous: record.previous })),
  ];
  const recordExercises = new Set([...prLines.map((line) => line.exerciseId), ...records.map((record) => record.exerciseId)]);
  // Mini PRs against last time: more in total, less rest, better form, the same work at a lower RPE.
  const comparisons = new Map(workout.exercises.map((exercise) => {
    const before = previous.get(exercise.exerciseId);
    return [exercise.entryId, compareWithLast(exercise.sets, before?.sets ?? null, exercise.metric, { defaultRest: restForSet(exercise.exerciseId, { kind: 'working', restSec: null }), compareBands })] as const;
  }));
  const betterLines = workout.exercises.flatMap((exercise) => {
    const { total, rest, rpe, tempo, assist, improved } = comparisons.get(exercise.entryId)!;
    const items = [
      improved.total && total ? t('lastTime.totalShort', { delta: Math.round(((total.now ?? 0) - total.last) * 10) / 10 }) : null,
      improved.rest && rest ? t('lastTime.restShort', { delta: rest.last - (rest.now ?? rest.last) }) : null,
      improved.tempo && tempo && tempo.now !== null ? t('tempo.slower', { value: Math.round((tempo.now - tempo.last) * 10) / 10 }) : null,
      improved.form ? t('lastTime.formShort') : null,
      improved.rom ? t('lastTime.romShort') : null,
      improved.assist ? (assist && assist.now !== null ? t('lastTime.assistShort', { value: Math.round((assist.last - assist.now) * 10) / 10 }) : t('lastTime.assistLighter')) : null,
      improved.rpe && rpe && rpe.now !== null ? t('lastTime.rpeShort', { value: formatRpe(rpe.now), last: formatRpe(rpe.last) }) : null,
    ].filter((item): item is string => item !== null);
    return items.length ? [{ entryId: exercise.entryId, exerciseId: exercise.exerciseId, name: exercise.name, items }] : [];
  });
  const hasRecords = records.length + prLines.length > 0;
  const recordCount = prLines.length + records.length;
  const recordSetIds = new Set(prs.sets.map((record) => record.setId));
  const repsDiffs = repExercises.flatMap(({ exercise }) => {
    const total = comparisons.get(exercise.entryId)?.total;
    return total && total.now !== null ? [total.now - total.last] : [];
  });
  const repsDelta = repsDiffs.length > 0 ? Math.round(repsDiffs.reduce((sum, d) => sum + d, 0) * 10) / 10 : null;
  const formDiffs = workout.exercises.flatMap((exercise) => {
    const form = comparisons.get(exercise.entryId)?.form;
    return form && form.now !== null ? [form.now - form.last] : [];
  });
  const formDelta = formDiffs.length > 0 ? Math.round((formDiffs.reduce((sum, d) => sum + d, 0) / formDiffs.length) * 10) / 10 : null;
  const name = displayWorkoutName(workout.name, t('log.pastName'));
  const when = `${workout.startedAt.toLocaleDateString(i18n.language, { weekday: 'short', day: 'numeric', month: 'short' })} · ${workout.startedAt.toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' })} – ${workout.endedAt.toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' })}`;
  type Tile = { key: string; value: number | string; label: string; delta?: string; deltaGood?: boolean };
  const statTiles = ([
    { key: 'minutes', value: minutes, label: t('summary.minutes') },
    { key: 'sets', value: completedSets.filter((set) => set.kind === 'working').length, label: t('summary.sets') },
    hardSets.rated > 0 ? { key: 'hard', value: hardSets.hard, label: t('hardSets.title') } : null,
    { key: 'exercises', value: doneExercises.length, label: t('summary.exercises') },
    repExercises.length > 0 ? {
      key: 'reps',
      value: totalReps,
      label: t('recap.reps'),
      delta: repsDelta !== null && repsDelta !== 0 ? `${repsDelta > 0 ? '+' : '−'}${formatNumber(Math.abs(repsDelta))}` : undefined,
      deltaGood: repsDelta !== null ? repsDelta > 0 : undefined,
    } : null,
    volumeKg > 0 ? { key: 'volume', value: formatNumber(Math.round(volumeKg)), label: t('recap.volume') } : null,
    mobilitySeconds > 0 ? { key: 'mobility', value: Math.max(1, Math.round(mobilitySeconds / 60)), label: t('mobilityStats.summaryStat') } : null,
    avgRpe !== null ? { key: 'rpe', value: formatRpe(avgRpe), label: t('summary.avgRpe') } : null,
    avgForm !== null ? {
      key: 'form',
      value: formatNumber(avgForm),
      label: t('recap.avgForm'),
      delta: formDelta !== null && formDelta !== 0 ? `${formDelta > 0 ? '+' : '−'}${formatNumber(Math.abs(formDelta))}` : undefined,
      deltaGood: formDelta !== null ? formDelta > 0 : undefined,
    } : null,
    avgRom !== null ? { key: 'rom', value: formatNumber(avgRom), label: t('recap.avgRom') } : null,
  ] as (Tile | null)[]).filter((tile): tile is Tile => tile !== null);

  const footer = mode === 'log' ? (
    <>
      <FooterAction icon={largeText ? undefined : 'create-outline'} label={t('recap.edit')} secondary onPress={edit} />
      <FooterAction icon={largeText ? undefined : 'repeat'} label={t('history.repeat')} onPress={repeat} />
    </>
  ) : (
    <>
      <FooterAction icon={largeText ? undefined : 'share-outline'} label={t('shareCard.action')} secondary onPress={() => router.push({ pathname: '/workout/share/[id]', params: { id: workout.id } })} />
      <FooterAction icon={largeText ? undefined : 'checkmark'} label={t('summary.done')} onPress={done} />
    </>
  );

  return (
    <Screen backdrop={null} footer={footer} overlay={(<>
      <Toast
        message={updatedProgram ? t(updatedProgram.ahead ? 'prescriptionSync.doneAhead' : 'prescriptionSync.done', { name: updatedProgram.name }) : null}
        onHide={() => setUpdatedProgram(null)}
      />
      {replacement.toast}
    </>)}>
      {mode === 'finish' ? (
        <View style={styles.logHeader}>
          <View style={[styles.ribbonRow, { borderBottomColor: palette.border }]}>
            <Text numberOfLines={1} style={[styles.ribbonTitle, { color: palette.text }]}>
              {hasRecords ? t('summary.titleRecords') : t('summary.title')}
            </Text>
            <View style={styles.finishTopActions}>
              <IconButton icon="create-outline" tone="plain" label={t('summary.details')} onPress={edit} />
              <IconButton icon="share-outline" tone="plain" label={t('summary.share')} onPress={() => router.push({ pathname: '/workout/share/[id]', params: { id: workout.id } })} />
            </View>
          </View>
          <Title>{name}</Title>
          <Label>{when}</Label>
          {recordCount + betterLines.length > 0 ? (
            <Arrive delay={80}>
              <View style={styles.badges}>
                {recordCount > 0 ? (
                  <View style={[styles.pill, { backgroundColor: palette.recordSoft }]}>
                    <Icon name="trophy" size={14} color={palette.record} />
                    <Text style={[styles.pillText, { color: palette.record }]}>{t('recap.recordCount', { count: recordCount })}</Text>
                  </View>
                ) : null}
                {betterLines.length > 0 ? (
                  <View style={[styles.pill, { backgroundColor: palette.successSoft }]}>
                    <Icon name="trending-up" size={14} color={palette.success} />
                    <Text style={[styles.pillText, { color: palette.success }]}>{t('recap.betterCount', { count: betterLines.length })}</Text>
                  </View>
                ) : null}
              </View>
            </Arrive>
          ) : null}
        </View>
      ) : (
        <View style={styles.logHeader}>
          <View testID="bleed-topbar" style={styles.topBar}>
            <IconButton icon="arrow-back" tone="plain" label={t('common.back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/log'))} />
            <IconButton icon="share-outline" tone="plain" label={t('summary.share')} onPress={() => router.push({ pathname: '/workout/share/[id]', params: { id: workout.id } })} />
          </View>
          <Title>{name}</Title>
          <Label>{when}</Label>
          {recordCount + betterLines.length > 0 ? (
            <View style={styles.badges}>
              {recordCount > 0 ? (
                <View style={[styles.pill, { backgroundColor: palette.recordSoft }]}>
                  <Icon name="trophy" size={14} color={palette.record} />
                  <Text style={[styles.pillText, { color: palette.record }]}>{t('recap.recordCount', { count: recordCount })}</Text>
                </View>
              ) : null}
              {betterLines.length > 0 ? (
                <View style={[styles.pill, { backgroundColor: palette.successSoft }]}>
                  <Icon name="trending-up" size={14} color={palette.success} />
                  <Text style={[styles.pillText, { color: palette.success }]}>{t('recap.betterCount', { count: betterLines.length })}</Text>
                </View>
              ) : null}
            </View>
          ) : null}
          {notice ? <Body style={{ color: palette.warning }}>{notice}</Body> : null}
        </View>
      )}

      {newMaxes.size > 0 ? (
        <View style={styles.records}>
          <SectionTitle title={t('cycle.newMaxes')} />
          {[...newMaxes].map(([exerciseId, max]) => {
            const exercise = exerciseById.get(exerciseId);
            const show = (value: number) => (isTimedMetric(exercise?.metric) ? t('userProgram.secondsValue', { value }) : String(value));
            return (
              <View key={exerciseId} style={[styles.record, { borderColor: palette.border }]}>
                <View style={styles.recordCopy}>
                  <Text style={[styles.recordName, { color: palette.text }]}>{exercise?.name ?? ''}</Text>
                  {max.previous ? <Label>{t('cycle.maxChange', { value: show(max.previous) })}</Label> : null}
                </View>
                <Text style={[styles.recordValue, { color: palette.accentStrong }]}>{show(max.value)}</Text>
              </View>
            );
          })}
        </View>
      ) : null}

      {hasRecords ? (
        <View style={styles.podiumWrap}>
          <SectionTitle title={t('summary.recordsTitle')} />
          <ScrollView
            horizontal={!largeText}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={[styles.podiumRow, largeText && styles.podiumWrapLarge]}
          >
            {prLines.map((line, index) => {
              const exercise = exerciseById.get(line.exerciseId);
              const metric = exercise?.metric ?? 'reps';
              return (
                <RecordReveal key={line.key} active={mode === 'finish'} delay={mode === 'finish' ? Math.min(index * 55, 220) : 0}>
                  <View style={[styles.podiumCard, largeText && styles.podiumCardLarge, { backgroundColor: palette.recordSoft, borderColor: palette.record }]}>
                    <View style={styles.recordResult}>
                      <Text style={[styles.recordValue, { color: palette.record }]}>{formatRecordValue(line.kind, line.value, metric, t)}</Text>
                      <Icon name={line.kind === 'volume' ? 'trophy-outline' : 'trophy'} size={18} color={palette.record} />
                    </View>
                    <Text numberOfLines={1} style={[styles.recordName, { color: palette.text }]}>{exercise?.name ?? ''}</Text>
                    <Label>{t(`records.kinds.${line.kind}`)} · {t(line.withBands ? 'records.withBands' : 'records.withoutBands')}</Label>
                    <Label>{t('summary.previous', { value: formatRecordValue(line.kind, line.previous, metric, t, true) })}</Label>
                  </View>
                </RecordReveal>
              );
            })}
            {records.map((record, index) => (
              <RecordReveal key={`${record.exerciseId}-${record.kind}`} active={mode === 'finish'} delay={mode === 'finish' ? Math.min((prLines.length + index) * 55, 220) : 0}>
                <View style={[styles.podiumCard, largeText && styles.podiumCardLarge, { backgroundColor: palette.recordSoft, borderColor: palette.record }]}>
                  <View style={styles.recordResult}>
                    <Text style={[styles.recordValue, { color: palette.record }]}>{formatBestValue(record)}</Text>
                    <Icon name="trophy" size={18} color={palette.record} />
                  </View>
                  <Text numberOfLines={1} style={[styles.recordName, { color: palette.text }]}>{record.exerciseName}</Text>
                  <Label>{t('summary.previous', { value: formatBestValue({ kind: record.kind, value: record.previous }) })}</Label>
                </View>
              </RecordReveal>
            ))}
          </ScrollView>
        </View>
      ) : null}

      <View style={[styles.stats, { borderColor: palette.text }]}>
        {statTiles.map((tile) => (
          <View key={tile.key} style={[styles.stat, statTiles.length > 4 && styles.statThird, largeText && styles.tileLarge]}>
            <Numeral>{tile.value}</Numeral>
            <Label>{tile.label}</Label>
            {tile.delta ? (
              <Text style={[styles.statDelta, { color: tile.deltaGood ? palette.success : palette.warning }]}>
                {tile.delta}
              </Text>
            ) : null}
          </View>
        ))}
      </View>

      {/* Only right after finishing: later the same lines are read on each exercise below. */}
      {mode === 'finish' && betterLines.length > 0 ? (
        <>
          <SectionTitle title={t('lastTime.summaryTitle')} />
          <ListGroup>
            {betterLines.map((line) => (
              <ListRow
                key={line.entryId}
                icon="trending-up"
                tint={palette.success}
                title={line.name}
                subtitle={line.items.join(' · ')}
                onLongPress={() => openExercisePage(line.exerciseId)}
                longPressLabel={t('logger.openExercise')}
              />
            ))}
          </ListGroup>
        </>
      ) : null}

      {!hasRecords && betterLines.length === 0 ? <Body style={styles.noRecords}>{t('summary.noRecords')}</Body> : null}

      <SectionTitle title={t('recap.exercises')} />
      <View style={styles.exerciseList}>
        {stats.map(({ exercise, stats: item }, index) => {
          const comparison = comparisons.get(exercise.entryId)!;
          const total = comparison.total;
          const delta = total && total.now !== null ? Math.round((total.now - total.last) * 10) / 10 : null;
          const trend = delta === null ? null : delta > 0 ? { text: `↑ +${formatNumber(delta)}`, color: palette.success } : delta < 0 ? { text: `↓ −${formatNumber(-delta)}`, color: palette.warning } : { text: '=', color: palette.textMuted };
          const detail = [
            describeSets(exercise.sets.filter((set) => set.completedAt).map((set) => ({ ...set, bandCount: set.bands.length })), exercise.metric).replace(/ {2}·  /g, ' · '),
            item.form !== null ? t('recap.formShort', { value: formatNumber(item.form) }) : null,
          ].filter(Boolean).join(' · ');
          const exPrs = prLines.filter((line) => line.exerciseId === exercise.exerciseId);
          const exDistRecords = records.filter((record) => record.exerciseId === exercise.exerciseId);
          const exBetter = betterLines.find((line) => line.entryId === exercise.entryId);
          const exDone = aggregatePairs(exercise.sets.filter((set) => set.completedAt)).length;
          const exTotal = aggregatePairs(exercise.sets).length;
          const exAvgRpe = averageRpe(exercise.sets.filter((set) => set.completedAt).map((set) => set.rpe));
          const exSummaryMeta = [
            `${exDone}/${exTotal}`,
            exAvgRpe !== null ? `RPE ${formatRpe(exAvgRpe)}` : null,
          ].filter(Boolean).join(' · ');
          const expanded = expandedEntries.has(exercise.entryId);
          const doneSets = exercise.sets.filter((set) => set.completedAt);
          const defaultRest = restForSet(exercise.exerciseId, { kind: 'working', restSec: null });
          return (
            <View key={exercise.entryId} style={index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border }}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded }}
                accessibilityLabel={`${exercise.name}, ${detail}${trend ? `, ${trend.text}` : ''}`}
                onPress={() => { tapFeedback(); toggleEntry(exercise.entryId); }}
                style={({ pressed }) => [styles.exerciseRow, pressed && { backgroundColor: palette.surfaceMuted }]}
              >
                <View style={[styles.exerciseCopy, largeText && styles.fullRow]}>
                  <View style={styles.exerciseTopLine}>
                    <Text style={[styles.exerciseName, { color: palette.text }]}>{exercise.name}</Text>
                    <Text style={[styles.exerciseMeta, { color: palette.textMuted }]}>{exSummaryMeta}</Text>
                  </View>
                  <Text style={[styles.exerciseDetail, { color: palette.textMuted }]}>{detail}</Text>
                  {exPrs.length > 0 || exDistRecords.length > 0 ? (
                    <View style={styles.inlinePrList}>
                      {exPrs.map((line) => (
                        <View key={line.key} style={[styles.inlinePrBadge, { backgroundColor: palette.recordSoft, borderColor: palette.record }]}>
                          <Icon name={line.kind === 'volume' ? 'trophy-outline' : 'trophy'} size={12} color={palette.record} />
                          <Text style={[styles.inlinePrText, { color: palette.record }]}>
                            {`${t(`records.kinds.${line.kind}`)} · ${formatRecordValue(line.kind, line.value, exercise.metric, t)} (${t('summary.previous', { value: formatRecordValue(line.kind, line.previous, exercise.metric, t, true) })})`}
                          </Text>
                        </View>
                      ))}
                      {exDistRecords.map((record) => (
                        <View key={`${record.exerciseId}-${record.kind}`} style={[styles.inlinePrBadge, { backgroundColor: palette.recordSoft, borderColor: palette.record }]}>
                          <Icon name="trophy" size={12} color={palette.record} />
                          <Text style={[styles.inlinePrText, { color: palette.record }]}>
                            {`${formatBestValue(record)} (${t('summary.previous', { value: formatBestValue({ kind: record.kind, value: record.previous }) })})`}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                  {exBetter ? (
                    <Text style={[styles.inlineBetter, { color: palette.success }]}>
                      {exBetter.items.join(' · ')}
                    </Text>
                  ) : null}
                </View>
                {recordExercises.has(exercise.exerciseId) ? <Icon name="trophy" size={16} color={palette.record} /> : null}
                {trend ? <Text style={[styles.trend, { color: trend.color }]}>{trend.text}</Text> : null}
                <Chevron open={expanded} size={18} color={palette.textMuted} />
              </Pressable>
              {expanded ? (
                <Unfold style={[styles.expandedSets, { borderTopColor: palette.border }]}>
                  {doneSets.map((set) => {
                    const working = set.kind !== 'warmup';
                    const number = groupSets(doneSets.filter((s) => s.kind !== 'warmup' && s.index <= set.index)).length;
                    const isPr = recordSetIds.has(set.id);
                    const extras = [
                      set.rpe !== null ? t('logger.rpeTag', { value: formatRpe(set.rpe) }) : null,
                      set.formRating !== null ? t('recap.formShort', { value: set.formRating }) : null,
                      working ? t('entryRecap.rest', { value: formatClock(set.restSec ?? defaultRest) }) : null,
                    ].filter(Boolean).join(' · ');
                    return (
                      <View key={set.id} style={[styles.expandedSetRow, isPr && { backgroundColor: palette.recordSoft }]}>
                        <Text style={[styles.expandedSetNum, { color: working ? palette.text : palette.textMuted }]}>
                          {working ? String(number).padStart(2, '0') : 'W'}
                        </Text>
                        <View style={styles.expandedSetBody}>
                          <View style={styles.expandedSetTop}>
                            <Text style={[styles.expandedSetVal, { color: working ? palette.text : palette.textMuted }]}>
                              {describeSetToken({ ...set, kind: 'working' }, exercise.metric)}
                            </Text>
                            {isPr ? <Icon name="trophy" size={14} color={palette.record} /> : null}
                          </View>
                          {set.bands.length > 0 ? <BandsLine bands={set.bands} assistKg={set.assistKg ?? null} /> : null}
                          {extras ? <Text style={[styles.expandedSetMeta, { color: palette.textMuted }]}>{extras}</Text> : null}
                          {set.note ? <Text style={[styles.expandedSetMeta, { color: palette.textMuted }]}>{`“${set.note}”`}</Text> : null}
                        </View>
                      </View>
                    );
                  })}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${exercise.name} · ${t('entryRecap.history')}`}
                    hitSlop={{ top: 6, bottom: 6 }}
                    onPress={() => { tapFeedback(); router.push({ pathname: '/workout/entry/[entryId]', params: { entryId: exercise.entryId, workout: workout.id, exercise: exercise.exerciseId } }); }}
                    style={({ pressed }) => [styles.historyLink, pressed && { opacity: 0.7 }]}
                  >
                    <Text style={[styles.historyLinkText, { color: palette.accentStrong }]}>{t('entryRecap.history')}</Text>
                    <Icon name="chevron-forward" size={14} color={palette.accentStrong} />
                  </Pressable>
                  {inProgram(plannedIn.match, exercise.exerciseId) ? (
                    <ActionButton compact secondary icon="git-compare-outline" label={t('replaceAhead.action')} accessibilityLabel={`${exercise.name} · ${t('replaceAhead.action')}`} onPress={() => {
                      const { program, session } = plannedIn.match!;
                      replacement.open({ programId: program.id, sessionId: session.id, exerciseId: exercise.exerciseId, workout: { id: workout.id, startedAt: workout.startedAt } }, exercise.name);
                    }} />
                  ) : null}
                </Unfold>
              ) : null}
              {exercise.sets.some(set => set.completedAt && (set.reps ?? 0) > 0) && (
                <ExerciseInolStrip historical embedded workoutId={workout.id} exercise={exercise} readiness={workout} />
              )}
            </View>
          );
        })}
      </View>
      {inProgressSheet}
      {replacement.sheet}
      <PrescriptionSyncSheet
        visible={syncOpen}
        match={prescribed}
        workout={workout}
        exercises={prescribed ? comparableExercises(prescribed.session, workout.exercises) : []}
        mode="structure"
        onClose={(applied) => {
          setSyncOpen(false);
          if (applied && prescribed) setUpdatedProgram({ name: prescribed.program.name, ahead: applied === 'ahead' });
        }}
      />
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  header: { alignItems: 'center', gap: 10, paddingTop: 4 },
  ribbonRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: 6, marginBottom: 4 },
  ribbonTitle: { flex: 1, fontFamily: fonts.display, fontSize: 18, textTransform: 'uppercase', letterSpacing: 0.4 },
  finishTopBar: { width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginRight: -8 },
  finishTopActions: { flexDirection: 'row', alignItems: 'center', gap: 2, marginRight: -8 },
  logHeader: { gap: 6 },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', marginLeft: -8, marginRight: -8 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 4 },
  finishBadges: { justifyContent: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32, paddingHorizontal: 12, paddingVertical: 4, maxWidth: '100%', borderRadius: radii.control },
  pillText: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: 14 },
  badge: { width: 64, height: 64, borderRadius: radii.control, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  subtitle: { fontSize: 16, textAlign: 'center' },
  stats: { flexDirection: 'row', flexWrap: 'wrap', borderTopWidth: 1, borderBottomWidth: 1, paddingVertical: 10, rowGap: 10 },
  stat: { flex: 1, minWidth: 72, gap: 2, paddingHorizontal: 4 },
  // Five or six numbers: rows of three, so the last one never stands alone on a wide line.
  statThird: { flexGrow: 0, flexShrink: 0, flexBasis: '33.33%' },
  statDelta: { fontFamily: fonts.monoSemibold, fontSize: 11.5 },
  podiumWrap: { gap: 8 },
  podiumRow: { flexDirection: 'row', gap: 10, paddingVertical: 2 },
  podiumWrapLarge: { flexWrap: 'wrap' },
  podiumCard: { minWidth: 176, maxWidth: 248, borderWidth: 1, borderRadius: radii.control, padding: 12, gap: 3 },
  podiumCardLarge: { width: '100%', maxWidth: '100%' },
  expandedSets: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 6, paddingBottom: 8, paddingLeft: 6, gap: 6 },
  expandedSetRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 4, paddingHorizontal: 6, borderRadius: radii.control },
  expandedSetNum: { fontFamily: fonts.monoSemibold, fontSize: 12, minWidth: 22, paddingTop: 2 },
  expandedSetBody: { flex: 1, gap: 2 },
  expandedSetTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  expandedSetVal: { fontFamily: fonts.semibold, fontSize: 14, fontVariant: ['tabular-nums'] },
  expandedSetMeta: { fontFamily: fonts.mono, fontSize: 11.5 },
  historyLink: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, paddingHorizontal: 6, alignSelf: 'flex-start' },
  historyLinkText: { fontFamily: fonts.monoSemibold, fontSize: 12, letterSpacing: 0.4, textTransform: 'uppercase' },
  records: { gap: 10 },
  // Very large text: two numbers per row, and a record's value moves under its text.
  tileLarge: { flexGrow: 0, flexBasis: '50%' },
  recordCopyLarge: { flexBasis: '100%' },
  record: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, borderRadius: radii.control, borderWidth: 1, padding: 14 },
  recordCopy: { flexGrow: 1, flexShrink: 1, flexBasis: 160, gap: 2 },
  recordResult: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '100%' },
  recordName: { fontFamily: fonts.semibold, fontSize: 16 },
  recordValue: { flexShrink: 1, fontFamily: fonts.display, fontSize: 26, lineHeight: 30, fontVariant: ['tabular-nums'] },
  noRecords: { textAlign: 'center', paddingHorizontal: 12 },
  exerciseList: {},
  // The trailing values wrap under the name when both do not fit on one line (long names, large text).
  exerciseRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, minHeight: 60, paddingVertical: 12, paddingHorizontal: 2 },
  exerciseCopy: { flexGrow: 1, flexShrink: 1, flexBasis: 180, gap: 4 },
  exerciseTopLine: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  exerciseMeta: { fontFamily: fonts.mono, fontSize: 12 },
  fullRow: { flexBasis: '100%' },
  exerciseName: { fontFamily: fonts.semibold, fontSize: 16, flexShrink: 1 },
  exerciseDetail: { fontFamily: fonts.body, fontSize: 14, lineHeight: 19 },
  inlinePrList: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  inlinePrBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderRadius: radii.control, paddingHorizontal: 7, paddingVertical: 3, maxWidth: '100%' },
  inlinePrText: { fontFamily: fonts.monoSemibold, fontSize: 11, flexShrink: 1 },
  inlineBetter: { fontFamily: fonts.monoSemibold, fontSize: 11.5, marginTop: 1 },
  trend: { fontFamily: fonts.semibold, fontSize: 14 },
});
