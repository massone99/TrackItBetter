import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import type { Exercise } from '../../src/db/schema';
import {
  describeAccessoryResidual,
  describeWeeklySplitAdvice,
  getWeeklyPhaseCap,
  PHASE_CAP_TABLE,
  PML_REFERENCE_TABLE,
  type InolCrossingMode,
  type InolPhase,
  type InolScaleStyle,
  type InolSettings,
} from '../../src/domain/inol';
import {
  getInolBudgetGroup,
  INOL_CROSSING_MODES,
  isValidInolPhaseCap,
  loadWeeklyInolDashboard,
  readInolSettings,
  writeInolSettings,
  type WeeklyInolDashboardData,
} from '../../src/features/analytics/inolStore';
import { listExercises } from '../../src/features/exercises/repository';
import { ShowMore, usePaged } from '../../src/shared/components/paging';
import {
  ActionButton,
  Body,
  Card,
  Chip,
  Heading,
  Label,
  ListGroup,
  ListRow,
  Metric,
  PageHeading,
  Screen,
  SectionTitle,
  SegmentedControl,
  Sheet,
  SwitchRow,
  Text,
  TextField,
} from '../../src/shared/components/ui';
import { HelpTopicButton } from '../../src/shared/components/Help';
import { useTheme } from '../../src/shared/theme/ThemeProvider';
import { fonts } from '../../src/shared/theme/typography';
import { radii } from '../../src/shared/theme/tokens';
import { useScaledStyles } from '../../src/shared/theme/useScaledStyles';

/**
 * Full-screen INOL Hub: weekly muscle/plane budgets, Big Lifts filter & 1RM anchors,
 * phase/cutoff/lever settings, and the complete PML / Hristov / Crossing Rules reference guide.
 */
export default function InolHubScreen() {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette, largeText } = useTheme();

  const [data, setData] = useState<WeeklyInolDashboardData | null>(null);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [search, setSearch] = useState('');
  const [budgetExercise, setBudgetExercise] = useState<Exercise | null>(null);
  const [budgetName, setBudgetName] = useState('');

  const load = useCallback(async () => {
    const [dashboard, allEx] = await Promise.all([loadWeeklyInolDashboard(), listExercises()]);
    setData(dashboard);
    setExercises(allEx.filter((e) => !e.archived));
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const updateSettings = async (patch: Partial<InolSettings> | ((latest: InolSettings) => Partial<InolSettings>)) => {
    const latest = await readInolSettings();
    const next = { ...latest, ...(typeof patch === 'function' ? patch(latest) : patch) };
    await writeInolSettings(next);
    await load();
  };

  const toggleBigLift = (exerciseId: string) => updateSettings((latest) => {
    const cur = new Set(latest.bigLiftIds);
    if (cur.has(exerciseId)) cur.delete(exerciseId);
    else cur.add(exerciseId);
    return { bigLiftIds: [...cur] };
  });

  const setCrossing = (groupId: string, mode: InolCrossingMode) =>
    updateSettings((latest) => ({ crossingModes: { ...latest.crossingModes, [groupId]: mode } }));

  const saveBudgetGroup = async () => {
    if (!budgetExercise) return;
    await updateSettings((latest) => {
      const budgetGroups = { ...latest.budgetGroups };
      const name = budgetName.trim();
      if (name.length > 0) budgetGroups[budgetExercise.id] = name;
      else delete budgetGroups[budgetExercise.id];
      return { budgetGroups };
    });
    setBudgetExercise(null);
  };

  const filteredExercises = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q ? exercises.filter((e) => e.name.toLowerCase().includes(q)) : exercises;
    const bigSet = new Set(data?.settings.bigLiftIds ?? []);
    return [...list].sort((a, b) => {
      const ab = bigSet.has(a.id) ? 0 : 1;
      const bb = bigSet.has(b.id) ? 0 : 1;
      if (ab !== bb) return ab - bb;
      return a.name.localeCompare(b.name);
    });
  }, [exercises, search, data?.settings.bigLiftIds]);

  const paged = usePaged(filteredExercises, 12);

  return (
    <Screen>
      <PageHeading title={t('inol.hubTitle')} subtitle={t('inol.hubSubtitle')} />

      {data ? (
        <>
          <Card style={styles.card}>
            <SectionTitle title={t('inol.weeklyTitle')} />
            <View style={[styles.kpiRow, largeText && styles.kpiStacked]}>
              <Metric label={t('inol.modeDailyShort')} value={data.totalWeeklyDaily.toFixed(2)} />
              <Metric label={t('inol.modeGlobalShort')} value={data.totalWeeklyGlobal.toFixed(2)} />
            </View>
            {data.groups.length === 0 ? (
              <Body>{!data.settings.trackAll && data.settings.bigLiftIds.length === 0
                ? t('inol.selectBigLiftsHere')
                : t('inol.weeklyEmpty', { cutoff: data.settings.cutoffPct })}</Body>
            ) : (
              data.groups.map(({ budget, globalUsedInol, sessions, configuredMode }) => {
                const pct = Math.min(100, Math.round((budget.usedInol / Math.max(0.1, budget.effectiveCap)) * 100));
                const barColor =
                  budget.status === 'tendinopathy_risk' || budget.status === 'over_cap'
                    ? palette.warning
                    : budget.status === 'at_cap'
                      ? palette.success
                      : palette.accent;
                return (
                  <View key={budget.groupId} style={[styles.groupRow, { borderTopColor: palette.border }]}>
                    <View style={styles.rowBetween}>
                      <Text style={[styles.boldTitle, { color: palette.text }]}>{budget.label}</Text>
                      <Text style={[styles.monoVal, { color: palette.text }]}>
                        {`${budget.usedInol.toFixed(2)} / ${budget.effectiveCap.toFixed(2)}`}
                      </Text>
                    </View>
                    <View style={[styles.barTrack, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}>
                      <View style={[styles.barFill, { width: `${pct}%`, backgroundColor: barColor }]} />
                    </View>
                    <Text style={[styles.monoSub, { color: palette.textMuted }]}>
                      {`${t('inol.residualLabel', { value: budget.accessoryResidual.toFixed(2) })} · ${t('inol.globalShort', { value: globalUsedInol.toFixed(2) })}`}
                    </Text>
                    <Text style={[styles.monoSub, { color: palette.textMuted }]}>
                      {t('inol.sessionSum', {
                        sum: sessions.map((s) => `${s.dateLabel} ${s.inolDaily.toFixed(3)}`).join(' + '),
                      })}
                    </Text>
                    <Text style={[styles.monoSub, { color: palette.textMuted }]}>
                      {t('inol.groupCap', { base: budget.baseCap.toFixed(2), effective: budget.effectiveCap.toFixed(2) })}
                    </Text>
                    <Label>{t('inol.crossingModeTitle')}</Label>
                    <View style={styles.tagRow}>
                      {INOL_CROSSING_MODES.map((mode) => (
                        <Chip
                          key={mode}
                          label={t(`inol.crossingModes.${mode}`)}
                          selected={configuredMode === mode}
                          onPress={() => void setCrossing(budget.groupId, mode)}
                        />
                      ))}
                    </View>
                    {budget.crossingMode !== configuredMode && (
                      <Body>{t('inol.crossingModeInactive', { n: configuredMode === 'partial_rom_triad' ? 3 : 2 })}</Body>
                    )}
                    <Body>{t(`inol.residualAdvice.${describeAccessoryResidual(budget.accessoryResidual, data.settings.phase)}`)}</Body>
                    <Body>{t(`inol.splitAdvice.${describeWeeklySplitAdvice(sessions, budget.effectiveCap)}`)}</Body>
                  </View>
                );
              })
            )}
          </Card>

          <Card style={styles.card}>
            <SectionTitle title={t('inol.bigLiftsTitle')} action={<HelpTopicButton title={t('inol.bigLiftsTitle')} sections={[{ body: t('inol.bigLiftsBody') }, { body: t('inol.budgetGroupsBody') }]} />} />
            <SwitchRow
              title={t('inol.trackAllTitle')}
              subtitle={t('inol.trackAllBody')}
              value={data.settings.trackAll === true}
              onChange={(trackAll) => void updateSettings({ trackAll })}
            />
            <TextField value={search} onChangeText={setSearch} placeholder={t('stats.search')} clearable />
            <ListGroup>
              {paged.shown.map((ex) => {
                const selected = data.settings.bigLiftIds.includes(ex.id);
                const pinnedRm = data.settings.global1RmOverridesKg[ex.id];
                const groupName = data.settings.budgetGroups?.[ex.id];
                return (
                  <ListRow
                    key={ex.id}
                    icon={selected ? 'checkmark-circle' : 'ellipse-outline'}
                    title={ex.name}
                    subtitle={[getInolBudgetGroup(ex.category, groupName).label, pinnedRm
                      ? t('inol.globalRmLabel', { kg: pinnedRm }) : null].filter(Boolean).join(' · ')}
                    onPress={() => void toggleBigLift(ex.id)}
                    trailing={selected || data.settings.trackAll ? (
                      <ActionButton
                        compact
                        secondary
                        label={t('inol.configureBudget')}
                        onPress={() => {
                          setBudgetName(groupName ?? '');
                          setBudgetExercise(ex);
                        }}
                      />
                    ) : undefined}
                  />
                );
              })}
              <ShowMore remaining={paged.remaining} onPress={paged.more} />
            </ListGroup>
          </Card>

          <Card style={styles.card}>
            <SectionTitle title={t('inol.settingsTitle')} />
            <Label>{t('inol.phaseLabel')}</Label>
            <View style={styles.tagRow}>
              {(['accumulation', 'intensification', 'peaking'] as InolPhase[]).map((p) => (
                <Chip
                  key={p}
                  label={t(`inol.phases.${p}`)}
                  selected={data.settings.phase === p}
                  onPress={() => void updateSettings({ phase: p })}
                />
              ))}
            </View>
            <Label>{t('inol.cutoffLabel')}</Label>
            <SegmentedControl<'70' | '72'>
              value={String(data.settings.cutoffPct) as '70' | '72'}
              onChange={(v) => void updateSettings({ cutoffPct: v === '72' ? 72 : 70 })}
              options={[
                { value: '70', label: '≥ 70% (Evo)' },
                { value: '72', label: '≥ 72% (Strict)' },
              ]}
            />
            <Label>{t('inol.scaleLabel')}</Label>
            <SegmentedControl<InolScaleStyle>
              value={data.settings.scaleStyle}
              onChange={(scaleStyle) => void updateSettings({ scaleStyle })}
              options={[
                { value: 'evo2026', label: 'Evo 2026' },
                { value: 'standard', label: t('inol.scaleStandard') },
              ]}
            />
            <PhaseTargetField
              key={`${data.settings.phase}:${data.settings.scaleStyle}:${data.settings.phaseCaps?.[data.settings.phase] ?? ''}`}
              phase={data.settings.phase}
              scaleStyle={data.settings.scaleStyle}
              override={data.settings.phaseCaps?.[data.settings.phase]}
              onChange={(value) => void updateSettings((latest) => {
                const phaseCaps = { ...latest.phaseCaps };
                if (value === undefined) delete phaseCaps[data.settings.phase];
                else phaseCaps[data.settings.phase] = value;
                return { phaseCaps };
              })}
            />
            <SwitchRow
              title={t('inol.longLeversTitle')}
              subtitle={t('inol.longLeversBody')}
              value={data.settings.unfavorableLevers}
              onChange={(unfavorableLevers) => void updateSettings({ unfavorableLevers })}
            />
            {!data.settings.unfavorableLevers && (
              <>
                <Label>{t('inol.planeBonus')}</Label>
                <SegmentedControl<'15' | '20'>
                  value={data.settings.planeBonusPct === 20 ? '20' : '15'}
                  onChange={(value) => void updateSettings({ planeBonusPct: value === '20' ? 20 : 15 })}
                  options={[{ value: '15', label: '+15%' }, { value: '20', label: '+20%' }]}
                />
              </>
            )}
          </Card>

          <Card style={styles.card}>
            <SectionTitle title={t('inol.guideTitle')} action={<HelpTopicButton title={t('inol.guideTitle')} sections={[{ body: t('inol.formulaNote', { cutoff: data.settings.cutoffPct }) }, { body: t('inol.intensityExample') }]} />} />

            <View style={styles.rowBetween}>
              <Heading>{t('inol.guidePmlTitle')}</Heading>
              <HelpTopicButton title={t('inol.guidePmlTitle')} sections={[{ body: t('inol.pmlGuide') }]} />
            </View>
            {PML_REFERENCE_TABLE.map((row) => (
              <View key={row.intensity} style={[styles.tableRow, { borderTopColor: palette.border }]}>
                <Text style={[styles.monoVal, { color: palette.text }]}>{row.intensity}</Text>
                <Text style={[styles.monoSub, { color: palette.textMuted }]}>
                  {`L ${row.light} · M ${row.medium} · H ${row.heavy}`}
                </Text>
              </View>
            ))}

            <View style={styles.rowBetween}>
              <Heading>{t('inol.guideCapsTitle')}</Heading>
              <HelpTopicButton title={t('inol.guideCapsTitle')} sections={[{ body: t('inol.buildGuide') }]} />
            </View>
            {PHASE_CAP_TABLE.map((row) => (
              <View key={row.phase} style={[styles.tableRow, { borderTopColor: palette.border }]}>
                <Text style={[styles.boldTitle, { color: palette.text }]}>{t(`inol.phases.${row.phase}`)}</Text>
                <Text style={[styles.monoSub, { color: palette.textMuted }]}>
                  {`${row.intensity} · Cap ${row.cap} (Evo ${row.evoCap})`}
                </Text>
              </View>
            ))}

            <View style={styles.rowBetween}>
              <Heading>{t('inol.guideCrossingTitle')}</Heading>
              <HelpTopicButton title={t('inol.guideCrossingTitle')} sections={[{ body: t('inol.guideCrossingSamePlane') }, { body: t('inol.guideCrossingTriad') }, { body: t('inol.guideCrossingDiffPlane') }]} />
            </View>
          </Card>

          <Sheet
            visible={budgetExercise !== null}
            onClose={() => setBudgetExercise(null)}
            title={t('inol.budgetGroupsTitle')}
            subtitle={budgetExercise?.name}
          >
            <Body>{t('inol.budgetGroupsBody')}</Body>
            <TextField
              label={t('inol.budgetGroupName')}
              placeholder={t('inol.budgetGroupPlaceholder')}
              value={budgetName}
              onChangeText={setBudgetName}
              maxLength={60}
              clearable
            />
            <View style={styles.tagRow}>
              {[...new Set(Object.values(data.settings.budgetGroups ?? {}))].map((name) => (
                <Chip key={name} label={name} selected={budgetName.trim() === name} onPress={() => setBudgetName(name)} />
              ))}
            </View>
            <ActionButton label={t('common.save')} onPress={() => void saveBudgetGroup()} />
          </Sheet>
        </>
      ) : null}
    </Screen>
  );
}

function PhaseTargetField({ phase, scaleStyle, override, onChange }: {
  phase: InolPhase;
  scaleStyle: InolScaleStyle;
  override?: number;
  onChange: (value: number | undefined) => void;
}) {
  const { t } = useTranslation();
  const styles = useScaledStyles(baseStyles);
  const { min, max } = getWeeklyPhaseCap(phase, scaleStyle);
  const { recommended } = getWeeklyPhaseCap(phase, scaleStyle);
  const [draft, setDraft] = useState(override === undefined || override === 4 ? '' : String(override));
  const cap = draft.trim() ? Number(draft.replace(',', '.')) : undefined;
  const valid = cap === undefined || (cap <= max && isValidInolPhaseCap(cap, phase));
  return (
    <>
      <TextField
        label={t('inol.phaseTarget')}
        hint={t('inol.phaseTargetRange', { min, max })}
        placeholder={String(recommended)}
        keyboardType="decimal-pad"
        value={draft}
        onChangeText={setDraft}
        error={valid ? null : t('inol.invalidPhaseTarget')}
        clearable
      />
      <View style={styles.tagRow}>
        <ActionButton compact secondary label={t('common.save')} disabled={!valid || cap === override} onPress={() => onChange(cap)} />
        {override !== undefined && (
          <Chip label={t('inol.standardTarget')} onPress={() => onChange(undefined)} />
        )}
        {phase === 'peaking' && <Chip label={t('inol.shockTarget')} selected={override === 4} onPress={() => onChange(4)} />}
      </View>
    </>
  );
}

const baseStyles = StyleSheet.create({
  card: { gap: 12 },
  rowBetween: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kpiRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 20 },
  kpiStacked: { flexDirection: 'column', gap: 8 },
  groupRow: { gap: 6, paddingTop: 10, borderTopWidth: 1 },
  tableRow: { gap: 2, paddingTop: 8, borderTopWidth: 1 },
  boldTitle: { fontSize: 14, fontWeight: '700' },
  monoVal: { fontFamily: fonts.mono, fontSize: 13, fontWeight: '700' },
  monoSub: { fontFamily: fonts.mono, fontSize: 12 },
  barTrack: { width: '100%', height: 10, borderRadius: radii.control, borderWidth: 1, overflow: 'hidden' },
  barFill: { height: '100%' },
});
