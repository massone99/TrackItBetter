import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import type { PhysicalStatusAnalysis, PhysicalStatusEntry, RecoveryFactor, RecoveryVerdict } from '../src/domain/physicalStatus';
import {
  deleteDailyStatus,
  getPerfTestConfig,
  getPhysicalStatusAnalysis,
  listRecentStatus,
  toDateKey,
  type PerfTestConfig,
} from '../src/features/status/repository';
import { StatusCheckInSheet } from '../src/features/status/StatusCheckInSheet';
import { LoadError } from '../src/shared/components/LoadError';
import { AnimatedProgressFill, StaggerReveal } from '../src/shared/components/Motion';
import { Paged } from '../src/shared/components/paging';
import {
  Body,
  Card,
  FooterAction,
  Icon,
  IconButton,
  Label,
  Metric,
  PageHeading,
  Screen,
  SectionTitle,
  Tag,
  Text,
} from '../src/shared/components/ui';
import { useTheme } from '../src/shared/theme/ThemeProvider';
import { MIN_TOUCH_TARGET, radii, spacing } from '../src/shared/theme/tokens';
import { fonts } from '../src/shared/theme/typography';
import { useScaledStyles } from '../src/shared/theme/useScaledStyles';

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

export default function StatusScreen() {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette, largeText } = useTheme();

  const [analysis, setAnalysis] = useState<PhysicalStatusAnalysis | null>(null);
  const [recentEntries, setRecentEntries] = useState<PhysicalStatusEntry[]>([]);
  const [perfConfig, setPerfConfig] = useState<PerfTestConfig>({ name: '', unit: '' });
  const [failed, setFailed] = useState(false);
  const [showFormula, setShowFormula] = useState(false);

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
      <PageHeading title={t('status.title')} subtitle={t('status.subtitle')} />

      {failed ? (
        <LoadError onRetry={() => void loadData()} />
      ) : !analysis ? (
        <ActivityIndicator color={palette.accent} />
      ) : (
        <>
          <StaggerReveal delay={0}>
            <Card testID="status-verdict-card">
              <SectionTitle
                title={t('status.verdictHeading')}
                action={
                  <Tag color={verdictColor(analysis.verdict, palette)}>
                    {t(`status.verdict_${analysis.verdict}`)}
                  </Tag>
                }
              />
              <View style={styles.heroMetrics}>
                <Metric
                  label={t('status.scoreLabel')}
                  value={analysis.score !== null ? `${analysis.score}/100` : '—'}
                />
                {largeText ? null : <View style={[styles.divider, { backgroundColor: palette.border }]} />}
                <Metric
                  label={t('status.sinceWorkout')}
                  value={
                    analysis.hoursSinceLastWorkout !== null
                      ? `${analysis.hoursSinceLastWorkout} h`
                      : '—'
                  }
                />
                {largeText ? null : <View style={[styles.divider, { backgroundColor: palette.border }]} />}
                <Metric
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
                  <Pressable
                    accessibilityRole="button"
                    hitSlop={10}
                    onPress={() => setShowFormula((prev) => !prev)}
                    style={styles.formulaToggle}
                  >
                    <Icon name="book-outline" size={16} color={palette.accentStrong} />
                    <Text style={[styles.formulaToggleText, { color: palette.accentStrong }]}>
                      {t('status.howCalculated')}
                    </Text>
                  </Pressable>
                }
              />

              {showFormula ? (
                <View style={[styles.formulaBox, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}>
                  <Body>{t('status.formulaDescription')}</Body>
                </View>
              ) : null}

              {analysis.factors.length === 0 ? (
                <Body>{t('status.noFactorsBody')}</Body>
              ) : (
                <View style={styles.factorList}>
                  {analysis.factors.map((factor) => {
                    const color = impactColor(factor.impact, palette);
                    return (
                      <View
                        key={factor.id}
                        style={[styles.factorRow, { borderTopColor: palette.border }]}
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
              <SectionTitle title={t('status.groupsTitle')} />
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
                            hours: item.hoursSinceLast,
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
                }
              />
              <View style={styles.heroMetrics}>
                <Metric label={t('status.acute7d')} value={analysis.workload.acute7d} />
                {largeText ? null : <View style={[styles.divider, { backgroundColor: palette.border }]} />}
                <Metric label={t('status.chronic28d')} value={analysis.workload.chronic28dWeeklyAvg} />
                {largeText ? null : <View style={[styles.divider, { backgroundColor: palette.border }]} />}
                <Metric
                  label={t('status.acwrLabel')}
                  value={analysis.workload.acwr !== null ? `${analysis.workload.acwr}×` : '—'}
                />
              </View>
              <Body>{t('status.workloadHint')}</Body>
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
                              style={styles.historyMain}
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
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  heroMetrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    alignItems: 'center',
  },
  divider: {
    width: 1,
    alignSelf: 'stretch',
  },
  formulaToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: spacing.xs,
    flexShrink: 1,
    maxWidth: '100%',
  },
  formulaToggleText: {
    fontFamily: fonts.body,
    fontSize: 13,
    fontWeight: '600',
    flexShrink: 1,
  },
  formulaBox: {
    padding: spacing.sm,
    borderRadius: radii.control,
    borderWidth: 1,
  },
  factorList: {
    gap: spacing.sm,
  },
  factorRow: {
    borderTopWidth: 1,
    paddingTop: spacing.sm,
    gap: spacing.xs,
  },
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
