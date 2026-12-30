import { useCallback, useRef, useState } from 'react';
import { router, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../../src/shared/components/Text';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { ActionButton, Body, Card, Heading, Icon, Label, ListGroup, ListRow, Metric, PageHeading, Screen, SectionTitle, SegmentedControl, SkeletonCard, tapFeedback } from '../../src/shared/components/ui';
import { LoadError } from '../../src/shared/components/LoadError';
import { HelpTopicButton } from '../../src/shared/components/Help';
import { AnimatedProgressFill, StaggerReveal } from '../../src/shared/components/Motion';
import { getProgressSnapshot } from '../../src/features/analytics/repository';
import { InolWeeklyCard } from '../../src/features/analytics/InolWeeklyCard';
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
import { pressable } from '../../src/shared/components/pressable';
import { Sparkline } from '../../src/shared/components/Sparkline';
import { Chevron, Unfold } from '../../src/shared/components/Unfold';


type ProgressTab = 'overview' | 'analytics' | 'records';

export default function ProgressScreen() {
  const styles = useScaledStyles(baseStyles);
  const { t, i18n } = useTranslation();
  const { palette, largeText } = useTheme();
  const [tab, setTab] = useState<ProgressTab>('overview');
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
      <SegmentedControl<ProgressTab>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'overview', label: t('progress.tabs.overview') },
          { value: 'analytics', label: t('progress.tabs.analytics') },
          { value: 'records', label: t('progress.tabs.records') },
        ]}
      />
      {!snapshot ? (
        failed ? (
          <LoadError onRetry={() => { setFailed(false); getProgressSnapshot().then(setSnapshot).catch(() => setFailed(true)); }} />
        ) : (
          <>
            <SkeletonCard lines={3} />
            <SkeletonCard lines={2} />
          </>
        )
      ) : (
        <>
          {tab === 'overview' ? (
            <>
              <StaggerReveal delay={0}><Card>
                <SectionTitle
                  title={t('progress.week')}
                  action={(
                    <Pressable
                      testID="progress-hard-sets-link"
                      accessibilityRole="button"
                      hitSlop={12}
                      onPress={() => router.push('/hard-sets' as never)}
                      style={pressable(styles.customize)}
                    >
                      <Text style={[styles.customizeText, { color: palette.accentStrong }]}>{t('hardSetsAnalysis.detailsAction')}</Text>
                      <Icon name="chevron-forward" size={16} color={palette.accentStrong} />
                    </Pressable>
                  )}
                />
                <View style={styles.metrics}>
                  <Metric compact label={t('progress.sessions')} value={snapshot.weekSessions} />
                  {largeText ? null : <View style={[styles.metricDivider, { backgroundColor: palette.border }]} />}
                  <Metric compact label={t('progress.sets')} value={snapshot.weekSets} />
                  {largeText ? null : <View style={[styles.metricDivider, { backgroundColor: palette.border }]} />}
                  <Metric compact label={t('hardSets.title')} value={snapshot.weekHard.rated > 0 ? snapshot.weekHard.hard : '—'} />
                </View>
                {snapshot.weekHard.total > snapshot.weekHard.rated ? <Label>{t('hardSets.unrated', { count: snapshot.weekHard.total - snapshot.weekHard.rated })}</Label> : null}
                {snapshot.weekHard.rated > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push('/hard-sets' as never)}
                    style={pressable([styles.zoneRow, { borderTopColor: palette.border }])}
                  >
                    <Label>{t('progress.hardByGroup')}</Label>
                    <View style={styles.zoneItems}>
                      {snapshot.weekHardByGroup.map(({ group, hard }) => (
                        <Text key={group} style={[styles.zoneText, { color: hard > 0 ? palette.text : palette.textMuted }]}>{`${t(`library.category.${group}`)} ${hard}`}</Text>
                      ))}
                    </View>
                  </Pressable>
                ) : null}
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
              </Card></StaggerReveal>
              {snapshot.mesocycle ? (
                <StaggerReveal delay={60}>
                  <Card style={snapshot.mesocycle.state === 'deload_window' ? { borderColor: palette.warning } : undefined}>
                    <SectionTitle
                      title={t('progress.mesocycleTitle')}
                      action={(
                        <Pressable accessibilityRole="button" hitSlop={10} onPress={() => router.push({ pathname: '/principles', params: { section: 'fatigue' } })} style={pressable(styles.customize)}>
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
              <StaggerReveal delay={80}><Card>
                <SectionTitle
                  title={t('progress.trends')}
                  action={<Pressable accessibilityRole="button" hitSlop={10} onPress={() => setTrendSettingsOpen(true)} style={pressable(styles.customize)}>
                    <Icon name="options-outline" size={16} color={palette.accentStrong} />
                    <Text style={[styles.customizeText, { color: palette.accentStrong }]}>{t('trendSettings.customize')}</Text>
                  </Pressable>}
                />
                {slots.length ? slots.map((slot, index) => slot.trend ? (
                  <TrendCard key={slot.exerciseId} first={index === 0} trend={slot.trend} label={t(`progress.trendKind.${slot.trend.kind}`)} palette={palette} locale={i18n.language} />
                ) : (
                  <Pressable key={slot.exerciseId} accessibilityRole="button" onPress={() => router.push({ pathname: '/exercise/[id]', params: { id: slot.exerciseId } })} onLongPress={() => openExercisePage(slot.exerciseId)} style={pressable([styles.pendingTrend, { borderTopColor: palette.border }])}>
                    <Text numberOfLines={1} style={[styles.exerciseName, { color: palette.text }]}>{exerciseNames.get(slot.exerciseId) ?? ''}</Text>
                    <Body>{t('trendSettings.notEnough')}</Body>
                  </Pressable>
                )) : <Body>{t('progress.trendEmpty')}</Body>}
              </Card></StaggerReveal>
              <StaggerReveal delay={120}>
                <InolWeeklyCard />
              </StaggerReveal>
            </>
          ) : null}

          {tab === 'analytics' ? (
            <>
              <ListGroup>
                <ListRow icon="flame-outline" title={t('hardSetsAnalysis.open')} subtitle={t('hardSetsAnalysis.openBody')} onPress={() => router.push('/hard-sets' as never)} />
                <ListRow icon="heart-outline" title={t('status.open')} subtitle={t('status.openBody')} onPress={() => router.push('/status' as never)} />
                <ListRow icon="stats-chart-outline" title={t('stats.open')} subtitle={t('stats.openBody')} onPress={() => router.push('/stats')} />
                <ListRow icon="pulse-outline" title={t('perfLab.open')} subtitle={t('perfLab.openBody')} onPress={() => router.push('/performance-lab' as never)} />
                <ListRow icon="speedometer-outline" title={t('vbt.progressOpen')} subtitle={t('vbt.progressOpenBody')} onPress={() => router.push('/vbt' as never)} />
                <ListRow icon="bar-chart-outline" title={t('progress.stats')} onPress={() => router.push('/training-stats')} />
              </ListGroup>
              {snapshot.weeklyBalance.totalSets > 0 ? (
                <Card>
                  <SectionTitle
                    title={t('progress.balance')}
                    action={(
                      <View style={styles.balanceActions}>
                        <HelpTopicButton title={t('progress.balance')} sections={[{ body: t('progress.balanceNote') }]} />
                        <Pressable accessibilityRole="button" hitSlop={10} onPress={() => router.push({ pathname: '/principles', params: { section: 'balance' } })} style={pressable(styles.customize)}>
                          <Icon name="book-outline" size={16} color={palette.accentStrong} />
                          <Text style={[styles.customizeText, { color: palette.accentStrong }]}>{t('principles.shortLink')}</Text>
                        </Pressable>
                      </View>
                    )}
                  />
                  <BalanceMetric label={t('progress.pushPull')} first={snapshot.weeklyBalance.pushSets} second={snapshot.weeklyBalance.pullSets} palette={palette} />
                  {(snapshot.weeklyBalance.horizontalPushSets + snapshot.weeklyBalance.horizontalPullSets) > 0 ? <BalanceMetric label={t('progress.horizontal')} first={snapshot.weeklyBalance.horizontalPushSets} second={snapshot.weeklyBalance.horizontalPullSets} palette={palette} /> : null}
                  {(snapshot.weeklyBalance.verticalPushSets + snapshot.weeklyBalance.verticalPullSets) > 0 ? <BalanceMetric label={t('progress.vertical')} first={snapshot.weeklyBalance.verticalPushSets} second={snapshot.weeklyBalance.verticalPullSets} palette={palette} /> : null}
                  {snapshot.weeklyBalance.showLegsNudge ? <Text style={[styles.legsNudge, { color: palette.text }]}>{t('progress.legsNudge')}</Text> : null}
                </Card>
              ) : null}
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
            </>
          ) : null}

          {tab === 'records' ? (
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
          ) : null}

          <TrendSettings visible={trendSettingsOpen} choice={trendChoice} onChange={changeTrendChoice} onClose={() => setTrendSettingsOpen(false)} />
        </>
      )}
    </Screen>
  );
}

/** Opens the statistics explorer on the same exercise and measure. */
const TREND_METRIC: Record<TrendKind, string> = { reps: 'bestReps', hold: 'bestHold', effective_load: 'bestLoad', added_load: 'bestLoad', estimated1rm: 'bestE1rm', distance: 'distanceM' };

type TrendDirection = 'rising' | 'steady' | 'dipping';

interface TrendStats {
  min: number;
  max: number;
  avg: number;
  first: number;
  latest: number;
  delta: number;
  deltaPct: number | null;
  peakIndex: number;
  movingAvg: number[] | null;
  regStart: number;
  regEnd: number;
  direction: TrendDirection;
}

function computeTrendStats(values: readonly number[]): TrendStats {
  const n = values.length;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const sum = values.reduce((acc, v) => acc + v, 0);
  const avg = Math.round((sum / Math.max(1, n)) * 10) / 10;
  const first = values[0];
  const latest = values[n - 1];
  const delta = latest - first;
  const deltaPct = first > 0 ? Math.round(((latest - first) / first) * 100) : null;

  let peakIndex = 0;
  for (let i = 0; i < n; i += 1) {
    if (values[i] >= values[peakIndex]) peakIndex = i;
  }

  const movingAvg =
    n >= 4
      ? values.map((_, i) => {
          const start = Math.max(0, i - 2);
          const slice = values.slice(start, i + 1);
          return slice.reduce((acc, v) => acc + v, 0) / slice.length;
        })
      : null;

  let regStart = first;
  let regEnd = latest;
  if (n >= 2) {
    const meanX = (n - 1) / 2;
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i += 1) {
      const dx = i - meanX;
      num += dx * (values[i] - avg);
      den += dx * dx;
    }
    const slope = den > 0 ? num / den : 0;
    const intercept = avg - slope * meanX;
    regStart = intercept;
    regEnd = intercept + slope * (n - 1);
  }

  const relChange = (regEnd - regStart) / (avg || 1);
  const direction: TrendDirection =
    relChange >= 0.03 ? 'rising' : relChange <= -0.03 ? 'dipping' : 'steady';

  return { min, max, avg, first, latest, delta, deltaPct, peakIndex, movingAvg, regStart, regEnd, direction };
}

/** One exercise on one row: which way it goes, its shape and its latest value. The full chart opens under it. */
function TrendCard({ first, trend, label, palette, locale }: { first: boolean; trend: ExerciseTrend; label: string; palette: ReturnType<typeof useTheme>['palette']; locale: string }) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { largeText } = useTheme();
  // Estimates are per workout; line them up with the logged points by workout date.
  const estimateByDate = new Map((trend.estimate ?? []).map((point) => [point.date.getTime(), point.value]));
  const estimate = trend.estimate?.length ? trend.points.map((point) => estimateByDate.get(point.date.getTime()) ?? null) : undefined;
  const latestEstimate = trend.estimate?.[trend.estimate.length - 1]?.value;
  const values = trend.points.map((point) => point.value);
  const stats = computeTrendStats(values);
  const unit = trendUnit(trend.kind, t);
  const deltaSign = stats.delta > 0 ? '+' : '';
  const pctText = stats.deltaPct !== null ? ` (${stats.deltaPct > 0 ? '+' : ''}${stats.deltaPct}%)` : '';
  const deltaText = `${deltaSign}${formatNumber(stats.delta)}${unit}${pctText}`;
  // The direction is the slope of every session, the change is first against last: when one bad (or good) day makes
  // them disagree, only the direction is said.
  const agrees = stats.direction === 'rising' ? stats.delta > 0 : stats.direction === 'dipping' ? stats.delta < 0 : stats.delta === 0;
  const summary = [t(`progress.trendDir_${stats.direction}`), agrees && stats.delta !== 0 ? deltaText : null].filter(Boolean).join(' · ');
  const directionColor =
    stats.direction === 'rising'
      ? palette.success
      : stats.direction === 'dipping'
        ? palette.warning
        : palette.textMuted;
  const metric = latestEstimate != null ? (trend.kind === 'hold' ? 'estMaxHold' : 'estMaxReps') : TREND_METRIC[trend.kind];
  const [open, setOpen] = useState(false);
  const openStats = () => router.push({ pathname: '/stats', params: { exerciseId: trend.exerciseId, metric } });
  const midIndex = trend.points.length >= 3 ? Math.floor((trend.points.length - 1) / 2) : null;

  return <View style={[styles.trendCard, first && styles.trendCardFirst, { borderTopColor: palette.border }]}>
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={`${trend.exerciseName} · ${label}: ${formatNumber(stats.latest)}${unit}, ${summary}`}
      onPress={() => { tapFeedback('selection'); setOpen((value) => !value); }}
      onLongPress={() => openExercisePage(trend.exerciseId)}
      style={pressable(styles.trendHeader)}
    >
      <View style={[styles.bestText, largeText && styles.fullRow]}>
        <Text numberOfLines={largeText ? 3 : 2} style={[styles.exerciseName, { color: palette.text }]}>{trend.exerciseName}</Text>
        <Text style={[styles.trendDelta, { color: directionColor }]}>{summary}</Text>
      </View>
      {largeText ? null : <Sparkline values={values} color={directionColor} />}
      <Text style={[styles.bestValue, { color: palette.text }]}>{formatNumber(stats.latest)}<Text style={[styles.trendUnit, { color: palette.textMuted }]}>{unit}</Text></Text>
      <Chevron open={open} color={palette.textMuted} />
    </Pressable>
    {open ? <Unfold style={styles.trendDetail}>
    <Body>{label}</Body>
    <View style={styles.trendStatsStrip}>
      <Text style={[styles.trendStatText, { color: palette.textMuted }]}>
        {`${t('progress.trendStatBest')}: ${formatNumber(stats.max)}${unit}`}
      </Text>
      <Text style={[styles.trendStatText, { color: palette.textMuted }]}>
        {`${t('progress.trendStatAvg')}: ${formatNumber(stats.avg)}${unit}`}
      </Text>
      <Text style={[styles.trendStatText, { color: palette.textMuted }]}>
        {`${t('progress.trendStatSessions')}: ${values.length}`}
      </Text>
    </View>
    {latestEstimate != null ? <Text style={[styles.trendEstimate, { color: palette.record }]}>{t('estimate.trendLine', { value: `${formatNumber(Math.round(latestEstimate))}${unit}` })}</Text> : null}
    <TrendLine
      values={values}
      estimate={estimate}
      movingAvg={stats.movingAvg}
      regStart={stats.regStart}
      regEnd={stats.regEnd}
      peakIndex={stats.peakIndex}
      unit={unit}
      color={palette.accentStrong}
      directionColor={directionColor}
      estimateColor={palette.record}
      muted={palette.border}
    />
    <View style={styles.trendDates}>
      <Body style={styles.trendDate}>{formatTrendDate(trend.points[0].date, locale)}</Body>
      {midIndex !== null ? <Body style={styles.trendDate}>{formatTrendDate(trend.points[midIndex].date, locale)}</Body> : null}
      <Body style={styles.trendDate}>{formatTrendDate(trend.points[trend.points.length - 1].date, locale)}</Body>
    </View>
    <View style={styles.trendLegend}>
      <View style={styles.trendLegendItem}>
        <View style={[styles.trendLegendDot, { backgroundColor: palette.accentStrong }]} />
        <Text style={[styles.trendLegendText, { color: palette.textMuted }]}>{t('progress.trendLegendLogged')}</Text>
      </View>
      <View style={styles.trendLegendItem}>
        <View style={[styles.trendLegendLine, { backgroundColor: directionColor }]} />
        <Text style={[styles.trendLegendText, { color: palette.textMuted }]}>{t('progress.trendLegendTrend')}</Text>
      </View>
      {stats.movingAvg ? (
        <View style={styles.trendLegendItem}>
          <View style={[styles.trendLegendLine, { backgroundColor: palette.accent }]} />
          <Text style={[styles.trendLegendText, { color: palette.textMuted }]}>{t('progress.trendLegendAvg')}</Text>
        </View>
      ) : null}
      {estimate ? (
        <View style={styles.trendLegendItem}>
          <View style={[styles.trendLegendDot, { backgroundColor: palette.record }]} />
          <Text style={[styles.trendLegendText, { color: palette.textMuted }]}>{t('progress.trendLegendEstimate')}</Text>
        </View>
      ) : null}
    </View>
    <Pressable accessibilityRole="button" onPress={openStats} style={pressable(styles.trendLink)}>
      <Text style={[styles.customizeText, { color: palette.accentStrong }]}>{t('progress.openStats')}</Text>
      <Icon name="chevron-forward" size={16} color={palette.accentStrong} />
    </Pressable>
    </Unfold> : null}
  </View>;
}

/** Multi-layer trend chart: logged values, peak/latest markers, 3-session moving average, linear regression, and optional RPE estimate. */
function TrendLine({
  values,
  estimate,
  movingAvg,
  regStart,
  regEnd,
  peakIndex,
  unit,
  color,
  directionColor,
  estimateColor,
  muted,
}: {
  values: number[];
  estimate?: (number | null)[];
  movingAvg: number[] | null;
  regStart: number;
  regEnd: number;
  peakIndex: number;
  unit: string;
  color: string;
  directionColor: string;
  estimateColor: string;
  muted: string;
}) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const [width, setWidth] = useState(280);
  const height = 108;
  // Points follow the interface size: centre them on their radius and keep the outermost ones inside.
  const pointRadius = Number(styles.chartPoint.width) / 2;
  const estimateRadius = Number(styles.chartEstimatePoint.width) / 2;
  const peakRadius = Number(styles.chartPeakPoint.width) / 2;
  const inset = Math.max(Math.ceil(peakRadius) + 2, 16);
  const all = [
    ...values,
    regStart,
    regEnd,
    ...(movingAvg ?? []),
    ...(estimate ?? []).filter((value): value is number => value != null),
  ];
  const min = Math.min(...all);
  const max = Math.max(...all);
  const mid = (min + max) / 2;
  const span = max - min || 1;
  const place = (value: number, index: number) => ({
    x: inset + (values.length === 1 ? 0 : index * (width - inset * 2) / (values.length - 1)),
    y: height - inset - (value - min) * (height - inset * 2) / span,
  });
  const points = values.map(place);
  const movingPoints = movingAvg ? movingAvg.map(place) : [];
  const regPoints = values.length >= 2 ? [place(regStart, 0), place(regEnd, values.length - 1)] : [];
  const estimatePoints = (estimate ?? []).map((value, index) => (value == null ? null : place(value, index))).filter((point): point is { x: number; y: number } => point != null);
  const segments = (line: { x: number; y: number }[], lineColor: string, key: string, thin = false, opacity = 1) => line.slice(1).map((point, index) => {
    const previous = line[index];
    const dx = point.x - previous.x;
    const dy = point.y - previous.y;
    const length = Math.sqrt(dx * dx + dy * dy);
    if (Math.abs(dy) > Math.abs(dx)) {
      const angle = (Math.atan2(dy, dx) * 180) / Math.PI - 90;
      return <View key={`${key}-${index}`} style={[styles.chartSegmentVert, { height: length, left: (previous.x + point.x) / 2 - 1, top: (previous.y + point.y - length) / 2, backgroundColor: lineColor, opacity, transform: [{ rotate: `${angle}deg` }] }, thin && styles.chartSegmentVertThin]} />;
    }
    const angle = Math.atan2(dy, dx) * 180 / Math.PI;
    return <View key={`${key}-${index}`} style={[styles.chartSegment, { width: length, left: (previous.x + point.x - length) / 2, top: (previous.y + point.y) / 2 - 1, backgroundColor: lineColor, opacity, transform: [{ rotate: `${angle}deg` }] }, thin && styles.chartSegmentThin]} />;
  });
  return (
    <View style={styles.chartWrap}>
      <View style={styles.chartScaleCol}>
        <Text style={[styles.chartScaleText, { color: palette.textMuted }]}>{`${formatNumber(Math.round(max * 10) / 10)}${unit}`}</Text>
        <Text style={[styles.chartScaleText, { color: palette.textMuted }]}>{`${formatNumber(Math.round(mid * 10) / 10)}${unit}`}</Text>
        <Text style={[styles.chartScaleText, { color: palette.textMuted }]}>{`${formatNumber(Math.round(min * 10) / 10)}${unit}`}</Text>
      </View>
      <View onLayout={(event) => setWidth(Math.max(120, event.nativeEvent.layout.width))} style={[styles.chart, { height }]}>
        <View style={[styles.chartGridLine, { top: inset, backgroundColor: muted }]} />
        <View style={[styles.chartGridLine, { top: height / 2, backgroundColor: muted }]} />
        <View style={[styles.chartGridLine, { top: height - inset, backgroundColor: muted }]} />
        {segments(regPoints, directionColor, 'reg', false, 0.45)}
        {segments(movingPoints, palette.accent, 'mavg', true, 0.6)}
        {segments(estimatePoints, estimateColor, 'estimate', true, 0.8)}
        {estimatePoints.map((point, index) => <View key={`estimate-point-${index}`} style={[styles.chartEstimatePoint, { left: point.x - estimateRadius, top: point.y - estimateRadius, backgroundColor: estimateColor }]} />)}
        {segments(points, color, 'line')}
        {points.map((point, index) => {
          const isPeak = index === peakIndex && values.length > 1;
          const isLatest = index === points.length - 1;
          if (isPeak) {
            return <View key={`point-${index}`} style={[styles.chartPeakPoint, { left: point.x - peakRadius, top: point.y - peakRadius, borderColor: palette.record, backgroundColor: isLatest ? palette.record : palette.surface }]} />;
          }
          return <View key={`point-${index}`} style={[styles.chartPoint, { left: point.x - pointRadius, top: point.y - pointRadius, borderColor: color, backgroundColor: isLatest ? color : palette.surface }]} />;
        })}
      </View>
    </View>
  );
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
      <Pressable accessibilityRole="button" onPress={() => void share()} style={pressable([styles.shareBestButton, { backgroundColor: palette.surfaceMuted }])}><Text style={{ color: palette.accentStrong, fontWeight: '800' }}>{t('progress.shareBest')}</Text></Pressable>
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
  balanceActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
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
  trendCard: { borderTopWidth: StyleSheet.hairlineWidth },
  trendCardFirst: { borderTopWidth: 0 },
  trendDetail: { gap: 8, paddingBottom: 8 },
  trendUnit: { fontFamily: fonts.body, fontSize: 13 },
  trendLink: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 48, alignSelf: 'flex-start' },
  // The value wraps under the exercise name when both do not fit on one line.
  trendHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 60, paddingVertical: 8 },
  trendDelta: { fontSize: 12, fontWeight: '700' },
  trendStatsStrip: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 4 },
  trendStatText: { fontFamily: fonts.mono, fontSize: 12 },
  chartWrap: { flexDirection: 'row', alignItems: 'stretch', gap: 6 },
  chartScaleCol: { justifyContent: 'space-between', paddingVertical: 2 },
  chartScaleText: { fontFamily: fonts.mono, fontSize: 12, fontVariant: ['tabular-nums'] },
  chart: { flex: 1, position: 'relative', overflow: 'hidden' },
  chartGridLine: { position: 'absolute', height: StyleSheet.hairlineWidth, left: 0, right: 0, opacity: 0.7 },
  chartSegment: { position: 'absolute', height: 2 },
  chartSegmentThin: { height: 1.5, opacity: 0.8 },
  chartSegmentVert: { position: 'absolute', width: 2 },
  chartSegmentVertThin: { width: 1.5, opacity: 0.8 },
  chartEstimatePoint: { position: 'absolute', width: 6, height: 6, borderRadius: 3 },
  trendEstimate: { fontSize: 12, fontWeight: '700' },
  chartPoint: { position: 'absolute', width: 8, height: 8, borderRadius: 4, borderWidth: 2 },
  chartPeakPoint: { position: 'absolute', width: 10, height: 10, borderRadius: 5, borderWidth: 2.5 },
  trendDates: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 6 },
  trendDate: { fontSize: 12 },
  trendLegend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 4 },
  trendLegendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  trendLegendDot: { width: 7, height: 7, borderRadius: 4 },
  trendLegendLine: { width: 12, height: 2, borderRadius: 1 },
  trendLegendText: { fontSize: 12 },
  bestText: { flexGrow: 1, flexShrink: 1, flexBasis: 128, gap: 2 },
  // Large text: the name takes the row and the value goes under it.
  fullRow: { flexBasis: '100%' },
  exerciseName: { fontSize: 15, fontWeight: '700' },
  bestValue: { fontFamily: fonts.display, fontSize: 24, lineHeight: 30, fontVariant: ['tabular-nums'] },
  empty: { gap: 6, paddingVertical: 10 },
  loadingCard: { minHeight: 170, alignItems: 'center', justifyContent: 'center' },
});
