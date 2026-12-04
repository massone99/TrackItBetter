import { useCallback, useRef, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../src/shared/components/Text';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { ActionButton, Body, Card, Heading, Icon, Label, ListGroup, ListRow, Metric, PageHeading, Screen, SectionTitle } from '../../src/shared/components/ui';
import { AnimatedProgressFill, StaggerReveal } from '../../src/shared/components/Motion';
import { getProgressSnapshot } from '../../src/features/analytics/repository';
import { readTrendChoice, selectTrends, writeTrendChoice, type TrendChoice } from '../../src/features/analytics/trendChoice';
import { TrendSettings } from '../../src/features/analytics/TrendSettings';
import { listExercises } from '../../src/features/exercises/repository';
import { personalBestName, type ExerciseTrend, type PersonalBest, type ProgressSnapshot, type TrendKind } from '../../src/features/analytics/summary';
import { useTheme } from '../../src/shared/theme/ThemeProvider';
import { fonts } from '../../src/shared/theme/typography';
import { formatBestValue, formatDuration, formatNumber } from '../../src/shared/utils/format';
import { useScaledStyles } from '../../src/shared/theme/useScaledStyles';
import { openExercisePage } from '../../src/features/exercises/openExercise';
import { radii } from '../../src/shared/theme/tokens';


export default function ProgressScreen() {
  const styles = useScaledStyles(baseStyles);
  const { t, i18n } = useTranslation();
  const { palette, largeText } = useTheme();
  const [snapshot, setSnapshot] = useState<ProgressSnapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [trendChoice, setTrendChoice] = useState(readTrendChoice);
  const [trendSettingsOpen, setTrendSettingsOpen] = useState(false);
  const [exerciseNames, setExerciseNames] = useState<Map<string, string>>(new Map());
  const changeTrendChoice = (next: TrendChoice) => { setTrendChoice(next); writeTrendChoice(next); };
  const slots = snapshot ? selectTrends(snapshot.trends, trendChoice) : [];

  useFocusEffect(useCallback(() => {
    let active = true;
    setFailed(false);
    // Choices can change elsewhere (an exercise moved or deleted), so they are read again on focus.
    setTrendChoice(readTrendChoice());
    void listExercises().then((rows) => { if (active) setExerciseNames(new Map(rows.map((row) => [row.id, row.name]))); }).catch(() => undefined);
    getProgressSnapshot().then((result) => {
      if (active) setSnapshot(result);
    }).catch(() => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, []));

  return (
    <Screen>
      <PageHeading title={t('progress.title')} subtitle={t('progress.subtitle')} />
      {snapshot ? <StaggerReveal delay={0}><Card>
        <SectionTitle title={t('progress.week')} />
        <View style={styles.metrics}>
          <Metric label={t('progress.sessions')} value={snapshot.weekSessions} />
          {largeText ? null : <View style={[styles.metricDivider, { backgroundColor: palette.border }]} />}
          <Metric label={t('progress.sets')} value={snapshot.weekSets} />
        </View>
        {snapshot.weeklyZones.total > 0 ? (
          <View style={[styles.zoneRow, { borderTopColor: palette.border }]}>
            <Label>{t('progress.stimulusZones')}</Label>
            <View style={[styles.zoneBar, { backgroundColor: palette.surfaceMuted }]}>
              {snapshot.weeklyZones.strength > 0 ? <View style={{ flex: snapshot.weeklyZones.strength, backgroundColor: palette.accent }} /> : null}
              {snapshot.weeklyZones.hypertrophy > 0 ? <View style={{ flex: snapshot.weeklyZones.hypertrophy, backgroundColor: palette.success }} /> : null}
              {snapshot.weeklyZones.endurance > 0 ? <View style={{ flex: snapshot.weeklyZones.endurance, backgroundColor: palette.record }} /> : null}
            </View>
            <View style={styles.zoneItems}>
              <View style={styles.zoneItem}>
                <View style={[styles.zoneDot, { backgroundColor: palette.accent }]} />
                <Text style={[styles.zoneText, { color: palette.textMuted }]}>{`${t('progress.zoneStrength')} ${snapshot.weeklyZones.strength}`}</Text>
              </View>
              <View style={styles.zoneItem}>
                <View style={[styles.zoneDot, { backgroundColor: palette.success }]} />
                <Text style={[styles.zoneText, { color: palette.textMuted }]}>{`${t('progress.zoneHypertrophy')} ${snapshot.weeklyZones.hypertrophy}`}</Text>
              </View>
              <View style={styles.zoneItem}>
                <View style={[styles.zoneDot, { backgroundColor: palette.record }]} />
                <Text style={[styles.zoneText, { color: palette.textMuted }]}>{`${t('progress.zoneEndurance')} ${snapshot.weeklyZones.endurance}`}</Text>
              </View>
            </View>
          </View>
        ) : null}
      </Card></StaggerReveal> : null}
      {snapshot?.mesocycle ? (
        <StaggerReveal delay={60}>
        <Card style={snapshot.mesocycle.state === 'deload_window' ? { borderColor: palette.warning } : undefined}>
          <SectionTitle
            title={t('progress.mesocycleTitle')}
            action={(
              <Pressable accessibilityRole="button" hitSlop={10} onPress={() => router.push({ pathname: '/principles', params: { section: 'fatigue' } })} style={styles.customize}>
                <Icon name="book-outline" size={16} color={palette.accentStrong} />
                <Text style={[styles.customizeText, { color: palette.accentStrong }]}>{t('principles.shortLink')}</Text>
              </Pressable>
            )}
          />
          <Text style={[styles.mesocycleHeadline, { color: snapshot.mesocycle.state === 'deload_window' ? palette.warning : palette.text }]}>
            {snapshot.mesocycle.state === 'deloaded'
              ? t('progress.mesocycleDeloaded')
              : snapshot.mesocycle.state === 'deload_window'
                ? t('progress.mesocycleDeload', { count: snapshot.mesocycle.consecutiveHardWeeks })
                : t('progress.mesocycleBuilding', { count: snapshot.mesocycle.consecutiveHardWeeks })}
          </Text>
          <Body>
            {snapshot.mesocycle.state === 'deloaded'
              ? t('progress.mesocycleDeloadedBody')
              : snapshot.mesocycle.state === 'deload_window'
                ? t(snapshot.mesocycle.elevatedFatigue ? 'progress.mesocycleDeloadFatigueBody' : 'progress.mesocycleDeloadBody')
                : t('progress.mesocycleBuildingBody')}
          </Body>
        </Card>
        </StaggerReveal>
      ) : null}
      <StaggerReveal delay={120}>
      <ListGroup>
        <ListRow icon="heart-outline" title={t('status.open')} subtitle={t('status.openBody')} onPress={() => router.push('/status' as never)} />
        <ListRow icon="stats-chart-outline" title={t('stats.open')} subtitle={t('stats.openBody')} onPress={() => router.push('/stats')} />
        <ListRow icon="pulse-outline" title={t('perfLab.open')} subtitle={t('perfLab.openBody')} onPress={() => router.push('/performance-lab' as never)} />
        <ListRow icon="bar-chart-outline" title={t('progress.stats')} onPress={() => router.push('/training-stats')} />
      </ListGroup>
      </StaggerReveal>
      {snapshot ? <>
        {snapshot.weeklyBalance.totalSets > 0 && <Card>
          <SectionTitle
            title={t('progress.balance')}
            action={(
              <Pressable accessibilityRole="button" hitSlop={10} onPress={() => router.push({ pathname: '/principles', params: { section: 'balance' } })} style={styles.customize}>
                <Icon name="book-outline" size={16} color={palette.accentStrong} />
                <Text style={[styles.customizeText, { color: palette.accentStrong }]}>{t('principles.shortLink')}</Text>
              </Pressable>
            )}
          />
          <BalanceMetric label={t('progress.pushPull')} first={snapshot.weeklyBalance.pushSets} second={snapshot.weeklyBalance.pullSets} palette={palette} />
          {(snapshot.weeklyBalance.horizontalPushSets + snapshot.weeklyBalance.horizontalPullSets) > 0 && <BalanceMetric label={t('progress.horizontal')} first={snapshot.weeklyBalance.horizontalPushSets} second={snapshot.weeklyBalance.horizontalPullSets} palette={palette} />}
          {(snapshot.weeklyBalance.verticalPushSets + snapshot.weeklyBalance.verticalPullSets) > 0 && <BalanceMetric label={t('progress.vertical')} first={snapshot.weeklyBalance.verticalPushSets} second={snapshot.weeklyBalance.verticalPullSets} palette={palette} />}
          <Body>{t('progress.balanceNote')}</Body>
          {snapshot.weeklyBalance.showLegsNudge && <Text style={[styles.legsNudge, { color: palette.text }]}>{t('progress.legsNudge')}</Text>}
        </Card>}
        <Card>
          <Label>{t('progress.volume')}</Label>
          {snapshot.volume.reps + snapshot.volume.holdSeconds + snapshot.volume.distanceMeters + snapshot.volume.loadRepsKg + snapshot.volume.loadSecondsKg > 0 ? <View style={styles.volumeGrid}>
            {/* Only what was trained: a calisthenics log has no distance, a runner no loaded reps. */}
            {snapshot.volume.reps > 0 ? <VolumeMetric label={t('progress.reps')} value={`${snapshot.volume.reps}`} palette={palette} /> : null}
            {snapshot.volume.holdSeconds > 0 ? <VolumeMetric label={t('progress.holds')} value={formatDuration(snapshot.volume.holdSeconds)} palette={palette} /> : null}
            {snapshot.volume.distanceMeters > 0 ? <VolumeMetric label={t('progress.distance')} value={`${formatNumber(snapshot.volume.distanceMeters)} m`} palette={palette} /> : null}
            {snapshot.volume.loadRepsKg > 0 ? <VolumeMetric label={t('progress.loadReps')} value={`${formatNumber(snapshot.volume.loadRepsKg)} kg·rep`} palette={palette} /> : null}
            {snapshot.volume.loadSecondsKg > 0 ? <VolumeMetric label={t('progress.loadTime')} value={`${formatNumber(snapshot.volume.loadSecondsKg)} kg·s`} palette={palette} /> : null}
          </View> : null}
          <Body>{t('progress.sessionsLogged', { count: snapshot.sessions })} · {t('progress.completedSets', { count: snapshot.completedSets })}</Body>
        </Card>
        <Card>
          <SectionTitle
            title={t('progress.trends')}
            action={<Pressable accessibilityRole="button" hitSlop={10} onPress={() => setTrendSettingsOpen(true)} style={styles.customize}>
              <Icon name="options-outline" size={16} color={palette.accentStrong} />
              <Text style={[styles.customizeText, { color: palette.accentStrong }]}>{t('trendSettings.customize')}</Text>
            </Pressable>}
          />
          {slots.length ? slots.map((slot) => slot.trend ? (
            <TrendCard key={slot.exerciseId} trend={slot.trend} label={t(`progress.trendKind.${slot.trend.kind}`)} palette={palette} locale={i18n.language} />
          ) : (
            <Pressable key={slot.exerciseId} accessibilityRole="button" onPress={() => router.push({ pathname: '/exercise/[id]', params: { id: slot.exerciseId } })} onLongPress={() => openExercisePage(slot.exerciseId)} style={[styles.pendingTrend, { borderTopColor: palette.border }]}>
              <Text numberOfLines={1} style={[styles.exerciseName, { color: palette.text }]}>{exerciseNames.get(slot.exerciseId) ?? ''}</Text>
              <Body>{t('trendSettings.notEnough')}</Body>
            </Pressable>
          )) : <Body>{t('progress.trendEmpty')}</Body>}
        </Card>
        <TrendSettings visible={trendSettingsOpen} choice={trendChoice} onChange={changeTrendChoice} onClose={() => setTrendSettingsOpen(false)} />
        <Card>
          <SectionTitle title={t('progress.bests')} />
          {snapshot.personalBests.length ? snapshot.personalBests.map((best) => (
            <BestRow key={`${best.exerciseId}-${best.side ?? ''}-${best.kind}-${best.withBands ?? ''}`} best={best} label={t(`progress.bestKind.${best.kind}`)} palette={palette} />
          )) : <View style={styles.empty}>
            <Heading>{t('progress.emptyTitle')}</Heading>
            <Body>{t('progress.emptyBody')}</Body>
            <ActionButton icon="play" label={t('common.startWorkout')} onPress={() => router.push({ pathname: '/workout/[id]', params: { id: 'new' } })} />
          </View>}
        </Card>
      </> : <Card style={styles.loadingCard}>
        {failed ? <>
          <Heading>{t('progress.error')}</Heading>
          <ActionButton label={t('progress.retry')} secondary onPress={() => { setFailed(false); getProgressSnapshot().then(setSnapshot).catch(() => setFailed(true)); }} />
        </> : <><ActivityIndicator color={palette.accentStrong} /><Body>{t('progress.loading')}</Body></>}
      </Card>}
    </Screen>
  );
}

/** Opens the statistics explorer on the same exercise and measure. */
const TREND_METRIC: Record<TrendKind, string> = { reps: 'bestReps', hold: 'bestHold', effective_load: 'bestLoad', added_load: 'bestLoad', estimated1rm: 'bestE1rm', distance: 'distanceM' };

function TrendCard({ trend, label, palette, locale }: { trend: ExerciseTrend; label: string; palette: ReturnType<typeof useTheme>['palette']; locale: string }) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  // Estimates are per workout; line them up with the logged points by workout date.
  const estimateByDate = new Map((trend.estimate ?? []).map((point) => [point.date.getTime(), point.value]));
  const estimate = trend.estimate?.length ? trend.points.map((point) => estimateByDate.get(point.date.getTime()) ?? null) : undefined;
  const latestEstimate = trend.estimate?.[trend.estimate.length - 1]?.value;
  const values = trend.points.map((point) => point.value);
  const first = values[0];
  const latest = values[values.length - 1];
  const delta = latest - first;
  const deltaText = `${delta > 0 ? '+' : ''}${formatNumber(delta)}${trendUnit(trend.kind, t)}`;
  const metric = latestEstimate != null ? (trend.kind === 'hold' ? 'estMaxHold' : 'estMaxReps') : TREND_METRIC[trend.kind];
  const open = () => router.push({ pathname: '/stats', params: { exerciseId: trend.exerciseId, metric } });
  return <Pressable accessibilityRole="button" accessibilityLabel={`${trend.exerciseName} · ${label}`} onPress={open} onLongPress={() => openExercisePage(trend.exerciseId)} style={[styles.trendCard, { borderTopColor: palette.border }]}>
    <View style={styles.trendHeader}>
      <View style={styles.bestText}>
        <Text numberOfLines={1} style={[styles.exerciseName, { color: palette.text }]}>{trend.exerciseName}</Text>
        <Body>{label}</Body>
      </View>
      <View style={styles.trendLatest}>
        <Text style={[styles.bestValue, { color: palette.accentStrong }]}>{formatNumber(latest)}{trendUnit(trend.kind, t)}</Text>
        <Text style={[styles.trendDelta, { color: delta > 0 ? palette.success : palette.textMuted }]}>{deltaText}</Text>
      </View>
    </View>
    {latestEstimate != null ? <Text style={[styles.trendEstimate, { color: palette.record }]}>{t('estimate.trendLine', { value: `${formatNumber(Math.round(latestEstimate))}${trendUnit(trend.kind, t)}` })}</Text> : null}
    <TrendLine values={values} estimate={estimate} color={palette.accentStrong} estimateColor={palette.record} muted={palette.border} />
    <View style={styles.trendDates}>
      <Body style={styles.trendDate}>{formatTrendDate(trend.points[0].date, locale)}</Body>
      <Body style={styles.trendDate}>{formatTrendDate(trend.points[trend.points.length - 1].date, locale)}</Body>
    </View>
  </Pressable>;
}

/** One line for the logged values and, when there is one, a lighter line for the RPE estimate on the same scale. */
function TrendLine({ values, estimate, color, estimateColor, muted }: { values: number[]; estimate?: (number | null)[]; color: string; estimateColor: string; muted: string }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const [width, setWidth] = useState(280);
  const height = 58;
  // Points follow the interface size: centre them on their radius and keep the outermost ones inside.
  const pointRadius = Number(styles.chartPoint.width) / 2;
  const estimateRadius = Number(styles.chartEstimatePoint.width) / 2;
  const inset = Math.ceil(pointRadius) + 1;
  const all = [...values, ...(estimate ?? []).filter((value): value is number => value != null)];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = max - min || 1;
  const place = (value: number, index: number) => ({
    x: inset + (values.length === 1 ? 0 : index * (width - inset * 2) / (values.length - 1)),
    y: height - inset - (value - min) * (height - inset * 2) / span,
  });
  const points = values.map(place);
  const estimatePoints = (estimate ?? []).map((value, index) => (value == null ? null : place(value, index))).filter((point): point is { x: number; y: number } => point != null);
  const segments = (line: { x: number; y: number }[], lineColor: string, key: string, thin = false) => line.slice(1).map((point, index) => {
    const previous = line[index];
    const dx = point.x - previous.x;
    const dy = point.y - previous.y;
    const length = Math.sqrt(dx * dx + dy * dy);
    const angle = Math.atan2(dy, dx) * 180 / Math.PI;
    return <View key={`${key}-${index}`} style={[styles.chartSegment, { width: length, left: (previous.x + point.x - length) / 2, top: (previous.y + point.y) / 2 - 1, backgroundColor: lineColor, transform: [{ rotate: `${angle}deg` }] }, thin && styles.chartSegmentThin]} />;
  });
  return <View onLayout={(event) => setWidth(Math.max(120, event.nativeEvent.layout.width))} style={[styles.chart, { height }]}>
    <View style={[styles.chartBase, { backgroundColor: muted }]} />
    {segments(estimatePoints, estimateColor, 'estimate', true)}
    {estimatePoints.map((point, index) => <View key={`estimate-point-${index}`} style={[styles.chartEstimatePoint, { left: point.x - estimateRadius, top: point.y - estimateRadius, backgroundColor: estimateColor }]} />)}
    {segments(points, color, 'line')}
    {points.map((point, index) => <View key={`point-${index}`} style={[styles.chartPoint, { left: point.x - pointRadius, top: point.y - pointRadius, borderColor: color, backgroundColor: palette.surface }]} />)}
  </View>;
}

function trendUnit(kind: TrendKind, t: TFunction): string {
  if (kind === 'reps') return ` ${t('progress.unitReps')}`;
  if (kind === 'hold') return ' s';
  if (kind === 'distance') return ' m';
  return ' kg';
}

function formatTrendDate(date: Date, locale: string): string {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(date);
}

function VolumeMetric({ label, value, palette }: { label: string; value: string; palette: ReturnType<typeof useTheme>['palette'] }) {
  const styles = useScaledStyles(baseStyles);
  return <View style={styles.volumeItem}>
    <Text style={[styles.volumeValue, { color: palette.text }]}>{value}</Text>
    <Body style={styles.volumeLabel}>{label}</Body>
  </View>;
}

function BalanceMetric({ label, first, second, palette }: { label: string; first: number; second: number; palette: ReturnType<typeof useTheme>['palette'] }) {
  const styles = useScaledStyles(baseStyles);
  const total = first + second;
  const ratio = first === 0 && second === 0 ? '—' : second === 0 ? `${first} : 0` : `${(first / second).toFixed(1)} : 1`;
  return <View style={[styles.balanceBlock, { borderTopColor: palette.border }]}>
    <View style={styles.balanceRow}>
      <Body style={styles.balanceLabel}>{label}</Body>
      <Text style={[styles.balanceValue, { color: palette.text }]}>{ratio}</Text>
      <Body style={styles.balanceCount}>{first} : {second}</Body>
    </View>
    {total > 0 ? <AnimatedProgressFill progress={first / total} color={palette.accent} trackColor={palette.successSoft} height={5} /> : null}
  </View>;
}

function BestRow({ best, label, palette }: { best: PersonalBest; label: string; palette: ReturnType<typeof useTheme>['palette'] }) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const [error, setError] = useState(false);
  const cardRef = useRef<View>(null);
  const date = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(best.achievedAt);
  const share = async () => {
    if (Platform.OS === 'web') { setError(true); return; }
    try {
      if (!(await Sharing.isAvailableAsync()) || !cardRef.current) throw new Error('sharing unavailable');
      const uri = await captureRef(cardRef, { format: 'png', quality: 1, result: 'tmpfile' });
      await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: t('progress.shareBest') });
      setError(false);
    } catch {
      setError(true);
    }
  };
  return <View style={[styles.bestRow, { borderTopColor: palette.border }]}>
    <View ref={cardRef} collapsable={false} style={[styles.bestShareCard, { backgroundColor: palette.surfaceMuted }]}>
      <Text style={[styles.bestBrand, { color: palette.accentStrong }]}>TRACKITBETTER</Text>
      <Text numberOfLines={1} style={[styles.exerciseName, { color: palette.text }]}>{personalBestName(best, t)}</Text>
      <Body>{[label, best.withBands === undefined ? null : t(best.withBands ? 'records.withBands' : 'records.withoutBands'), date].filter(Boolean).join(' · ')}</Body>
      <Text style={[styles.bestValue, { color: palette.accentStrong }]}>{formatBestValue(best)}</Text>
    </View>
    <View style={styles.shareControl}>
      <Pressable accessibilityRole="button" onPress={() => void share()} style={[styles.shareBestButton, { backgroundColor: palette.surfaceMuted }]}><Text style={{ color: palette.accentStrong, fontWeight: '800' }}>{t('progress.shareBest')}</Text></Pressable>
      {error ? <Body style={{ color: palette.warning }}>{Platform.OS === 'web' ? t('progress.shareUnavailable') : t('progress.shareError')}</Body> : null}
    </View>
  </View>;
}

const baseStyles = StyleSheet.create({
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  metricDivider: { width: StyleSheet.hairlineWidth },
  zoneRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, gap: 8 },
  zoneBar: { height: 6, borderRadius: radii.pill, overflow: 'hidden', flexDirection: 'row' },
  zoneItems: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4 },
  zoneItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  zoneDot: { width: 7, height: 7, borderRadius: radii.pill },
  zoneText: { fontFamily: fonts.mono, fontSize: 13 },
  mesocycleHeadline: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 20 },
  customize: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 48 },
  customizeText: { fontWeight: '700', fontSize: 14 },
  pendingTrend: { borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 12, gap: 2 },
  volumeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  volumeItem: { width: '48%', minHeight: 76, justifyContent: 'center', gap: 4 },
  volumeValue: { fontFamily: fonts.display, fontSize: 26, lineHeight: 32, fontVariant: ['tabular-nums'] },
  volumeLabel: { fontSize: 14, lineHeight: 20 },
  // The ratio and count wrap under the pattern pair when the three do not fit on one line.
  balanceBlock: { borderTopWidth: StyleSheet.hairlineWidth, paddingBottom: 8, gap: 4 },
  balanceRow: { minHeight: 42, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  balanceLabel: { flexGrow: 1, flexShrink: 1, flexBasis: 150, fontSize: 13 },
  balanceValue: { minWidth: 54, textAlign: 'right', fontSize: 15, fontWeight: '800' },
  balanceCount: { minWidth: 52, textAlign: 'right', fontSize: 12 },
  legsNudge: { marginTop: 8, fontSize: 13, lineHeight: 19 },
  bestRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10, gap: 7 },
  bestShareCard: { padding: 14, borderRadius: radii.control, gap: 4 },
  bestBrand: { fontSize: 12, fontWeight: '900', letterSpacing: 1 },
  shareControl: { gap: 4 },
  shareBestButton: { minHeight: 48, borderRadius: radii.control, alignItems: 'center', justifyContent: 'center' },
  trendCard: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12, paddingBottom: 8, gap: 8 },
  // The value wraps under the exercise name when both do not fit on one line.
  trendHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  trendLatest: { alignItems: 'flex-end' },
  trendDelta: { fontSize: 12, fontWeight: '700' },
  chart: { position: 'relative', width: '100%', overflow: 'hidden' },
  chartBase: { position: 'absolute', height: StyleSheet.hairlineWidth, left: 0, right: 0, top: 29 },
  chartSegment: { position: 'absolute', height: 2 },
  chartSegmentThin: { height: 1.5, opacity: 0.8 },
  chartEstimatePoint: { position: 'absolute', width: 6, height: 6, borderRadius: 3 },
  trendEstimate: { fontSize: 12, fontWeight: '700' },
  chartPoint: { position: 'absolute', width: 8, height: 8, borderRadius: 4, borderWidth: 2 },
  trendDates: { flexDirection: 'row', justifyContent: 'space-between' },
  trendDate: { fontSize: 12 },
  bestText: { flexGrow: 1, flexShrink: 1, flexBasis: 160, gap: 3 },
  exerciseName: { fontSize: 15, fontWeight: '700' },
  bestValue: { fontFamily: fonts.display, fontSize: 24, lineHeight: 30, fontVariant: ['tabular-nums'] },
  empty: { gap: 6, paddingVertical: 10 },
  loadingCard: { minHeight: 170, alignItems: 'center', justifyContent: 'center' },
});
