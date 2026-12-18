import { ExerciseInolStrip } from '../../../src/features/session/ExerciseInolStrip';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { getExerciseHistory, getSessionRecords, type ExerciseHistorySession } from '../../../src/features/analytics/repository';
import type { SetRecord, VolumeRecord } from '../../../src/features/analytics/records';
import { formatRecordValue } from '../../../src/features/analytics/recordLabels';
import { getCompletedWorkout, getPreviousPerformance, type CompletedWorkout, type PreviousPerformance } from '../../../src/features/session/repository';
import { restForSet } from '../../../src/features/session/restDefaults';
import { displayWorkoutName } from '../../../src/features/session/workoutName';
import { BandsLine } from '../../../src/features/equipment/BandsLine';
import { describeSetToken } from '../../../src/features/exercises/describeSets';
import { openExercisePage } from '../../../src/features/exercises/openExercise';
import { totalProgress } from '../../../src/domain/totalGoal';
import { sessionStats, type SessionStats } from '../../../src/domain/lastTime';
import { formatRpe } from '../../../src/domain/rpe';
import { groupSets } from '../../../src/domain/setPairs';
import { ActionButton, Body, FooterAction, Icon, IconButton, Label, Numeral, Screen, SectionTitle, SkeletonCard, SkeletonList, Text, Title } from '../../../src/shared/components/ui';
import { LoadError } from '../../../src/shared/components/LoadError';
import { useTheme } from '../../../src/shared/theme/ThemeProvider';
import { fonts } from '../../../src/shared/theme/typography';
import { useScaledStyles } from '../../../src/shared/theme/useScaledStyles';
import { formatClock, formatNumber } from '../../../src/shared/utils/format';
import { radii } from '../../../src/shared/theme/tokens';

type Measure = 'amount' | 'rest' | 'rpe' | 'form' | 'kg';

/** Every number of one exercise in one finished workout: sets, averages, last time and records. */
export default function WorkoutEntryScreen() {
  const styles = useScaledStyles(baseStyles);
  const { entryId, workout: workoutId, exercise: fromExercise } = useLocalSearchParams<{ entryId: string; workout: string; exercise?: string }>();
  const focused = useIsFocused();
  const { t, i18n } = useTranslation();
  const { palette, largeText } = useTheme();
  const [workout, setWorkout] = useState<CompletedWorkout | null>(null);
  const [previous, setPrevious] = useState<PreviousPerformance | null>(null);
  const [records, setRecords] = useState<{ sets: SetRecord[]; volume: VolumeRecord[] }>({ sets: [], volume: [] });
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Every finished session of this exercise (newest first), when opened from its history: to step through them.
  const [runs, setRuns] = useState<ExerciseHistorySession[]>([]);

  useEffect(() => {
    if (!focused) return;
    let mounted = true;
    if (fromExercise) void getExerciseHistory(fromExercise).then((found) => { if (mounted) setRuns(found); }).catch(() => undefined);
    void Promise.all([getCompletedWorkout(workoutId), getSessionRecords(workoutId)]).then(async ([completed, session]) => {
      const exercise = completed?.exercises.find((item) => item.entryId === entryId);
      const last = exercise ? await getPreviousPerformance([exercise.exerciseId], workoutId, new Map([[exercise.exerciseId, exercise.apparatusId ?? null]])) : null;
      if (!mounted) return;
      setWorkout(completed);
      setPrevious(exercise ? last?.get(exercise.exerciseId) ?? null : null);
      setRecords(session);
      setLoadFailed(false);
      setLoading(false);
    }).catch(() => { if (mounted) { setLoadFailed(true); setLoading(false); } });
    return () => { mounted = false; };
  }, [entryId, workoutId, fromExercise, attempt, focused]);

  const back = () => (router.canGoBack() ? router.back() : router.replace({ pathname: '/workout/recap/[id]', params: { id: workoutId } }));
  if (loading) return <Screen backdrop={null}><SkeletonCard lines={3} /><SkeletonList rows={4} /></Screen>;
  if (loadFailed) return <Screen backdrop={null}><LoadError onRetry={() => { setLoadFailed(false); setLoading(true); setAttempt((count) => count + 1); }} /></Screen>;
  const exercise = workout?.exercises.find((item) => item.entryId === entryId);
  if (!workout || !exercise) return <Screen backdrop={null}><Title>{t('history.unavailable')}</Title><ActionButton label={t('common.back')} onPress={back} /></Screen>;

  const metric = exercise.metric;
  const position = runs.findIndex((run) => run.workoutId === workoutId);
  const older = position >= 0 ? runs[position + 1] : undefined;
  const newer = position > 0 ? runs[position - 1] : undefined;
  const openRun = (run: ExerciseHistorySession) => router.replace({ pathname: '/workout/entry/[entryId]', params: { entryId: run.entryId, workout: run.workoutId, exercise: fromExercise } });
  const timed = metric === 'time' || metric === 'time_load';
  const distance = metric === 'distance';
  const defaultRest = restForSet(exercise.exerciseId, { kind: 'working', restSec: null });
  const now = sessionStats(exercise.sets, metric, defaultRest);
  const last = previous ? sessionStats(previous.sets, metric, defaultRest) : null;
  const amount = (value: number) => (timed ? formatClock(Math.round(value)) : distance ? `${formatNumber(value)} m` : formatNumber(value));
  const format = (measure: Measure, value: number | null) => value === null ? '–'
    : measure === 'amount' ? amount(value) : measure === 'rest' ? formatClock(value) : measure === 'rpe' ? formatRpe(value) : measure === 'kg' ? `${formatNumber(value)} kg` : formatNumber(value);
  const exerciseRecords = records.sets.filter((record) => record.exerciseId === exercise.exerciseId);
  const recordSetIds = new Set(exerciseRecords.map((record) => record.setId));
  const volumeRecords = records.volume.filter((record) => record.exerciseId === exercise.exerciseId);
  const done = exercise.sets.filter((set) => set.completedAt);
  const skipped = groupSets(exercise.sets.filter((set) => !set.completedAt)).length;
  const totalLabel = timed ? t('lastTime.totalTime') : distance ? t('lastTime.totalMeters') : t('lastTime.totalReps');

  const tiles: { key: string; value: string; label: string }[] = [
    { key: 'total', value: format('amount', now.total), label: totalLabel },
    { key: 'best', value: format('amount', now.best), label: t('records.bestAmount') },
    { key: 'sets', value: now.warmups > 0 ? `${now.sets} + ${now.warmups}` : String(now.sets), label: now.warmups > 0 ? t('entryRecap.setsWarmups') : t('summary.sets') },
    { key: 'rest', value: format('rest', now.rest), label: t('lastTime.restAverage') },
    { key: 'rpe', value: format('rpe', now.rpe), label: t('lastTime.rpeAverage') },
    { key: 'form', value: format('form', now.form), label: t('entryRecap.formAverage') },
    ...(now.volumeKg !== null ? [{ key: 'volume', value: format('kg', now.volumeKg), label: t('recap.volume') }] : []),
  ];

  // Higher is better for amounts, form and volume; lower for rest; RPE is shown without a verdict.
  const rows: { key: string; label: string; measure: Measure; pick: (stats: SessionStats) => number | null; better: 'up' | 'down' | null }[] = [
    { key: 'total', label: totalLabel, measure: 'amount', pick: (stats) => stats.total, better: 'up' },
    { key: 'best', label: t('records.bestAmount'), measure: 'amount', pick: (stats) => stats.best, better: 'up' },
    { key: 'rest', label: t('lastTime.restAverage'), measure: 'rest', pick: (stats) => stats.rest, better: 'down' },
    { key: 'rpe', label: t('lastTime.rpeAverage'), measure: 'rpe', pick: (stats) => stats.rpe, better: null },
    { key: 'form', label: t('entryRecap.formAverage'), measure: 'form', pick: (stats) => stats.form, better: 'up' },
    { key: 'volume', label: t('recap.volume'), measure: 'kg', pick: (stats) => stats.volumeKg, better: 'up' },
  ];

  return (
    <Screen backdrop={null} footer={(
      <>
        <FooterAction icon={largeText ? undefined : 'pulse-outline'} label={t('entryRecap.wholeWorkout')} secondary onPress={() => router.push({ pathname: '/workout/recap/[id]', params: { id: workoutId } })} />
        <FooterAction icon={largeText ? undefined : 'create-outline'} label={t('recap.edit')} onPress={() => router.push({ pathname: '/workout/history/[id]', params: { id: workoutId, entry: entryId } })} />
      </>
    )}>
      <View style={styles.header}>
        <View testID="bleed-topbar" style={[styles.topBar, { borderBottomColor: palette.border }]}>
          <IconButton icon="arrow-back" tone="plain" label={t('common.back')} onPress={back} />
          {position >= 0 ? (
            <View style={styles.stepper}>
              <Text style={[styles.stepperText, { color: palette.textMuted }]}>{t('entryRecap.runOf', { number: runs.length - position, total: runs.length })}</Text>
              <IconButton icon="chevron-back" tone="plain" label={t('entryRecap.olderRun')} disabled={!older} onPress={() => older && openRun(older)} />
              <IconButton icon="chevron-forward" tone="plain" label={t('entryRecap.newerRun')} disabled={!newer} onPress={() => newer && openRun(newer)} />
            </View>
          ) : null}
        </View>
        <Title>{exercise.name}</Title>
        <Label>{`${displayWorkoutName(workout.name, t('log.pastName'))} · ${workout.startedAt.toLocaleDateString(i18n.language, { weekday: 'short', day: 'numeric', month: 'short' })}`}</Label>
        {exercise.totalTarget != null ? (() => {
          const goal = totalProgress(exercise.sets, metric, exercise.totalTarget);
          return (
            <Text style={[styles.goalLine, { color: goal.reached ? palette.success : palette.warning }]}>
              {t('totalGoal.recap', { value: amount(goal.target), state: goal.reached ? t('totalGoal.recapReached') : t('totalGoal.recapMissed', { value: amount(goal.remaining) }) })}
            </Text>
          );
        })() : null}
        {exercise.notes ? <Body>{exercise.notes}</Body> : null}
      </View>

      <View style={[styles.tiles, { borderColor: palette.text }]}>
        {tiles.map((tile) => (
          <View key={tile.key} style={[styles.tile, largeText && styles.tileLarge]}>
            <Numeral>{tile.value}</Numeral>
            <Label>{tile.label}</Label>
          </View>
        ))}
      </View>

      {done.some(set => (set.reps ?? 0) > 0) && (
        <ExerciseInolStrip key={exercise.entryId} historical embedded workoutId={workout.id} exercise={exercise} readiness={workout} />
      )}

      <SectionTitle title={t('entryRecap.sets')} />
      <View style={[styles.card, { borderTopColor: palette.border }]}>
        {done.map((set, index) => {
          const record = recordSetIds.has(set.id);
          const working = set.kind !== 'warmup';
          const number = groupSets(done.filter((item) => item.kind !== 'warmup' && item.index <= set.index)).length;
          const extras = [
            set.rpe !== null ? t('logger.rpeTag', { value: formatRpe(set.rpe) }) : null,
            set.formRating !== null ? t('recap.formShort', { value: set.formRating }) : null,
            set.romRating !== null ? t('recap.romShort', { value: set.romRating }) : null,
            working ? t('entryRecap.rest', { value: formatClock(set.restSec ?? defaultRest) }) : null,
          ].filter(Boolean).join(' · ');
          return (
            <View key={set.id} style={[styles.setRow, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border }, record && { backgroundColor: palette.recordSoft }]}>
              <View style={[styles.setBadge, { backgroundColor: palette.surfaceMuted }]}>
                <Text style={[styles.setBadgeText, { color: working ? palette.text : palette.textMuted }]}>{working ? number : 'W'}</Text>
              </View>
              <View style={styles.setCopy}>
                <View style={styles.setValueRow}>
                  <Text style={[styles.setValue, { color: working ? palette.text : palette.textMuted }]}>{describeSetToken({ ...set, kind: 'working' }, metric)}</Text>
                  {record ? <Icon name="trophy" size={16} color={palette.record} /> : null}
                </View>
                {set.bands.length > 0 ? <BandsLine bands={set.bands} assistKg={set.assistKg ?? null} /> : null}
                {extras ? <Text style={[styles.setExtras, { color: palette.textMuted }]}>{extras}</Text> : null}
                {set.note ? <Text style={[styles.setExtras, { color: palette.textMuted }]}>{`“${set.note}”`}</Text> : null}
              </View>
            </View>
          );
        })}
        {skipped > 0 ? <Text style={[styles.skipped, { color: palette.textMuted, borderTopColor: palette.border }]}>{t('entryRecap.skipped', { count: skipped })}</Text> : null}
      </View>

      <SectionTitle title={previous ? t('lastTime.title', { date: previous.workoutStartedAt.toLocaleDateString(i18n.language, { day: 'numeric', month: 'short' }) }) : t('entryRecap.vsLast')} />
      {last ? (
        <View style={[styles.card, { borderTopColor: palette.border }]}>
          {rows.filter((row) => row.pick(now) !== null || row.pick(last) !== null).map((row, index) => {
            const today = row.pick(now);
            const before = row.pick(last);
            const delta = today !== null && before !== null ? Math.round((today - before) * 10) / 10 : null;
            const good = delta === null || delta === 0 || row.better === null ? null : (delta > 0) === (row.better === 'up');
            const deltaText = delta === null ? '' : delta === 0 ? '=' : `${delta > 0 ? '↑ +' : '↓ −'}${row.measure === 'amount' ? amount(Math.abs(delta)) : row.measure === 'rest' ? `${Math.abs(delta)} s` : formatNumber(Math.abs(delta))}`;
            return (
              <View key={row.key} style={[styles.compareRow, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border }]}>
                <Text style={[styles.compareLabel, { color: palette.text }]}>{row.label}</Text>
                <View style={styles.compareValues}>
                  <Text style={[styles.compareNow, { color: palette.text }]}>{format(row.measure, today)}</Text>
                  <Text style={[styles.compareLast, { color: palette.textMuted }]}>{t('entryRecap.before', { value: format(row.measure, before) })}</Text>
                  {deltaText ? <Text style={[styles.compareDelta, { color: good === null ? palette.textMuted : good ? palette.success : palette.warning }]}>{deltaText}</Text> : null}
                </View>
              </View>
            );
          })}
        </View>
      ) : <Body>{t('entryRecap.firstTime')}</Body>}

      {exerciseRecords.length + volumeRecords.length > 0 ? (
        <>
          <SectionTitle title={t('entryRecap.records')} />
          <View style={styles.records}>
            {[...exerciseRecords.map((record) => ({ key: `${record.setId}:${record.kind}`, kind: record.kind, withBands: record.withBands, value: record.value, previous: record.previous })),
              ...volumeRecords.map((record, index) => ({ key: `volume:${index}`, kind: 'volume' as const, withBands: record.withBands, value: record.value, previous: record.previous }))].map((line) => (
              <View key={line.key} style={[styles.record, { backgroundColor: palette.recordSoft, borderColor: palette.record }]}>
                <View style={[styles.recordCopy, largeText && styles.recordCopyLarge]}>
                  <Text style={[styles.recordName, { color: palette.text }]}>{t(`records.kinds.${line.kind}`)} · {t(line.withBands ? 'records.withBands' : 'records.withoutBands')}</Text>
                  <Label>{t('summary.previous', { value: formatRecordValue(line.kind, line.previous, metric, t, true) })}</Label>
                </View>
                <View style={styles.recordResult}>
                  <Icon name={line.kind === 'volume' ? 'trophy-outline' : 'trophy'} size={20} color={palette.record} />
                  <Text style={[styles.recordValue, { color: palette.record }]}>{formatRecordValue(line.kind, line.value, metric, t)}</Text>
                </View>
              </View>
            ))}
          </View>
        </>
      ) : null}
      <ActionButton icon="stats-chart-outline" variant="ghost" label={t('entryRecap.history')} onPress={() => openExercisePage(exercise.exerciseId)} />
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  header: { gap: 6 },
  goalLine: { fontFamily: fonts.semibold, fontSize: 15 },
  topBar: { flexDirection: 'row', alignItems: 'center', marginLeft: -8, marginRight: -8, borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: 6, marginBottom: 4 },
  stepper: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' },
  stepperText: { flexShrink: 1, fontFamily: fonts.medium, fontSize: 14, marginRight: 4 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', borderTopWidth: 1, borderBottomWidth: 1, paddingVertical: 12, rowGap: 12 },
  tile: { width: '33.3%', minWidth: 96, flexGrow: 1, gap: 2, paddingHorizontal: 6 },
  card: { borderTopWidth: StyleSheet.hairlineWidth },
  setRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 12, paddingHorizontal: 4 },
  setBadge: { width: 32, height: 32, borderRadius: radii.control, alignItems: 'center', justifyContent: 'center' },
  setBadgeText: { fontFamily: fonts.display, fontSize: 16 },
  setCopy: { flex: 1, gap: 2 },
  setValueRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  setValue: { fontFamily: fonts.semibold, fontSize: 17, fontVariant: ['tabular-nums'] },
  setExtras: { fontFamily: fonts.body, fontSize: 14, lineHeight: 19 },
  skipped: { fontFamily: fonts.body, fontSize: 14, paddingVertical: 12, paddingHorizontal: 4, borderTopWidth: StyleSheet.hairlineWidth },
  compareRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 4, minHeight: 48, paddingVertical: 10, paddingHorizontal: 4 },
  compareLabel: { flexGrow: 1, flexShrink: 1, minWidth: 120, fontFamily: fonts.medium, fontSize: 15 },
  compareValues: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8, rowGap: 2 },
  compareNow: { fontFamily: fonts.semibold, fontSize: 16, fontVariant: ['tabular-nums'] },
  compareLast: { fontFamily: fonts.body, fontSize: 14, fontVariant: ['tabular-nums'] },
  compareDelta: { fontFamily: fonts.semibold, fontSize: 14, fontVariant: ['tabular-nums'] },
  records: { gap: 10 },
  // Very large text: two numbers per row, and a record's value moves under its text.
  tileLarge: { width: '50%' },
  recordCopyLarge: { flexBasis: '100%' },
  record: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, borderRadius: radii.control, borderWidth: 1, padding: 14 },
  recordCopy: { flexGrow: 1, flexShrink: 1, flexBasis: 160, gap: 2 },
  recordResult: { flexDirection: 'row', alignItems: 'center', gap: 8, maxWidth: '100%' },
  recordName: { fontFamily: fonts.semibold, fontSize: 16 },
  recordValue: { flexShrink: 1, fontFamily: fonts.display, fontSize: 26, lineHeight: 30, fontVariant: ['tabular-nums'] },
});
