import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import {
  DEFAULT_PHYSICAL_STATUS_CONFIG,
  type MobilityComparison,
  type PhysicalStatusAnalysis,
  type PhysicalStatusEntry,
  type RecoveryFactor,
  type RecoveryVerdict,
} from '../src/domain/physicalStatus';
import {
  deleteDailyStatus,
  getPerfTestConfig,
  getPhysicalStatusAnalysis,
  listRecentStatus,
  toDateKey,
  type PerfTestConfig,
} from '../src/features/status/repository';
import { StatusCheckInSheet } from '../src/features/status/StatusCheckInSheet';
import { StatusHelpSheet, type StatusHelpTopic } from '../src/features/status/StatusHelpSheet';
import { StatusTuningSheet } from '../src/features/status/StatusTuningSheet';
import { LoadError } from '../src/shared/components/LoadError';
import { AnimatedProgressFill, StaggerReveal } from '../src/shared/components/Motion';
import { Paged } from '../src/shared/components/paging';
import {
  Body,
  Card,
  FooterAction,
  IconButton,
  Label,
  Metric,
  PageHeading,
  Screen,
  SectionTitle,
  SkeletonCard,
  SkeletonList,
  Tag,
  Text,
} from '../src/shared/components/ui';
import { useTheme } from '../src/shared/theme/ThemeProvider';
import { MIN_TOUCH_TARGET, radii, spacing } from '../src/shared/theme/tokens';
import { fonts } from '../src/shared/theme/typography';
import { useScaledStyles } from '../src/shared/theme/useScaledStyles';
import { pressable } from '../src/shared/components/pressable';

function verdictColor(verdict: RecoveryVerdict, palette: ReturnType<typeof useTheme>['palette']): string {
  if (verdict === 'ready') return palette.success;
  if (verdict === 'caution') return palette.record;
  if (verdict === 'fatigued') return palette.warning;
  return palette.textMuted;
}

function impactColor(impact: RecoveryFactor['impact'], palette: ReturnType<typeof useTheme>['palette']): string {
  if (impact === 'positive') return palette.success;
  if (impact === 'warning') return palette.record;
  if (impact === 'negative') return palette.warning;
  return palette.textMuted;
}

function mobilityColor(
  status: MobilityComparison['status'],
  palette: ReturnType<typeof useTheme>['palette'],
): string {
  if (status === 'up') return palette.success;
  if (status === 'steady') return palette.accentStrong;
  if (status === 'down') return palette.record;
  return palette.textMuted;
}

export default function StatusScreen() {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette, largeText } = useTheme();

  const [analysis, setAnalysis] = useState<PhysicalStatusAnalysis | null>(null);
  const [recentEntries, setRecentEntries] = useState<PhysicalStatusEntry[]>([]);
  const [perfConfig, setPerfConfig] = useState<PerfTestConfig>({ name: '', unit: '' });
  const [failed, setFailed] = useState(false);
  const [helpTopic, setHelpTopic] = useState<StatusHelpTopic | null>(null);
  const [tuningState, setTuningState] = useState<{ open: boolean; nonce: number }>({
    open: false,
    nonce: 0,
  });

  const [sheetState, setSheetState] = useState<{
    dateKey: string;
    entry: PhysicalStatusEntry | null;
    nonce: number;
  } | null>(null);

  const loadData = useCallback(async () => {
    setFailed(false);
    try {
      const [nextAnalysis, nextEntries, nextPerf] = await Promise.all([
        getPhysicalStatusAnalysis(),
        listRecentStatus(35),
        getPerfTestConfig(),
      ]);
      setAnalysis(nextAnalysis);
      setRecentEntries(nextEntries);
      setPerfConfig(nextPerf);
    } catch {
      setFailed(true);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadData();
    }, [loadData]),
  );

  const todayKey = toDateKey(new Date());

  const openCheckIn = (dateKey: string, entry: PhysicalStatusEntry | null) => {
    setSheetState((prev) => ({
      dateKey,
      entry,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  };

  const handleDelete = async (dateKey: string) => {
    await deleteDailyStatus(dateKey);
    await loadData();
  };

  const openTuning = () => {
    setTuningState((prev) => ({ open: true, nonce: prev.nonce + 1 }));
  };

  return (
    <Screen
      footer={
        <FooterAction
          label={analysis?.todayEntry ? t('status.editCheckIn') : t('status.checkIn')}
          icon={analysis?.todayEntry ? 'create-outline' : 'pulse-outline'}
          onPress={() => openCheckIn(todayKey, analysis?.todayEntry ?? null)}
        />
      }
    >
      <PageHeading
        title={t('status.title')}
        subtitle={t('status.subtitle')}
        action={
          <View style={styles.sectionActions}>
            <IconButton
              icon="help-circle-outline"
              label={t('status.helpButton')}
              tone="plain"
              onPress={() => setHelpTopic('verdict')}
            />
            <IconButton
              icon="options-outline"
              label={t('status.tuneMechanics')}
              tone="plain"
              onPress={openTuning}
            />
          </View>
        }
      />

      {failed ? (
        <LoadError onRetry={() => void loadData()} />
      ) : !analysis ? (
        <>
          <SkeletonCard lines={3} />
          <SkeletonList rows={3} />
        </>
      ) : (
        <>
          <StaggerReveal delay={0}>
            <Card testID="status-verdict-card">
              <SectionTitle
                title={t('status.verdictHeading')}
                action={
                  <View style={styles.sectionActions}>
                    <Tag color={verdictColor(analysis.verdict, palette)}>
                      {t(`status.verdict_${analysis.verdict}`)}
                    </Tag>
                    <IconButton
                      icon="help-circle-outline"
                      label={t('status.helpVerdictLabel')}
                      tone="plain"
                      onPress={() => setHelpTopic('verdict')}
                    />
                  </View>
                }
              />
              <View style={styles.heroMetrics}>
                <Metric
                  compact
                  label={t('status.scoreLabel')}
                  value={analysis.score ?? '—'}
                />
                {largeText ? null : <View style={[styles.divider, { backgroundColor: palette.border }]} />}
                <Metric
                  compact
                  label={t('status.sinceWorkout')}
                  value={
                    analysis.hoursSinceLastWorkout !== null
                      ? `${Math.round(analysis.hoursSinceLastWorkout)} h`
                      : '—'
                  }
                />
                {largeText ? null : <View style={[styles.divider, { backgroundColor: palette.border }]} />}
                <Metric
                  compact
                  label={t('status.confidenceLabel')}
                  value={t(`status.confidence_${analysis.confidence}`)}
                />
              </View>
            </Card>
          </StaggerReveal>

          <StaggerReveal delay={50}>
            <Card testID="status-breakdown-card">
              <SectionTitle
                title={t('status.breakdownTitle')}
                action={
                  <View style={styles.sectionActions}>
                    <IconButton
                      icon="options-outline"
                      label={t('status.tuneMechanics')}
                      tone="plain"
                      onPress={openTuning}
                    />
                    <IconButton
                      icon="help-circle-outline"
                      label={t('status.helpBreakdownLabel')}
                      tone="plain"
                      onPress={() => setHelpTopic('breakdown')}
                    />
                  </View>
                }
              />

              {analysis.factors.length === 0 ? (
                <Body>{t('status.noFactorsBody')}</Body>
              ) : (
                <View style={styles.factorList}>
                  {analysis.factors.map((factor, index) => {
                    const color = impactColor(factor.impact, palette);
                    return (
                      <View
                        key={factor.id}
                        style={[styles.factorRow, index === 0 && styles.factorRowFirst, { borderTopColor: palette.border }]}
                      >
                        <View style={styles.factorTop}>
                          <Text style={[styles.factorLabel, { color: palette.text }]}>
                            {t(factor.labelKey)}
                          </Text>
                          <View style={styles.factorBadges}>
                            <Text style={[styles.factorValue, { color }]}>
                              {factor.valueText}
                            </Text>
                            {factor.deltaText ? (
                              <Text style={[styles.factorMeta, { color: palette.textMuted }]}>
                                {`(${factor.deltaText})`}
                              </Text>
                            ) : null}
                            <Text style={[styles.factorWeight, { color: palette.textMuted }]}>
                              {`${factor.score} · ${factor.normalizedWeight}%`}
                            </Text>
                            <IconButton
                              icon="help-circle-outline"
                              label={t('status.helpFactorLabel', { metric: t(factor.labelKey) })}
                              tone="plain"
                              size={36}
                              onPress={() => setHelpTopic(`factor:${factor.id}`)}
                            />
                          </View>
                        </View>
                        <Body>{t(factor.reasonKey, factor.reasonParams)}</Body>
                        {factor.baselineText ? (
                          <Label>{`${t('status.baseline')}: ${factor.baselineText}`}</Label>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              )}
            </Card>
          </StaggerReveal>

          <StaggerReveal delay={100}>
            <Card testID="status-groups-card">
              <SectionTitle
                title={t('status.groupsTitle')}
                action={
                  <IconButton
                    icon="help-circle-outline"
                    label={t('status.helpGroupsLabel')}
                    tone="plain"
                    onPress={() => setHelpTopic('groups')}
                  />
                }
              />
              <View style={styles.groupList}>
                {analysis.groupRecovery.map((item) => {
                  const barColor =
                    item.status === 'fatigued'
                      ? palette.warning
                      : item.status === 'recovering'
                        ? palette.record
                        : item.status === 'recovered'
                          ? palette.success
                          : palette.textMuted;
                  return (
                    <View key={item.group} style={styles.groupItem}>
                      <View style={styles.groupHeader}>
                        <Text style={[styles.groupName, { color: palette.text }]}>
                          {t(`status.group_${item.group}`)}
                        </Text>
                        <Text style={[styles.groupStatusText, { color: barColor }]}>
                          {item.status === 'untrained'
                            ? t('status.groupStatus_untrained')
                            : `${item.percent}% · ${t(`status.groupStatus_${item.status}`)}`}
                        </Text>
                      </View>
                      <AnimatedProgressFill
                        progress={item.percent / 100}
                        color={barColor}
                        trackColor={palette.surfaceMuted}
                        height={8}
                      />
                      {item.hoursSinceLast !== null ? (
                        <Label>
                          {t('status.groupDetail', {
                            hours: Math.round(item.hoursSinceLast),
                            sets: item.setsLast72h,
                          })}
                        </Label>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            </Card>
          </StaggerReveal>

          <StaggerReveal delay={150}>
            <Card testID="status-workload-card">
              <SectionTitle
                title={t('status.workloadTitle')}
                action={
                  <View style={styles.sectionActions}>
                    <Tag
                      color={
                        analysis.workload.status === 'overload'
                          ? palette.warning
                          : analysis.workload.status === 'high'
                            ? palette.record
                            : analysis.workload.status === 'optimal'
                              ? palette.success
                              : palette.textMuted
                      }
                    >
                      {t(`status.workloadStatus_${analysis.workload.status}`)}
                    </Tag>
                    <IconButton
                      icon="help-circle-outline"
                      label={t('status.helpWorkloadLabel')}
                      tone="plain"
                      onPress={() => setHelpTopic('workload')}
                    />
                  </View>
                }
              />
              <View style={styles.heroMetrics}>
                <Metric compact label={t('status.acute7d')} value={analysis.workload.acute7d} />
                {largeText ? null : <View style={[styles.divider, { backgroundColor: palette.border }]} />}
                <Metric compact label={t('status.chronic28d')} value={analysis.workload.chronic28dWeeklyAvg} />
                {largeText ? null : <View style={[styles.divider, { backgroundColor: palette.border }]} />}
                <Metric
                  compact
                  label={t('status.acwrLabel')}
                  value={analysis.workload.acwr !== null ? `${analysis.workload.acwr}×` : '—'}
                />
              </View>
              <Body>{t('status.workloadHint')}</Body>
            </Card>
          </StaggerReveal>

          <StaggerReveal delay={175}>
            <Card testID="status-mobility-card">
              <SectionTitle
                title={t('status.mobilityTitle')}
                action={
                  <View style={styles.sectionActions}>
                    <Tag color={mobilityColor(analysis.mobility.status, palette)}>
                      {t(`status.mobilityStatus_${analysis.mobility.status}`)}
                    </Tag>
                    <IconButton
                      icon="help-circle-outline"
                      label={t('status.helpMobilityLabel')}
                      tone="plain"
                      onPress={() => setHelpTopic('mobility')}
                    />
                  </View>
                }
              />
              {analysis.mobility.status === 'none' ? (
                <Body>{t('status.mobilityEmpty')}</Body>
              ) : (
                <>
                  <View style={styles.heroMetrics}>
                    <Metric
                  compact
                      label={t('status.mobility7d')}
                      value={analysis.mobility.sets7d}
                      detail={
                        analysis.mobility.deltaSetsVsPrev7d !== 0
                          ? `${analysis.mobility.deltaSetsVsPrev7d > 0 ? '+' : ''}${analysis.mobility.deltaSetsVsPrev7d} ${t('status.mobilityVsPrev')}`
                          : undefined
                      }
                    />
                    {largeText ? null : <View style={[styles.divider, { backgroundColor: palette.border }]} />}
                    <Metric compact label={t('status.mobilityPrev7d')} value={analysis.mobility.setsPrev7d} />
                    {largeText ? null : <View style={[styles.divider, { backgroundColor: palette.border }]} />}
                    <Metric compact label={t('status.mobility28dAvg')} value={analysis.mobility.weeklyAvg28d} />
                  </View>
                  <Body>
                    {t('status.mobilitySummary', {
                      sessions7d: analysis.mobility.sessions7d,
                      sessionsPrev7d: analysis.mobility.sessionsPrev7d,
                    })}
                  </Body>
                </>
              )}
            </Card>
          </StaggerReveal>

          <StaggerReveal delay={200}>
            <Card testID="status-history-card">
              <SectionTitle title={t('status.historyTitle')} />
              {recentEntries.length === 0 ? (
                <Body>{t('status.historyEmpty')}</Body>
              ) : (
                <Paged items={recentEntries} pageSize={7}>
                  {(visibleEntries) => (
                    <View style={styles.historyList}>
                      {visibleEntries.map((entry) => {
                        const summaryParts: string[] = [];
                        if (entry.sleepHours !== null) summaryParts.push(`${entry.sleepHours}h`);
                        if (entry.energy !== null) summaryParts.push(`${t('status.shortEnergy')} ${entry.energy}/5`);
                        if (entry.hrvMs !== null) summaryParts.push(`HRV ${Math.round(entry.hrvMs)}`);
                        if (entry.restingHr !== null) summaryParts.push(`RHR ${Math.round(entry.restingHr)}`);

                        return (
                          <View
                            key={entry.id}
                            style={[styles.historyRow, { borderTopColor: palette.border }]}
                          >
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => openCheckIn(entry.dateKey, entry)}
                              style={pressable(styles.historyMain)}
                            >
                              <Text style={[styles.historyDate, { color: palette.text }]}>
                                {entry.dateKey}
                              </Text>
                              <Body>
                                {summaryParts.length > 0 ? summaryParts.join(' · ') : t('status.partialEntry')}
                              </Body>
                            </Pressable>
                            <IconButton
                              icon="trash-outline"
                              label={t('status.deleteCheckIn')}
                              onPress={() => void handleDelete(entry.dateKey)}
                            />
                          </View>
                        );
                      })}
                    </View>
                  )}
                </Paged>
              )}
            </Card>
          </StaggerReveal>
        </>
      )}

      {sheetState ? (
        <StatusCheckInSheet
          key={`${sheetState.dateKey}-${sheetState.nonce}`}
          visible
          dateKey={sheetState.dateKey}
          initialEntry={sheetState.entry}
          perfConfig={perfConfig}
          onSaved={loadData}
          onClose={() => setSheetState(null)}
        />
      ) : null}

      <StatusHelpSheet
        topic={helpTopic}
        config={analysis?.config ?? DEFAULT_PHYSICAL_STATUS_CONFIG}
        onClose={() => setHelpTopic(null)}
        onOpenTuning={openTuning}
      />

      {tuningState.open ? (
        <StatusTuningSheet
          key={`tuning-${tuningState.nonce}`}
          visible
          initialConfig={analysis?.config ?? DEFAULT_PHYSICAL_STATUS_CONFIG}
          onSaved={loadData}
          onClose={() => setTuningState((prev) => ({ ...prev, open: false }))}
        />
      ) : null}
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  heroMetrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    alignItems: 'flex-start',
  },
  divider: {
    width: 1,
    alignSelf: 'stretch',
  },
  sectionActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
  },
  factorList: {
    gap: spacing.sm,
  },
  factorRow: {
    borderTopWidth: 1,
    paddingTop: spacing.sm,
    gap: spacing.xs,
  },
  factorRowFirst: { borderTopWidth: 0, paddingTop: 0 },
  factorTop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.xs,
  },
  factorLabel: {
    fontFamily: fonts.body,
    fontSize: 15,
    fontWeight: '700',
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 140,
  },
  factorBadges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.xs,
  },
  factorValue: {
    fontFamily: fonts.mono,
    fontSize: 14,
    fontWeight: '700',
  },
  factorMeta: {
    fontFamily: fonts.mono,
    fontSize: 12,
  },
  factorWeight: {
    fontFamily: fonts.mono,
    fontSize: 12,
  },
  groupList: {
    gap: spacing.md,
  },
  groupItem: {
    gap: spacing.xs,
  },
  groupHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.xs,
  },
  groupName: {
    fontFamily: fonts.body,
    fontSize: 14,
    fontWeight: '700',
  },
  groupStatusText: {
    fontFamily: fonts.mono,
    fontSize: 12,
    fontWeight: '700',
  },
  progressTrack: {
    height: 8,
    borderRadius: radii.pill,
    overflow: 'hidden',
  },
  progressFill: {
    height: 8,
    borderRadius: radii.pill,
  },
  historyList: {
    gap: spacing.xs,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    paddingTop: spacing.xs,
    minHeight: MIN_TOUCH_TARGET,
    gap: spacing.sm,
  },
  historyMain: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    gap: 2,
  },
  historyDate: {
    fontFamily: fonts.mono,
    fontSize: 14,
    fontWeight: '700',
  },
});
