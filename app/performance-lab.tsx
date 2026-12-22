import { useFocusEffect } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { getPerformanceLabSnapshot, type PerformanceLabSnapshot } from '../src/features/analytics/performanceLab';
import { openExercisePage } from '../src/features/exercises/openExercise';
import { MOVEMENT_GROUPS } from '../src/features/exercises/movementCatalog';
import { LoadError } from '../src/shared/components/LoadError';
import { StaggerReveal } from '../src/shared/components/Motion';
import { Paged } from '../src/shared/components/paging';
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
  SkeletonCard,
  SkeletonList,
  Text,
} from '../src/shared/components/ui';
import { LIST_COMPRESSED_KEY } from '../src/shared/settings/preferences';
import { useBooleanPreference } from '../src/shared/settings/useBooleanPreference';
import { useInk } from '../src/shared/theme/ink';
import { useTheme } from '../src/shared/theme/ThemeProvider';
import { MIN_TOUCH_TARGET, radii, spacing } from '../src/shared/theme/tokens';
import { fonts } from '../src/shared/theme/typography';
import { useScaledStyles } from '../src/shared/theme/useScaledStyles';
import { pressable } from '../src/shared/components/pressable';
import { Chevron, Unfold } from '../src/shared/components/Unfold';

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

function CollapsibleLabSection({
  title,
  count,
  expanded,
  onToggle,
  helpAction,
  children,
}: {
  title: string;
  count: number;
  expanded: boolean;
  onToggle: () => void;
  helpAction: ReactNode;
  children: ReactNode;
}) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const ink = useInk();
  return (
    <View style={styles.collapsibleSection}>
      <View style={[styles.collapsibleHeader, { borderBottomColor: ink }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          accessibilityLabel={`${title} (${count})`}
          onPress={onToggle}
          style={pressable(styles.collapsibleTap)}
        >
          <Chevron
            open={expanded} from="forward"
            size={18}
            color={palette.textMuted}
          />
          <Text style={[styles.collapsibleTitle, { color: palette.text }]}>
            {`${title} (${count})`}
          </Text>
        </Pressable>
        {helpAction}
      </View>
      {expanded ? <Unfold style={styles.unfold}>{children}</Unfold> : null}
    </View>
  );
}

export default function PerformanceLabScreen() {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette, largeText } = useTheme();
  const [tab, setTab] = useState<LabTab>('og2');
  const [snapshot, setSnapshot] = useState<PerformanceLabSnapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [barebone, toggleBarebone] = useBooleanPreference(LIST_COMPRESSED_KEY, true);
  const [helpTopic, setHelpTopic] = useState<PerfLabHelpTopic | null>(null);
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});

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

  const isExpanded = (key: string) => Boolean(expandedSections[key]);
  const toggleSection = (key: string) => {
    setExpandedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const tabSectionKeys: string[] =
    snapshot == null
      ? []
      : tab === 'og2'
        ? [
            ...(snapshot.prilepinTargets.length > 0 ? ['prilepin'] : []),
            ...(snapshot.progressionCoach.length > 0 ? ['coach'] : []),
          ]
        : tab === 'volume'
          ? [
              'effective',
              'acwr',
              ...(snapshot.rpeNormalized.length > 0 ? ['rpeIndex'] : []),
              ...(snapshot.relativeStrength.length > 0 && snapshot.bodyweightKg ? ['relStrength'] : []),
              'readiness',
            ]
          : [
              'plateaus',
              ...(snapshot.skillDropoff.length > 0 ? ['skill'] : []),
              ...(snapshot.unilateralAsymmetry.length > 0 ? ['asym'] : []),
            ];

  const allTabExpanded =
    tabSectionKeys.length > 0 && tabSectionKeys.every((key) => Boolean(expandedSections[key]));

  const toggleAllTabSections = () => {
    const nextValue = !allTabExpanded;
    setExpandedSections((prev) => {
      const next = { ...prev };
      for (const key of tabSectionKeys) next[key] = nextValue;
      return next;
    });
  };

  return (
    <Screen>
      <PageHeading title={t('perfLab.title')} subtitle={t('perfLab.subtitle')} />

      {failed ? (
        <LoadError onRetry={load} />
      ) : !snapshot ? (
        <>
          <SkeletonCard lines={3} />
          <SkeletonList rows={3} />
        </>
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
            {tabSectionKeys.length > 0 ? (
              <Chip
                icon={allTabExpanded ? 'chevron-up' : 'chevron-down'}
                label={t(allTabExpanded ? 'perfLab.collapseAll' : 'perfLab.expandAll')}
                selected={allTabExpanded}
                onPress={toggleAllTabSections}
              />
            ) : null}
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
                    <Metric compact label={t('perfLab.straightArmSets')} value={snapshot.tendonGuardrails.straightArmSets7d} />
                    <Metric compact label={t('perfLab.bentArmSets')} value={snapshot.tendonGuardrails.bentArmSets7d} />
                    <Metric compact label={t('perfLab.straightArmSessions')} value={snapshot.tendonGuardrails.straightArmSessions7d} />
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
                      ? t('perfLab.balanceWarn', { items: snapshot.structuralBalance.imbalances.map((kind) => t(`perfLab.imbalance.${kind}`)).join(', ') })
                      : t('perfLab.balanceOk')}
                  </Body>
                </Card>
              </StaggerReveal>

              {snapshot.prilepinTargets.length > 0 ? (
                <StaggerReveal delay={100}>
                  <CollapsibleLabSection
                    title={t('perfLab.prilepinTitle')}
                    count={snapshot.prilepinTargets.length}
                    expanded={isExpanded('prilepin')}
                    onToggle={() => toggleSection('prilepin')}
                    helpAction={helpButton('prilepin', t('perfLab.prilepinTitle'))}
                  >
                    <Paged items={snapshot.prilepinTargets} pageSize={6}>
                      {(shown) => (
                        <ListGroup>
                          {shown.map((item) => (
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
                      )}
                    </Paged>
                  </CollapsibleLabSection>
                </StaggerReveal>
              ) : null}

              {snapshot.progressionCoach.length > 0 ? (
                <StaggerReveal delay={140}>
                  <CollapsibleLabSection
                    title={t('perfLab.coachTitle')}
                    count={snapshot.progressionCoach.length}
                    expanded={isExpanded('coach')}
                    onToggle={() => toggleSection('coach')}
                    helpAction={helpButton('coach', t('perfLab.coachTitle'))}
                  >
                    <Paged items={snapshot.progressionCoach} pageSize={6}>
                      {(shown) => (
                        <ListGroup>
                          {shown.map((hint) => (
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
                      )}
                    </Paged>
                  </CollapsibleLabSection>
                </StaggerReveal>
              ) : null}
            </>
          ) : null}

          {tab === 'volume' ? (
            <>
              <StaggerReveal delay={0}>
                <CollapsibleLabSection
                  title={t('perfLab.effectiveTitle')}
                  count={snapshot.effectiveSets.length}
                  expanded={isExpanded('effective')}
                  onToggle={() => toggleSection('effective')}
                  helpAction={helpButton('effective', t('perfLab.effectiveTitle'))}
                >
                  <Paged items={snapshot.effectiveSets} pageSize={6}>
                    {(shown) => (
                      <ListGroup>
                        {shown.map((row) => (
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
                    )}
                  </Paged>
                </CollapsibleLabSection>
              </StaggerReveal>

              <StaggerReveal delay={50}>
                <CollapsibleLabSection
                  title={t('perfLab.acwrTitle')}
                  count={snapshot.acwr.length}
                  expanded={isExpanded('acwr')}
                  onToggle={() => toggleSection('acwr')}
                  helpAction={helpButton('acwr', t('perfLab.acwrTitle'))}
                >
                  <Paged items={snapshot.acwr} pageSize={6}>
                    {(shown) => (
                      <ListGroup>
                        {shown.map((row) => (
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
                    )}
                  </Paged>
                </CollapsibleLabSection>
              </StaggerReveal>

              {snapshot.rpeNormalized.length > 0 ? (
                <StaggerReveal delay={100}>
                  <CollapsibleLabSection
                    title={t('perfLab.rpeIndexTitle')}
                    count={snapshot.rpeNormalized.length}
                    expanded={isExpanded('rpeIndex')}
                    onToggle={() => toggleSection('rpeIndex')}
                    helpAction={helpButton('rpeIndex', t('perfLab.rpeIndexTitle'))}
                  >
                    <Paged items={snapshot.rpeNormalized} pageSize={6}>
                      {(shown) => (
                        <ListGroup>
                          {shown.map((item) => (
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
                      )}
                    </Paged>
                  </CollapsibleLabSection>
                </StaggerReveal>
              ) : null}

              {snapshot.relativeStrength.length > 0 && snapshot.bodyweightKg ? (
                <StaggerReveal delay={140}>
                  <CollapsibleLabSection
                    title={t('perfLab.relStrengthTitle', { bw: snapshot.bodyweightKg })}
                    count={snapshot.relativeStrength.length}
                    expanded={isExpanded('relStrength')}
                    onToggle={() => toggleSection('relStrength')}
                    helpAction={helpButton('relStrength', t('perfLab.relStrengthTitle', { bw: snapshot.bodyweightKg }))}
                  >
                    <Paged items={snapshot.relativeStrength} pageSize={6}>
                      {(shown) => (
                        <ListGroup>
                          {shown.map((item) => (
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
                      )}
                    </Paged>
                  </CollapsibleLabSection>
                </StaggerReveal>
              ) : null}

              <StaggerReveal delay={180}>
                <CollapsibleLabSection
                  title={t('perfLab.readinessTitle')}
                  count={snapshot.readinessCorrelations.length}
                  expanded={isExpanded('readiness')}
                  onToggle={() => toggleSection('readiness')}
                  helpAction={helpButton('readiness', t('perfLab.readinessTitle'))}
                >
                  {snapshot.readinessCorrelations.every((c) => c.strength === 'insufficient') ? (
                    <Card><Label style={{ color: palette.textMuted }}>{t('perfLab.readinessEmpty')}</Label></Card>
                  ) : (
                    <Paged items={snapshot.readinessCorrelations} pageSize={6}>
                      {(shown) => (
                        <ListGroup>
                          {shown.map((item) => (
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
                    </Paged>
                  )}
                </CollapsibleLabSection>
              </StaggerReveal>
            </>
          ) : null}

          {tab === 'diagnostics' ? (
            <>
              <StaggerReveal delay={0}>
                <CollapsibleLabSection
                  title={t('perfLab.plateausTitle')}
                  count={snapshot.plateaus.length}
                  expanded={isExpanded('plateaus')}
                  onToggle={() => toggleSection('plateaus')}
                  helpAction={helpButton('plateaus', t('perfLab.plateausTitle'))}
                >
                  {snapshot.plateaus.length === 0 ? (
                    <Card><Label style={{ color: palette.success }}>{t('perfLab.plateausNone')}</Label></Card>
                  ) : (
                    <Paged items={snapshot.plateaus} pageSize={6}>
                      {(shown) => (
                        <ListGroup>
                          {shown.map((item) => (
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
                    </Paged>
                  )}
                </CollapsibleLabSection>
              </StaggerReveal>

              {snapshot.skillDropoff.length > 0 ? (
                <StaggerReveal delay={60}>
                  <CollapsibleLabSection
                    title={t('perfLab.skillTitle')}
                    count={snapshot.skillDropoff.length}
                    expanded={isExpanded('skill')}
                    onToggle={() => toggleSection('skill')}
                    helpAction={helpButton('skill', t('perfLab.skillTitle'))}
                  >
                    <Paged items={snapshot.skillDropoff} pageSize={6}>
                      {(shown) => (
                        <ListGroup>
                          {shown.map((item) => (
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
                      )}
                    </Paged>
                  </CollapsibleLabSection>
                </StaggerReveal>
              ) : null}

              {snapshot.unilateralAsymmetry.length > 0 ? (
                <StaggerReveal delay={110}>
                  <CollapsibleLabSection
                    title={t('perfLab.asymTitle')}
                    count={snapshot.unilateralAsymmetry.length}
                    expanded={isExpanded('asym')}
                    onToggle={() => toggleSection('asym')}
                    helpAction={helpButton('asym', t('perfLab.asymTitle'))}
                  >
                    <Paged items={snapshot.unilateralAsymmetry} pageSize={6}>
                      {(shown) => (
                        <ListGroup>
                          {shown.map((item) => (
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
                      )}
                    </Paged>
                  </CollapsibleLabSection>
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
  unfold: { gap: spacing.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  collapsibleSection: { gap: spacing.xs },
  collapsibleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    paddingBottom: spacing.xs,
    gap: spacing.xs,
  },
  collapsibleTap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: MIN_TOUCH_TARGET,
  },
  collapsibleTitle: {
    fontFamily: fonts.bold,
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    flexShrink: 1,
  },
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
