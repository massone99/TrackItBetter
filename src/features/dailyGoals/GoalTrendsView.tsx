import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import type { DailyGoal, GoalPeriod } from '../../domain/dailyGoals';
import type { PeriodResult } from '../../domain/goalHistory';
import {
  buildGoalTrends,
  defaultWindowForPeriod,
  windowsForPeriod,
  type GoalTrendBucket,
  type GoalTrendDirection,
  type GoalTrendItem,
  type GoalTrendWindow,
} from '../../domain/goalTrends';
import { Body, Card, Label, Metric, SectionTitle, SegmentedControl, Text, tapFeedback } from '../../shared/components/ui';
import { AnimatedProgressFill } from '../../shared/components/Motion';
import { Sparkline } from '../../shared/components/Sparkline';
import { Paged } from '../../shared/components/paging';
import { pressable } from '../../shared/components/pressable';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { fonts } from '../../shared/theme/typography';
import { radii, spacing } from '../../shared/theme/tokens';
import { goalAmount, goalAmountUnit, goalKeyLabel } from './labels';

function formatShortDate(date: Date, locale: string): string {
  try {
    return date.toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  } catch {
    return `${date.getMonth() + 1}/${date.getDate()}`;
  }
}

function TrendBadge({ deltaPct, direction, t }: { deltaPct: number; direction: GoalTrendDirection; t: TFunction }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const bg = direction === 'rising' ? palette.successSoft : direction === 'dipping' ? palette.recordSoft : palette.surfaceMuted;
  const fg = direction === 'rising' ? palette.success : direction === 'dipping' ? palette.warning : palette.textMuted;
  const text = direction === 'rising'
    ? t('goalTrends.deltaUp', { delta: Math.abs(deltaPct) })
    : direction === 'dipping'
      ? t('goalTrends.deltaDown', { delta: Math.abs(deltaPct) })
      : t('goalTrends.deltaSteady');
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={[styles.badgeText, { color: fg }]}>{text}</Text>
    </View>
  );
}

function CompletionChart({ buckets, locale }: { buckets: readonly GoalTrendBucket[]; locale: string }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  if (buckets.length === 0) return null;
  const compactGap = buckets.length > 14 ? 2 : 4;
  return (
    <View style={styles.chartWrap}>
      <View style={[styles.chartBars, { gap: compactGap }]}>
        {buckets.map((bucket) => {
          const barHeight = bucket.completionPct > 0 ? Math.max(8, Math.round((bucket.completionPct / 100) * 64)) : 4;
          const fillColor = bucket.allReached
            ? palette.success
            : bucket.completionPct > 0
              ? palette.accent
              : palette.surfaceMuted;
          return (
            <View key={bucket.start.toISOString()} style={styles.chartCol}>
              <View style={styles.chartTrack}>
                <View
                  style={[
                    styles.chartFill,
                    {
                      height: barHeight,
                      backgroundColor: fillColor,
                      borderColor: bucket.current ? palette.text : fillColor,
                      borderWidth: bucket.current ? 1.5 : 0,
                    },
                  ]}
                />
              </View>
            </View>
          );
        })}
      </View>
      <View style={styles.chartAxis}>
        <Text style={[styles.axisLabel, { color: palette.textMuted }]}>
          {formatShortDate(buckets[0].start, locale)}
        </Text>
        <Text style={[styles.axisLabel, { color: palette.text }]}>
          {formatShortDate(buckets[buckets.length - 1].end, locale)}
        </Text>
      </View>
    </View>
  );
}

export function GoalTrendsView({
  period,
  goals,
  results,
}: {
  period: GoalPeriod;
  goals: readonly DailyGoal[];
  results: readonly PeriodResult[];
}) {
  const styles = useScaledStyles(baseStyles);
  const { t, i18n } = useTranslation();
  const { palette, largeText } = useTheme();

  const windows = windowsForPeriod(period);
  const [windowChoice, setWindowChoice] = useState<GoalTrendWindow>(() => defaultWindowForPeriod(period));
  const activeWindow = windows.includes(windowChoice) ? windowChoice : defaultWindowForPeriod(period);
  const [selectedGoalId, setSelectedGoalId] = useState<string | null>(null);

  const trends = useMemo(
    () => buildGoalTrends(results, goals, period, activeWindow, selectedGoalId),
    [results, goals, period, activeWindow, selectedGoalId],
  );

  const focusedGoal = trends.selectedGoalId
    ? goals.find((goal) => goal.id === trends.selectedGoalId) ?? null
    : null;

  const chartTitle = period === 'week'
    ? t('goalTrends.chartWeekTitle')
    : activeWindow === '14d'
      ? t('goalTrends.chartDayTitle')
      : t('goalTrends.chartWeeklyAvgTitle');

  return (
    <View style={styles.stack}>
      <SegmentedControl<GoalTrendWindow>
        value={activeWindow}
        onChange={setWindowChoice}
        options={windows.map((id) => ({ value: id, label: t(`goalTrends.window.${id}`) }))}
      />

      <Card>
        <SectionTitle
          title={t('goalTrends.consistencyTitle')}
          action={<TrendBadge deltaPct={trends.deltaPct} direction={trends.direction} t={t} />}
        />

        {focusedGoal ? (
          <View style={[styles.focusBanner, { backgroundColor: palette.accentSoft, borderColor: palette.border }]}>
            <Text style={[styles.focusText, { color: palette.accentStrong }]}>
              {t('goalTrends.showingGoal', { name: goalKeyLabel(focusedGoal, t) })}
            </Text>
            <Pressable
              accessibilityRole="button"
              hitSlop={10}
              onPress={() => { tapFeedback(); setSelectedGoalId(null); }}
              style={pressable(styles.clearButton)}
            >
              <Text style={[styles.clearText, { color: palette.accentStrong }]}>{t('goalTrends.clearFocus')}</Text>
            </Pressable>
          </View>
        ) : null}

        <View style={styles.metrics}>
          <Metric
            compact
            label={focusedGoal ? t('goalTrends.hitRate') : t('goalTrends.allReached')}
            value={`${trends.allReachedPct}%`}
          />
          {largeText ? null : <View style={[styles.metricDivider, { backgroundColor: palette.border }]} />}
          <Metric
            compact
            label={t('goalTrends.avgCompletion')}
            value={`${trends.avgCompletionPct}%`}
          />
          {largeText ? null : <View style={[styles.metricDivider, { backgroundColor: palette.border }]} />}
          <Metric
            compact
            label={period === 'week' ? t('goalTrends.activeWeeks') : t('goalTrends.activeDays')}
            value={`${trends.allReachedCount}/${trends.activePeriods}`}
          />
        </View>

        <View style={[styles.chartSection, { borderTopColor: palette.border }]}>
          <Label>{chartTitle}</Label>
          <CompletionChart buckets={trends.buckets} locale={i18n.language} />
        </View>
      </Card>

      <Card>
        <SectionTitle title={t('goalTrends.byGoalTitle')} />
        {trends.items.length === 0 ? (
          <Body>{t('goalTrends.noRecurring')}</Body>
        ) : (
          <>
            <Label>{t('goalTrends.tapToFocus')}</Label>
            <Paged items={trends.items} pageSize={10}>
              {(shown) => shown.map((item, index) => (
                <GoalTrendRow
                  key={item.goal.id}
                  item={item}
                  period={period}
                  first={index === 0}
                  selected={trends.selectedGoalId === item.goal.id}
                  t={t}
                  onPress={() => {
                    tapFeedback();
                    setSelectedGoalId((prev) => (prev === item.goal.id ? null : item.goal.id));
                  }}
                />
              ))}
            </Paged>
          </>
        )}
      </Card>
    </View>
  );
}

function GoalTrendRow({
  item,
  period,
  first,
  selected,
  t,
  onPress,
}: {
  item: GoalTrendItem;
  period: GoalPeriod;
  first: boolean;
  selected: boolean;
  t: TFunction;
  onPress: () => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const name = goalKeyLabel(item.goal, t);
  const avgDoneText = goalAmount(item.goal.measure, Math.round(item.avgDone));
  const targetText = goalAmountUnit(item.goal.measure, item.target, t);
  const avgCopy = period === 'week'
    ? t('goalTrends.avgPerWeek', { done: avgDoneText, target: targetText })
    : t('goalTrends.avgPerDay', { done: avgDoneText, target: targetText });
  const barColor = item.hitRatePct >= 80 ? palette.success : palette.accent;
  const sparkColor = item.direction === 'rising' ? palette.success : item.direction === 'dipping' ? palette.warning : palette.accent;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={pressable([
        styles.goalRow,
        !first && { borderTopColor: palette.border, borderTopWidth: StyleSheet.hairlineWidth },
        selected && { backgroundColor: palette.accentSoft, borderRadius: radii.control, paddingHorizontal: 8 },
      ])}
    >
      <View style={styles.goalTop}>
        <View style={styles.goalTitleWrap}>
          <Text style={[styles.goalName, { color: palette.text }]}>{name}</Text>
          <Text style={[styles.goalHit, { color: item.hitRatePct >= 80 ? palette.success : palette.text }]}>
            {`${item.hitRatePct}%`}
          </Text>
        </View>
        <Sparkline values={item.series} color={sparkColor} />
      </View>
      <AnimatedProgressFill progress={item.hitRatePct / 100} color={barColor} trackColor={palette.surfaceMuted} height={6} />
      <View style={styles.goalFooter}>
        <Text style={[styles.goalMeta, { color: palette.textMuted }]}>
          {t('goalTrends.hitSummary', { reached: item.reachedCount, total: item.activeCount, pct: item.hitRatePct })}
          {' · '}
          {avgCopy}
        </Text>
        <TrendBadge deltaPct={item.deltaPct} direction={item.direction} t={t} />
      </View>
    </Pressable>
  );
}

const baseStyles = StyleSheet.create({
  stack: { gap: spacing.md },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  metricDivider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch' },
  focusBanner: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.control,
    borderWidth: 1,
  },
  focusText: { fontFamily: fonts.semibold, fontSize: 13, flexShrink: 1 },
  clearButton: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 4 },
  clearText: { fontFamily: fonts.semibold, fontSize: 13 },
  chartSection: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12, gap: 8 },
  chartWrap: { gap: 8 },
  chartBars: { flexDirection: 'row', alignItems: 'flex-end', paddingTop: 4 },
  chartCol: { flex: 1, alignItems: 'center' },
  chartTrack: { width: '100%', minHeight: 68, justifyContent: 'flex-end' },
  chartFill: { width: '100%', borderRadius: radii.small },
  chartAxis: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  axisLabel: { fontFamily: fonts.mono, fontSize: 12 },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: radii.pill, alignSelf: 'flex-start' },
  badgeText: { fontFamily: fonts.semibold, fontSize: 12, fontVariant: ['tabular-nums'] },
  goalRow: { paddingVertical: 12, gap: 8, minHeight: 48 },
  goalTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  goalTitleWrap: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  goalName: { fontFamily: fonts.semibold, fontSize: 15, flexShrink: 1 },
  goalHit: { fontFamily: fonts.display, fontSize: 22, lineHeight: 24, fontVariant: ['tabular-nums'] },
  goalFooter: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  goalMeta: { fontFamily: fonts.mono, fontSize: 12, flexShrink: 1 },
});
