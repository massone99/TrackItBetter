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
  ActionButton,
  Body,
  Card,
  Chip,
  EmptyState,
  IconButton,
  Label,
  ListGroup,
  ListRow,
  Metric,
  PageHeading,
  Screen,
  SectionTitle,
  SegmentedControl,
  Sheet,
} from '../src/shared/components/ui';
import { LIST_COMPRESSED_KEY } from '../src/shared/settings/preferences';
import { useBooleanPreference } from '../src/shared/settings/useBooleanPreference';
import { useTheme } from '../src/shared/theme/ThemeProvider';
import { radii, spacing } from '../src/shared/theme/tokens';
import { useScaledStyles } from '../src/shared/theme/useScaledStyles';

type LabTab = 'og2' | 'volume' | 'diagnostics';
type PerfLabHelpTopic =
  | 'tendon'
  | 'balance'
  | 'prilepin'
  | 'coach'
  | 'effective'
  | 'acwr'
  | 'rpeIndex'
  | 'relStrength'
  | 'readiness'
  | 'plateaus'
  | 'skill'
  | 'asym';

const groupLabel = new Map<string, string>(MOVEMENT_GROUPS.map((g) => [g.id, g.label]));

export default function PerformanceLabScreen() {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette, largeText } = useTheme();
  const [tab, setTab] = useState<LabTab>('og2');
  const [snapshot, setSnapshot] = useState<PerformanceLabSnapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [barebone, toggleBarebone] = useBooleanPreference(LIST_COMPRESSED_KEY, true);
  const [helpTopic, setHelpTopic] = useState<PerfLabHelpTopic | null>(null);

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
  const helpButton = (topic: PerfLabHelpTopic, sectionTitle: string) => (
    <IconButton
      icon="help-circle-outline"
      label={t('perfLab.helpTopicLabel', { section: sectionTitle })}
      tone="plain"
      onPress={() => setHelpTopic(topic)}
    />
  );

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

          <View style={styles.chips}>
            <Chip
              icon="list-outline"
              label={t('programsList.barebone')}
              selected={barebone}
              onPress={() => toggleBarebone()}
            />
          </View>

          {tab === 'og2' ? (
            <>
              <StaggerReveal delay={0}>
                <Card>
                  <SectionTitle
                    title={t('perfLab.tendonTitle')}
                    action={helpButton('tendon', t('perfLab.tendonTitle'))}
                  />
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
                  <SectionTitle
                    title={t('perfLab.balanceTitle')}
                    action={helpButton('balance', t('perfLab.balanceTitle'))}
                  />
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
                  <SectionTitle
                    title={t('perfLab.prilepinTitle')}
                    action={helpButton('prilepin', t('perfLab.prilepinTitle'))}
                  />
                  <ListGroup>
                    {snapshot.prilepinTargets.map((item) => (
                      <ListRow
                        key={item.exerciseId}
                        icon={barebone ? undefined : 'timer-outline'}
                        title={item.exerciseName}
                        subtitle={barebone ? undefined : t('perfLab.prilepinSub', {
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
                  <SectionTitle
                    title={t('perfLab.coachTitle')}
                    action={helpButton('coach', t('perfLab.coachTitle'))}
                  />
                  <ListGroup>
                    {snapshot.progressionCoach.map((hint) => (
                      <ListRow
                        key={hint.exerciseId}
                        icon={barebone ? undefined : (hint.confidence === 'ready' ? 'trending-up' : 'refresh-outline')}
                        tint={barebone ? undefined : (hint.confidence === 'ready' ? palette.success : palette.record)}
                        title={hint.exerciseName}
                        subtitle={barebone ? undefined : t('perfLab.coachSub', {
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
                <SectionTitle
                  title={t('perfLab.effectiveTitle')}
                  action={helpButton('effective', t('perfLab.effectiveTitle'))}
                />
                <ListGroup>
                  {snapshot.effectiveSets.map((row) => (
                    <ListRow
                      key={row.group}
                      icon={barebone ? undefined : 'layers-outline'}
                      tint={barebone ? undefined : (row.zone === 'optimal' ? palette.success : row.zone === 'high' ? palette.warning : palette.accent)}
                      title={renderGroupName(row.group)}
                      subtitle={barebone ? undefined : t('perfLab.effectiveSub', {
                        hard: row.hardSets7d,
                        total: row.totalSets7d,
                        zone: t(`perfLab.zones.${row.zone}`),
                      })}
                      value={barebone ? undefined : (row.avgRpe !== null ? `RPE ${row.avgRpe}` : undefined)}
                    />
                  ))}
                </ListGroup>
              </StaggerReveal>

              <StaggerReveal delay={50}>
                <SectionTitle
                  title={t('perfLab.acwrTitle')}
                  action={helpButton('acwr', t('perfLab.acwrTitle'))}
                />
                <ListGroup>
                  {snapshot.acwr.map((row) => (
                    <ListRow
                      key={row.group}
                      icon={barebone ? undefined : 'speedometer-outline'}
                      tint={barebone ? undefined : (row.zone === 'sweet_spot' ? palette.success : row.zone === 'spike' ? palette.warning : palette.record)}
                      title={renderGroupName(row.group)}
                      subtitle={barebone ? undefined : t('perfLab.acwrSub', {
                        acute: row.acute7d,
                        chronic: row.chronicWeekly28d,
                        zone: t(`perfLab.zones.${row.zone}`),
                      })}
                      value={barebone ? undefined : (row.ratio !== null ? `${row.ratio}×` : undefined)}
                    />
                  ))}
                </ListGroup>
              </StaggerReveal>

              {snapshot.rpeNormalized.length > 0 ? (
                <StaggerReveal delay={100}>
                  <SectionTitle
                    title={t('perfLab.rpeIndexTitle')}
                    action={helpButton('rpeIndex', t('perfLab.rpeIndexTitle'))}
                  />
                  <ListGroup>
                    {snapshot.rpeNormalized.map((item) => (
                      <ListRow
                        key={item.exerciseId}
                        icon={barebone ? undefined : 'trophy-outline'}
                        title={item.exerciseName}
                        subtitle={barebone ? undefined : t('perfLab.rpeIndexSub', {
                          ratio: item.latestOutputPerRpe ?? '—',
                          gated: item.formGatedBest ?? '—',
                          raw: item.unfilteredBest ?? '—',
                        })}
                        value={barebone ? undefined : (item.deltaPct !== null ? `${item.deltaPct > 0 ? '+' : ''}${item.deltaPct}%` : undefined)}
                        onPress={() => openExercisePage(item.exerciseId)}
                      />
                    ))}
                  </ListGroup>
                </StaggerReveal>
              ) : null}

              {snapshot.relativeStrength.length > 0 && snapshot.bodyweightKg ? (
                <StaggerReveal delay={140}>
                  <SectionTitle
                    title={t('perfLab.relStrengthTitle', { bw: snapshot.bodyweightKg })}
                    action={helpButton('relStrength', t('perfLab.relStrengthTitle', { bw: snapshot.bodyweightKg }))}
                  />
                  <ListGroup>
                    {snapshot.relativeStrength.map((item) => (
                      <ListRow
                        key={item.exerciseId}
                        icon={barebone ? undefined : 'barbell-outline'}
                        title={item.exerciseName}
                        subtitle={barebone ? undefined : t('perfLab.relStrengthSub', { net: item.bestNetLoadKg, e1rm: item.bestE1rmKg })}
                        value={barebone ? undefined : `${item.ratioToBw}× BW`}
                        onPress={() => openExercisePage(item.exerciseId)}
                      />
                    ))}
                  </ListGroup>
                </StaggerReveal>
              ) : null}

              <StaggerReveal delay={180}>
                <SectionTitle
                  title={t('perfLab.readinessTitle')}
                  action={helpButton('readiness', t('perfLab.readinessTitle'))}
                />
                {snapshot.readinessCorrelations.every((c) => c.strength === 'insufficient') ? (
                  <Card><Label style={{ color: palette.textMuted }}>{t('perfLab.readinessEmpty')}</Label></Card>
                ) : (
                  <ListGroup>
                    {snapshot.readinessCorrelations.map((item) => (
                      <ListRow
                        key={item.metric}
                        icon={barebone ? undefined : (item.metric === 'sleep' ? 'moon-outline' : item.metric === 'energy' ? 'flash-outline' : 'body-outline')}
                        tint={
                          barebone ? undefined : (
                            item.strength === 'strong_positive' || item.strength === 'moderate_positive'
                              ? palette.success
                              : item.strength === 'strong_negative' || item.strength === 'moderate_negative'
                                ? palette.warning
                                : palette.accent
                          )
                        }
                        title={t(`perfLab.readinessMetrics.${item.metric}`)}
                        subtitle={barebone ? undefined : t('perfLab.readinessSub', {
                          samples: item.sampleCount,
                          r: item.outputR ?? '—',
                          delta: item.highOutputDeltaPct !== null ? `${item.highOutputDeltaPct > 0 ? '+' : ''}${item.highOutputDeltaPct}%` : '—',
                        })}
                        value={barebone ? undefined : t(`perfLab.readinessStrength.${item.strength}`)}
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
                <SectionTitle
                  title={t('perfLab.plateausTitle')}
                  action={helpButton('plateaus', t('perfLab.plateausTitle'))}
                />
                {snapshot.plateaus.length === 0 ? (
                  <Card><Label style={{ color: palette.success }}>{t('perfLab.plateausNone')}</Label></Card>
                ) : (
                  <ListGroup>
                    {snapshot.plateaus.map((item) => (
                      <ListRow
                        key={item.exerciseId}
                        icon={barebone ? undefined : 'alert-circle-outline'}
                        tint={barebone ? undefined : palette.warning}
                        title={item.exerciseName}
                        subtitle={barebone ? undefined : t('perfLab.plateauSub', {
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
                  <SectionTitle
                    title={t('perfLab.skillTitle')}
                    action={helpButton('skill', t('perfLab.skillTitle'))}
                  />
                  <ListGroup>
                    {snapshot.skillDropoff.map((item) => (
                      <ListRow
                        key={item.exerciseId}
                        icon={barebone ? undefined : 'fitness-outline'}
                        tint={barebone ? undefined : (item.dropoffSetIndex ? palette.record : palette.success)}
                        title={item.exerciseName}
                        subtitle={barebone ? undefined : item.sets.map((s) => `S${s.setIndex}: ${s.avgHoldSec}s`).join(' · ')}
                        value={barebone ? undefined : (item.dropoffSetIndex ? t('perfLab.skillDrop', { set: item.dropoffSetIndex }) : t('perfLab.skillClean'))}
                        onPress={() => openExercisePage(item.exerciseId)}
                      />
                    ))}
                  </ListGroup>
                </StaggerReveal>
              ) : null}

              {snapshot.unilateralAsymmetry.length > 0 ? (
                <StaggerReveal delay={110}>
                  <SectionTitle
                    title={t('perfLab.asymTitle')}
                    action={helpButton('asym', t('perfLab.asymTitle'))}
                  />
                  <ListGroup>
                    {snapshot.unilateralAsymmetry.map((item) => (
                      <ListRow
                        key={item.exerciseId}
                        icon={barebone ? undefined : 'swap-horizontal-outline'}
                        tint={barebone ? undefined : (item.flagged ? palette.warning : palette.success)}
                        title={item.exerciseName}
                        subtitle={barebone ? undefined : t('perfLab.asymSub', {
                          left: item.leftAvg,
                          right: item.rightAvg,
                          gap: item.gapPct,
                          pairs: item.pairsCount,
                        })}
                        value={barebone ? undefined : (item.strongerSide === 'even' ? 'Even' : `${item.strongerSide}+`)}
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

      {helpTopic ? (
        <Sheet
          visible
          onClose={() => setHelpTopic(null)}
          title={t(`perfLab.help_${helpTopic}_title`)}
          subtitle={t('perfLab.helpSheetSubtitle')}
        >
          <View style={styles.helpSection}>
            <Label>{t('perfLab.helpWhatItMeasures')}</Label>
            <Body>{t(`perfLab.help_${helpTopic}_measures`)}</Body>
          </View>
          <View
            style={[
              styles.formulaBox,
              { backgroundColor: palette.surfaceMuted, borderColor: palette.border },
            ]}
          >
            <Label>{t('perfLab.helpHowCalculated')}</Label>
            <Body>{t(`perfLab.help_${helpTopic}_formula`)}</Body>
          </View>
          <View style={styles.helpSection}>
            <Label>{t('perfLab.helpHowToUse')}</Label>
            <Body>{t(`perfLab.help_${helpTopic}_takeaway`)}</Body>
          </View>
          <ActionButton label={t('common.close')} onPress={() => setHelpTopic(null)} />
        </Sheet>
      ) : null}
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  metricsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  metricsStack: { flexDirection: 'column' },
  helpSection: { gap: spacing.xs },
  formulaBox: {
    padding: spacing.sm,
    borderRadius: radii.control,
    borderWidth: 1,
    gap: spacing.xs,
  },
});
