import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { getPerformanceLabSnapshot, type PerformanceLabSnapshot } from '../src/features/analytics/performanceLab';
import { openExercisePage } from '../src/features/exercises/openExercise';
import { MOVEMENT_GROUPS } from '../src/features/exercises/movementCatalog';
import { LoadError } from '../src/shared/components/LoadError';
import { StaggerReveal } from '../src/shared/components/Motion';
import {
  Body,
  Card,
  EmptyState,
  Label,
  ListGroup,
  ListRow,
  Metric,
  PageHeading,
  Screen,
  SectionTitle,
  SegmentedControl,
} from '../src/shared/components/ui';
import { useTheme } from '../src/shared/theme/ThemeProvider';
import { useScaledStyles } from '../src/shared/theme/useScaledStyles';

type LabTab = 'og2' | 'volume' | 'diagnostics';

const groupLabel = new Map<string, string>(MOVEMENT_GROUPS.map((g) => [g.id, g.label]));

export default function PerformanceLabScreen() {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette, largeText } = useTheme();
  const [tab, setTab] = useState<LabTab>('og2');
  const [snapshot, setSnapshot] = useState<PerformanceLabSnapshot | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    let active = true;
    setFailed(false);
    getPerformanceLabSnapshot()
      .then((res) => { if (active) setSnapshot(res); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);

  useFocusEffect(load);

  const renderGroupName = (group: string) => groupLabel.get(group) ?? group;

  return (
    <Screen>
      <PageHeading title={t('perfLab.title')} subtitle={t('perfLab.subtitle')} />

      {failed ? (
        <LoadError onRetry={load} />
      ) : !snapshot ? (
        <ActivityIndicator color={palette.accent} />
      ) : snapshot.totalCompletedSets === 0 ? (
        <EmptyState icon="pulse-outline" title={t('perfLab.emptyTitle')} body={t('perfLab.emptyBody')} />
      ) : (
        <>
          <SegmentedControl
            value={tab}
            onChange={setTab}
            options={[
              { value: 'og2', label: t('perfLab.tabs.og2') },
              { value: 'volume', label: t('perfLab.tabs.volume') },
              { value: 'diagnostics', label: t('perfLab.tabs.diagnostics') },
            ]}
          />

          {tab === 'og2' ? (
            <>
              <StaggerReveal delay={0}>
                <Card>
                  <SectionTitle title={t('perfLab.tendonTitle')} />
                  <View style={[styles.metricsRow, largeText && styles.metricsStack]}>
                    <Metric label={t('perfLab.straightArmSets')} value={snapshot.tendonGuardrails.straightArmSets7d} />
                    <Metric label={t('perfLab.bentArmSets')} value={snapshot.tendonGuardrails.bentArmSets7d} />
                    <Metric label={t('perfLab.straightArmSessions')} value={snapshot.tendonGuardrails.straightArmSessions7d} />
                  </View>
                  <Body style={{
                    color: snapshot.tendonGuardrails.status === 'spike'
                      ? palette.warning
                      : snapshot.tendonGuardrails.status === 'caution'
                        ? palette.record
                        : palette.success,
                  }}>
                    {snapshot.tendonGuardrails.status === 'spike'
                      ? t('perfLab.tendonSpike')
                      : snapshot.tendonGuardrails.status === 'caution'
                        ? t('perfLab.tendonCaution')
                        : t('perfLab.tendonSafe')}
                  </Body>
                </Card>
              </StaggerReveal>

              <StaggerReveal delay={50}>
                <Card>
                  <SectionTitle title={t('perfLab.balanceTitle')} />
                  <View style={[styles.metricsRow, largeText && styles.metricsStack]}>
                    <Metric
                      label={t('perfLab.horizontalPair')}
                      value={`${snapshot.structuralBalance.horizontalPush} / ${snapshot.structuralBalance.horizontalPull}`}
                      detail={snapshot.structuralBalance.horizontalRatio !== null ? `${snapshot.structuralBalance.horizontalRatio}:1` : undefined}
                    />
                    <Metric
                      label={t('perfLab.verticalPair')}
                      value={`${snapshot.structuralBalance.verticalPush} / ${snapshot.structuralBalance.verticalPull}`}
                      detail={snapshot.structuralBalance.verticalRatio !== null ? `${snapshot.structuralBalance.verticalRatio}:1` : undefined}
                    />
                  </View>
                  <Body style={{ color: snapshot.structuralBalance.imbalances.length > 0 ? palette.warning : palette.success }}>
                    {snapshot.structuralBalance.imbalances.length > 0
                      ? t('perfLab.balanceWarn', { items: snapshot.structuralBalance.imbalances.join(', ') })
                      : t('perfLab.balanceOk')}
                  </Body>
                </Card>
              </StaggerReveal>

              {snapshot.prilepinTargets.length > 0 ? (
                <StaggerReveal delay={100}>
                  <SectionTitle title={t('perfLab.prilepinTitle')} />
                  <ListGroup>
                    {snapshot.prilepinTargets.map((item) => (
                      <ListRow
                        key={item.exerciseId}
                        icon="timer-outline"
                        title={item.exerciseName}
                        subtitle={t('perfLab.prilepinSub', {
                          max: item.prescription.maxHoldSec,
                          hold: item.prescription.prilepin.holdSec,
                          sets: item.prescription.prilepin.sweetSpotSets,
                          total: item.prescription.prilepin.totalSec,
                          sixty: item.prescription.sixtySecond.holdSec,
                          sixtySets: item.prescription.sixtySecond.sets,
                        })}
                        onPress={() => openExercisePage(item.exerciseId)}
                      />
                    ))}
                  </ListGroup>
                </StaggerReveal>
              ) : null}

              {snapshot.progressionCoach.length > 0 ? (
                <StaggerReveal delay={140}>
                  <SectionTitle title={t('perfLab.coachTitle')} />
                  <ListGroup>
                    {snapshot.progressionCoach.map((hint) => (
                      <ListRow
                        key={hint.exerciseId}
                        icon={hint.confidence === 'ready' ? 'trending-up' : 'refresh-outline'}
                        tint={hint.confidence === 'ready' ? palette.success : palette.record}
                        title={hint.exerciseName}
                        subtitle={t('perfLab.coachSub', {
                          last: hint.lastSummary,
                          next: hint.nextTarget,
                          method: t(`perfLab.methods.${hint.method}`),
                        })}
                        onPress={() => openExercisePage(hint.exerciseId)}
                      />
                    ))}
                  </ListGroup>
                </StaggerReveal>
              ) : null}
            </>
          ) : null}

          {tab === 'volume' ? (
            <>
              <StaggerReveal delay={0}>
                <SectionTitle title={t('perfLab.effectiveTitle')} />
                <ListGroup>
                  {snapshot.effectiveSets.map((row) => (
                    <ListRow
                      key={row.group}
                      icon="layers-outline"
                      tint={row.zone === 'optimal' ? palette.success : row.zone === 'high' ? palette.warning : palette.accent}
                      title={renderGroupName(row.group)}
                      subtitle={t('perfLab.effectiveSub', {
                        hard: row.hardSets7d,
                        total: row.totalSets7d,
                        zone: t(`perfLab.zones.${row.zone}`),
                      })}
                      value={row.avgRpe !== null ? `RPE ${row.avgRpe}` : undefined}
                    />
                  ))}
                </ListGroup>
              </StaggerReveal>

              <StaggerReveal delay={50}>
                <SectionTitle title={t('perfLab.acwrTitle')} />
                <ListGroup>
                  {snapshot.acwr.map((row) => (
                    <ListRow
                      key={row.group}
                      icon="speedometer-outline"
                      tint={row.zone === 'sweet_spot' ? palette.success : row.zone === 'spike' ? palette.warning : palette.record}
                      title={renderGroupName(row.group)}
                      subtitle={t('perfLab.acwrSub', {
                        acute: row.acute7d,
                        chronic: row.chronicWeekly28d,
                        zone: t(`perfLab.zones.${row.zone}`),
                      })}
                      value={row.ratio !== null ? `${row.ratio}×` : undefined}
                    />
                  ))}
                </ListGroup>
              </StaggerReveal>

              {snapshot.rpeNormalized.length > 0 ? (
                <StaggerReveal delay={100}>
                  <SectionTitle title={t('perfLab.rpeIndexTitle')} />
                  <ListGroup>
                    {snapshot.rpeNormalized.map((item) => (
                      <ListRow
                        key={item.exerciseId}
                        icon="trophy-outline"
                        title={item.exerciseName}
                        subtitle={t('perfLab.rpeIndexSub', {
                          ratio: item.latestOutputPerRpe ?? '—',
                          gated: item.formGatedBest ?? '—',
                          raw: item.unfilteredBest ?? '—',
                        })}
                        value={item.deltaPct !== null ? `${item.deltaPct > 0 ? '+' : ''}${item.deltaPct}%` : undefined}
                        onPress={() => openExercisePage(item.exerciseId)}
                      />
                    ))}
                  </ListGroup>
                </StaggerReveal>
              ) : null}

              {snapshot.relativeStrength.length > 0 && snapshot.bodyweightKg ? (
                <StaggerReveal delay={140}>
                  <SectionTitle title={t('perfLab.relStrengthTitle', { bw: snapshot.bodyweightKg })} />
                  <ListGroup>
                    {snapshot.relativeStrength.map((item) => (
                      <ListRow
                        key={item.exerciseId}
                        icon="barbell-outline"
                        title={item.exerciseName}
                        subtitle={t('perfLab.relStrengthSub', { net: item.bestNetLoadKg, e1rm: item.bestE1rmKg })}
                        value={`${item.ratioToBw}× BW`}
                        onPress={() => openExercisePage(item.exerciseId)}
                      />
                    ))}
                  </ListGroup>
                </StaggerReveal>
              ) : null}

              <StaggerReveal delay={180}>
                <SectionTitle title={t('perfLab.readinessTitle')} />
                {snapshot.readinessCorrelations.every((c) => c.strength === 'insufficient') ? (
                  <Card><Label style={{ color: palette.textMuted }}>{t('perfLab.readinessEmpty')}</Label></Card>
                ) : (
                  <ListGroup>
                    {snapshot.readinessCorrelations.map((item) => (
                      <ListRow
                        key={item.metric}
                        icon={item.metric === 'sleep' ? 'moon-outline' : item.metric === 'energy' ? 'flash-outline' : 'body-outline'}
                        tint={
                          item.strength === 'strong_positive' || item.strength === 'moderate_positive'
                            ? palette.success
                            : item.strength === 'strong_negative' || item.strength === 'moderate_negative'
                              ? palette.warning
                              : palette.accent
                        }
                        title={t(`perfLab.readinessMetrics.${item.metric}`)}
                        subtitle={t('perfLab.readinessSub', {
                          samples: item.sampleCount,
                          r: item.outputR ?? '—',
                          delta: item.highOutputDeltaPct !== null ? `${item.highOutputDeltaPct > 0 ? '+' : ''}${item.highOutputDeltaPct}%` : '—',
                        })}
                        value={t(`perfLab.readinessStrength.${item.strength}`)}
                      />
                    ))}
                  </ListGroup>
                )}
              </StaggerReveal>
            </>
          ) : null}

          {tab === 'diagnostics' ? (
            <>
              <StaggerReveal delay={0}>
                <SectionTitle title={t('perfLab.plateausTitle')} />
                {snapshot.plateaus.length === 0 ? (
                  <Card><Label style={{ color: palette.success }}>{t('perfLab.plateausNone')}</Label></Card>
                ) : (
                  <ListGroup>
                    {snapshot.plateaus.map((item) => (
                      <ListRow
                        key={item.exerciseId}
                        icon="alert-circle-outline"
                        tint={palette.warning}
                        title={item.exerciseName}
                        subtitle={t('perfLab.plateauSub', {
                          sessions: item.stalledSessions,
                          limiter: t(`perfLab.limiters.${item.limiter}`),
                        })}
                        onPress={() => openExercisePage(item.exerciseId)}
                      />
                    ))}
                  </ListGroup>
                )}
              </StaggerReveal>

              {snapshot.skillDropoff.length > 0 ? (
                <StaggerReveal delay={60}>
                  <SectionTitle title={t('perfLab.skillTitle')} />
                  <ListGroup>
                    {snapshot.skillDropoff.map((item) => (
                      <ListRow
                        key={item.exerciseId}
                        icon="fitness-outline"
                        tint={item.dropoffSetIndex ? palette.record : palette.success}
                        title={item.exerciseName}
                        subtitle={item.sets.map((s) => `S${s.setIndex}: ${s.avgHoldSec}s`).join(' · ')}
                        value={item.dropoffSetIndex ? t('perfLab.skillDrop', { set: item.dropoffSetIndex }) : t('perfLab.skillClean')}
                        onPress={() => openExercisePage(item.exerciseId)}
                      />
                    ))}
                  </ListGroup>
                </StaggerReveal>
              ) : null}

              {snapshot.unilateralAsymmetry.length > 0 ? (
                <StaggerReveal delay={110}>
                  <SectionTitle title={t('perfLab.asymTitle')} />
                  <ListGroup>
                    {snapshot.unilateralAsymmetry.map((item) => (
                      <ListRow
                        key={item.exerciseId}
                        icon="swap-horizontal-outline"
                        tint={item.flagged ? palette.warning : palette.success}
                        title={item.exerciseName}
                        subtitle={t('perfLab.asymSub', {
                          left: item.leftAvg,
                          right: item.rightAvg,
                          gap: item.gapPct,
                          pairs: item.pairsCount,
                        })}
                        value={item.strongerSide === 'even' ? 'Even' : `${item.strongerSide}+`}
                        onPress={() => openExercisePage(item.exerciseId)}
                      />
                    ))}
                  </ListGroup>
                </StaggerReveal>
              ) : null}
            </>
          ) : null}
        </>
      )}
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  metricsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  metricsStack: { flexDirection: 'column' },
});
