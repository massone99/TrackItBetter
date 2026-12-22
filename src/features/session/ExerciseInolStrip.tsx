import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { getEffectiveLoad } from '../analytics/summary';
import { formatClusterNotation } from '../../domain/clusterSet';
import {
  DEFAULT_INOL_SETTINGS,
  estimateDailyCondition1Rm,
  estimateInolSetRm,
  evaluateSetDualInol,
  previewNextSetInol,
  summarizeSessionInol,
  sessionPmlLimits,
  type InolSettings,
  type ReadinessSnapshot,
} from '../../domain/inol';
import {
  getExerciseGlobal1RmKg,
  readDailyRmOverride,
  readInolSettings,
  writeDailyRmOverride,
  writeInolSettings,
} from '../analytics/inolStore';
import { ActionButton, Body, Card, Icon, Label, SegmentedControl, Sheet, Tag, Text, TextField } from '../../shared/components/ui';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { fonts } from '../../shared/theme/typography';
import { MIN_TOUCH_TARGET, radii } from '../../shared/theme/tokens';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import type { SessionExercise } from './repository';
import { pressable } from '../../shared/components/pressable';

/**
 * Rich live/completed exercise INOL strip + detail sheet:
 * shows an inline PML zone bar, Daily-vs-Global delta, Condition Context card,
 * Next-Set Preview, rich per-set table (with cluster notation), and 1-tap RM overrides.
 */
export function ExerciseInolStrip({
  workoutId,
  exercise,
  readiness,
  historical = false,
  embedded = false,
  pill = false,
}: {
  historical?: boolean;
  /** Renders flush inside a parent exercise card with a top hairline divider instead of its own bordered box. */
  embedded?: boolean;
  /** Renders as a compact inline pill inside the exercise utility strip (Stage & Rail). */
  pill?: boolean;
  workoutId: string;
  exercise: SessionExercise;
  readiness?: ReadinessSnapshot | null;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();

  const [mode, setMode] = useState<'daily' | 'global'>('daily');
  const [sheetOpen, setSheetOpen] = useState(false);
  const [settings, setSettings] = useState<InolSettings>(DEFAULT_INOL_SETTINGS);
  const [global1Rm, setGlobal1Rm] = useState<number | null>(null);
  const [bodyweightKg, setBodyweightKg] = useState<number | null>(null);
  const [manualDailyRm, setManualDailyRm] = useState<number | null>(null);
  const [draftDaily, setDraftDaily] = useState('');
  const [draftGlobal, setDraftGlobal] = useState('');

  const [leverageFactor, setLeverageFactor] = useState<number | null>(null);

  const completedLoads = JSON.stringify(exercise.sets
    .filter((set) => set.completedAt && set.kind !== 'warmup')
    .map((set) => [set.reps, set.addedLoadKg, set.assistKg, set.bands.length]));

  useFocusEffect(useCallback(() => {
    let alive = true;
    void Promise.all([
      readInolSettings(),
      getExerciseGlobal1RmKg(exercise.exerciseId, workoutId),
      readDailyRmOverride(workoutId, exercise.exerciseId),
    ]).then(([cfg, g, d]) => {
      if (!alive) return;
      setSettings(cfg);
      setGlobal1Rm(g.global1RmKg);
      setBodyweightKg(g.bodyweightKg);
      setLeverageFactor(g.leverageFactor);
      setManualDailyRm(d);
      setDraftDaily(d ? String(d) : '');
      setDraftGlobal(g.isOverride ? String(g.global1RmKg) : '');
    });
    return () => { alive = false; };
  // Refresh the historical maximum when a completed load changes in this workout.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workoutId, exercise.exerciseId, completedLoads]));

  const completedSets = useMemo(
    () => exercise.sets.filter((s) => s.completedAt && (s.reps ?? 0) > 0),
    [exercise.sets],
  );

  const estimates = completedSets.map((set) => estimateInolSetRm(
    getEffectiveLoad({ ...set, bodyweightKg, leverageFactor, bandCount: set.bands.length }) ?? 0,
    set.reps ?? 0,
    set.rpe,
  ));
  const workEstimates = estimates.filter((_, i) => completedSets[i].kind !== 'warmup');
  const top = workEstimates.reduce((a, b) => (b?.loadKg ?? 0) > (a?.loadKg ?? 0) ? b : a, null);
  const best = workEstimates.reduce((a, b) => (b?.kg ?? 0) > (a?.kg ?? 0) ? b : a, null);
  const topSet = top ? completedSets[estimates.indexOf(top)] : null;
  const dailyEst = estimateDailyCondition1Rm(global1Rm, {
    manualDaily1RmKg: manualDailyRm,
    topSetLoadKg: top?.loadKg,
    topSetReps: topSet?.reps,
    topSetRpe: topSet?.rpe,
    readiness,
  });
  const bestLabel = best ? t('inol.bestSetRm', {
    n: estimates.indexOf(best) + 1, kg: best.kg.toFixed(1),
  }) : null;

  const perSetDual = completedSets.map((s, i) => ({
    set: s,
    dual: evaluateSetDualInol({
      reps: s.reps ?? 0,
      addedLoadKg: estimates[i]?.loadKg,
      rpe: s.rpe,
      daily1RmKg: dailyEst.oneRmKg,
      global1RmKg: global1Rm,
      cutoffPct: settings.cutoffPct,
    }),
  }));
  const summaryDaily = summarizeSessionInol(perSetDual.map((x) => x.dual.daily), settings.scaleStyle);
  const summaryGlobal = summarizeSessionInol(perSetDual.map((x) => x.dual.global), settings.scaleStyle);
  const currentList = perSetDual.map((x) => x.dual[mode]);
  const last = currentList.at(-1);
  const nextSetPreview = last?.counted ? previewNextSetInol(currentList, last, settings.scaleStyle) : null;

  const referenceKg = mode === 'daily' ? dailyEst.oneRmKg : global1Rm;
  const modeLabel = t(mode === 'daily' ? 'inol.modeDailyShort' : 'inol.modeGlobalShort');
  const activeSummary = mode === 'daily' ? summaryDaily : summaryGlobal;
  // A finished exercise with nothing INOL can count (no load, no max) has no score to show: "0.00" would read as one.
  // Nothing counted yet: "0.00, light" would be a verdict on no data.
  if ((historical || pill) && summaryDaily.countedSets === 0 && summaryGlobal.countedSets === 0) return null;
  if (completedSets.length === 0) {
    if (pill) return null;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('inol.hubTitle')}. ${t('inol.waitForReps')}`}
        hitSlop={{ top: 4, bottom: 4 }}
        onPress={() => router.push('/inol' as never)}
        style={pressable([
          styles.emptyStrip,
          embedded
            ? [styles.stripEmbedded, { borderTopColor: palette.border }]
            : { backgroundColor: palette.surfaceMuted, borderColor: palette.border },
        ])}
      >
        <Text style={[styles.monoTitle, { color: palette.text }]}>{t('inol.hubTitle')}</Text>
        <Text numberOfLines={1} style={[styles.emptyHint, { color: palette.textMuted }]}>{t('inol.waitForReps')}</Text>
        <Icon name="chevron-forward" size={15} color={palette.textMuted} />
      </Pressable>
    );
  }

  const limits = sessionPmlLimits(activeSummary.meanIntensityPct, settings.scaleStyle);
  const scores = currentList.filter((item) => item.counted).map((item) => item.inol);
  const terms = scores.every((value) => value === scores[0])
    ? `${scores.length} × ${scores[0]?.toFixed(3)}`
    : scores.map((value) => value.toFixed(3)).join(' + ');
  const bandColor =
    activeSummary.hristovBand === 'failure_cliff'
      ? palette.warning
      : activeSummary.pmlBand === 'heavy' || activeSummary.pmlBand === 'above_heavy'
        ? palette.record
        : activeSummary.pmlBand === 'medium'
          ? palette.success
          : palette.accent;

  const delta = Number((summaryDaily.totalInol - summaryGlobal.totalInol).toFixed(2));
  const gaugePct = Math.min(100, Math.round((activeSummary.totalInol / 2.0) * 100));

  const saveOverrides = async () => {
    const dNum = Number(draftDaily.replace(',', '.'));
    const nextDaily = Number.isFinite(dNum) && dNum > 0 ? dNum : null;
    await writeDailyRmOverride(workoutId, exercise.exerciseId, nextDaily);
    setManualDailyRm(nextDaily);

    const gNum = Number(draftGlobal.replace(',', '.'));
    const latest = await readInolSettings();
    const nextOverrides = { ...latest.global1RmOverridesKg };
    if (Number.isFinite(gNum) && gNum > 0) {
      nextOverrides[exercise.exerciseId] = gNum;
      setGlobal1Rm(gNum);
    } else {
      delete nextOverrides[exercise.exerciseId];
    }
    const nextSettings = { ...latest, global1RmOverridesKg: nextOverrides };
    await writeInolSettings(nextSettings);
    if (!nextOverrides[exercise.exerciseId]) {
      const auto = await getExerciseGlobal1RmKg(exercise.exerciseId, workoutId);
      setGlobal1Rm(auto.global1RmKg);
    }
    setSettings(nextSettings);
    setSheetOpen(false);
  };

  const readinessParts: string[] = [];
  if (typeof readiness?.sleep === 'number') readinessParts.push(`${t('inol.readinessSleep')} ${readiness.sleep}/5`);
  if (typeof readiness?.energy === 'number') readinessParts.push(`${t('inol.readinessEnergy')} ${readiness.energy}/5`);
  if (typeof readiness?.soreness === 'number') readinessParts.push(`${t('inol.readinessSoreness')} ${readiness.soreness}/5`);

  const pillBg =
    activeSummary.hristovBand === 'failure_cliff' || activeSummary.pmlBand === 'heavy' || activeSummary.pmlBand === 'above_heavy'
      ? palette.recordSoft
      : activeSummary.pmlBand === 'medium'
        ? palette.successSoft
        : palette.accentSoft;

  return (
    <>
      {pill ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={[exercise.name, t('inol.stripA11y'), activeSummary.totalInol.toFixed(2), bestLabel].filter(Boolean).join(', ')}
          hitSlop={8}
          onPress={() => setSheetOpen(true)}
          style={({ pressed }) => [styles.pillBtn, { backgroundColor: pillBg }, pressed && { opacity: 0.72 }]}
        >
          <Text style={[styles.pillText, { color: bandColor }]}>
            {`INOL ${activeSummary.totalInol.toFixed(2)} ${t(`inol.pml.${activeSummary.pmlBand}`)}`}
          </Text>
        </Pressable>
      ) : (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[exercise.name, t('inol.stripA11y'), activeSummary.totalInol.toFixed(2), bestLabel].filter(Boolean).join(', ')}
        onPress={() => setSheetOpen(true)}
        style={pressable([
          styles.strip,
          embedded
            ? [styles.stripEmbedded, { borderTopColor: palette.border }]
            : { backgroundColor: palette.surfaceMuted, borderColor: palette.border },
        ])}
      >
        <View style={styles.stripTop}>
          <View style={styles.row}>
            <Text style={[styles.monoTitle, { color: palette.text }]}>
              {`INOL ${activeSummary.totalInol.toFixed(2)}`}
            </Text>
            <Tag color={bandColor}>{t(`inol.pml.${activeSummary.pmlBand}`)}</Tag>
          </View>
          <View style={styles.row}>
            {Math.abs(delta) >= 0.02 ? (
              <Text style={[styles.monoSub, { color: delta > 0 ? palette.warning : palette.success }]}>
                {`${delta > 0 ? '+' : ''}${delta.toFixed(2)} vs G`}
              </Text>
            ) : null}
            <Text style={[styles.monoSub, { color: palette.textMuted }]}>
              {activeSummary.meanIntensityPct !== null
                ? t('inol.meanPct', { pct: Number(activeSummary.meanIntensityPct.toFixed(2)), n: activeSummary.countedSets })
                : t(historical ? 'inol.perSetBreakdown' : 'inol.tapToSetRm')}
            </Text>
            <Icon name="chevron-forward" size={14} color={palette.textMuted} />
          </View>
        </View>

        <View style={[styles.gaugeTrack, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          <View style={[styles.gaugeFill, { width: `${gaugePct}%`, backgroundColor: bandColor }]} />
          <View style={[styles.gaugeTick, { left: `${limits.lightMax * 50}%`, backgroundColor: palette.border }]} />
          <View style={[styles.gaugeTick, { left: `${limits.mediumMax * 50}%`, backgroundColor: palette.border }]} />
          <View style={[styles.gaugeTick, { left: `${limits.heavyMax * 50}%`, backgroundColor: palette.border }]} />
        </View>
        {bestLabel && <Text style={[styles.monoSub, { color: palette.text }]}>{bestLabel}</Text>}
      </Pressable>
      )}

      <Sheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={`INOL · ${exercise.name}`}
        subtitle={`${t('inol.modeDailyShort')}: ${summaryDaily.totalInol.toFixed(2)} · ${t('inol.modeGlobalShort')}: ${summaryGlobal.totalInol.toFixed(2)}`}
      >
        <SegmentedControl<'daily' | 'global'>
          value={mode}
          onChange={setMode}
          options={[
            { value: 'daily', label: t('inol.modeDaily') },
            { value: 'global', label: t('inol.modeGlobal') },
          ]}
        />

        <Card style={styles.innerCard}>
          <View style={styles.tagRow}>
            <Tag color={bandColor}>{t(`inol.pml.${activeSummary.pmlBand}`)}</Tag>
            <Tag>{t(`inol.hristov.${activeSummary.hristovBand}`)}</Tag>
            {activeSummary.excludedWarmupSets > 0 ? (
              <Tag>{t('inol.excludedCount', { count: activeSummary.excludedWarmupSets })}</Tag>
            ) : null}
          </View>
          <View style={[styles.gaugeTrackLg, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}>
            <View style={[styles.gaugeFill, { width: `${gaugePct}%`, backgroundColor: bandColor }]} />
          </View>
          <View style={styles.scaleLabels}>
            <Text style={[styles.tinyMono, { color: palette.textMuted }]}>0.0</Text>
            <Text style={[styles.tinyMono, { color: palette.textMuted }]}>{limits.lightMax} L</Text>
            <Text style={[styles.tinyMono, { color: palette.textMuted }]}>{limits.mediumMax} M</Text>
            <Text style={[styles.tinyMono, { color: palette.textMuted }]}>{limits.heavyMax} H</Text>
            <Text style={[styles.tinyMono, { color: palette.warning }]}>2.0+</Text>
          </View>
          {scores.length > 0 && (
            <Text style={[styles.monoTitle, { color: palette.text }]}>
              {t('inol.sessionTotal', { sum: `${terms} ≈ ${activeSummary.totalInol.toFixed(3)}` })}
            </Text>
          )}
          <Body>{t(`inol.hristovAdvice.${activeSummary.hristovBand}`)}</Body>
        </Card>

        <Card style={styles.innerCard}>
          {bestLabel && <Text style={[styles.monoTitle, { color: palette.accent }]}>{bestLabel}</Text>}
          <Label>{t('inol.conditionContextTitle')}</Label>
          <Body>
            {dailyEst.oneRmKg
              ? t('inol.dailyRmNote', {
                  kg: dailyEst.oneRmKg,
                  source: t(`inol.rmSources.${dailyEst.source}`),
                })
              : t('inol.noRmYet')}
          </Body>
          {global1Rm ? (
            <Text style={[styles.monoSub, { color: palette.textMuted }]}>
              {`${t('inol.globalRmLabel', { kg: global1Rm })}${dailyEst.adjustmentPct !== 0 ? ` · ${dailyEst.adjustmentPct > 0 ? '+' : ''}${dailyEst.adjustmentPct}%` : ''}`}
            </Text>
          ) : null}
          {top && dailyEst.source === 'top_set_rpe' && (
            <Body>{t(global1Rm ? 'inol.blend' : 'inol.direct', {
              n: estimates.indexOf(top) + 1, kg: top.kg.toFixed(1),
            })}</Body>
          )}
          {global1Rm && <Body>{t(settings.global1RmOverridesKg[exercise.exerciseId] ? 'inol.pinned' : 'inol.historyRm')}</Body>}
          {readinessParts.length > 0 ? (
            <Text style={[styles.monoSub, { color: palette.textMuted }]}>{readinessParts.join(' · ')}</Text>
          ) : null}
        </Card>

        {!historical && nextSetPreview ? (
          <View style={[styles.previewBox, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}>
            <Label>{t('inol.nextSetPreviewTitle')}</Label>
            <Text style={[styles.monoTitle, { color: palette.text }]}>
              {`+${nextSetPreview.addedInol.toFixed(2)} → ${nextSetPreview.projectedTotalInol.toFixed(2)} (${t(`inol.pml.${nextSetPreview.projectedPmlBand}`)})`}
            </Text>
          </View>
        ) : null}

        <Label>{t('inol.perSetBreakdown')}</Label>
        {referenceKg && (
          <Text style={[styles.monoTitle, { color: palette.text }]}>
            {t('inol.intensityRef', { mode: modeLabel, kg: referenceKg })}
          </Text>
        )}
        <Body>{t('inol.formulaNote', { cutoff: settings.cutoffPct })}</Body>
        <Body>{t('inol.intensityExample')}</Body>
        <Body>{t('inol.setMath')}</Body>
        {leverageFactor != null && bodyweightKg != null && <Body>{t('inol.weightUsed', { kg: bodyweightKg, factor: leverageFactor })}</Body>}
        <View style={styles.setList}>
          {perSetDual.map(({ set, dual }, idx) => {
            const rm = estimates[idx];
            const cur = mode === 'daily' ? dual.daily : dual.global;
            const pct = cur.intensityPct == null ? null : Number(cur.intensityPct.toFixed(4));
            const barW = Math.min(100, Math.round((cur.inol / 0.5) * 100));
            const clusterTxt = set.cluster ? ` (${formatClusterNotation(set.cluster, 'reps')})` : '';
            const loadTxt = set.addedLoadKg !== 0 ? ` · ${set.addedLoadKg > 0 ? '+' : ''}${set.addedLoadKg} kg` : '';
            return (
              <View key={set.id} style={[styles.setRow, { borderTopColor: palette.border }]}>
                <View style={styles.setRowTop}>
                  <Text style={[styles.monoSub, { color: palette.text }]}>
                    {`#${idx + 1}${set.kind === 'warmup' ? ' · ' + t('inol.ramp') : ''} · ${set.reps ?? 0}${clusterTxt}${loadTxt}${set.assistKg ? ' −' + set.assistKg + ' kg' : ''}${set.rpe != null ? ' · RPE ' + set.rpe : ''}`}
                  </Text>
                  <Text style={[styles.monoSub, { color: cur.counted ? palette.text : palette.textMuted }]}>
                    {cur.intensityPct !== null
                      ? `${pct}%${cur.intensitySource === 'rpe_estimated' ? ' RPE' : ''} · ${cur.counted ? 'INOL ' + cur.inol.toFixed(3) : cur.cappedAt1Rm ? '—' : '< ' + settings.cutoffPct + '%'}`
                      : '—'}
                  </Text>
                </View>
                <Text style={[styles.monoSub, { color: rm && rm === best ? palette.accent : palette.textMuted }]}>
                  {rm
                    ? `${Number(rm.loadKg.toFixed(2))} kg · ${rm.rir} RIR → ${rm.effectiveReps} reps · e1RM ${rm.kg.toFixed(1)} kg`
                    : t('inol.needLoad')}
                </Text>
                {cur.intensityPct !== null && !cur.cappedAt1Rm && (
                  <>
                    <Text style={[styles.monoSub, { color: palette.text }]}>
                      {cur.intensitySource === 'load' && rm && referenceKg
                        ? `${Number(rm.loadKg.toFixed(2))} kg ÷ ${referenceKg} kg × 100 ≈ ${pct}%`
                        : `${t('inol.intensityFallback')} · ${pct}%`}
                    </Text>
                    <Text style={[styles.monoSub, { color: palette.text }]}>
                      {cur.counted
                        ? `INOL = ${set.reps} ÷ (100 − ${pct}) ≈ ${cur.inol.toFixed(3)}`
                        : `${pct}% < ${settings.cutoffPct}% → INOL = 0`}
                    </Text>
                  </>
                )}
                {cur.cappedAt1Rm && <Body>{t('inol.capNote')}</Body>}
                {cur.counted ? (
                  <View style={[styles.miniBarTrack, { backgroundColor: palette.surfaceMuted }]}>
                    <View style={[styles.miniBarFill, { width: `${barW}%`, backgroundColor: palette.accent }]} />
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>

        {!historical && (
          <>
            <View style={styles.inputsRow}>
              <View style={styles.inputCol}>
                <TextField
                  label={t('inol.dailyRmOverride')}
                  keyboardType="numeric"
                  value={draftDaily}
                  onChangeText={setDraftDaily}
                  placeholder={dailyEst.oneRmKg ? String(dailyEst.oneRmKg) : 'kg'}
                />
              </View>
              <View style={styles.inputCol}>
                <TextField
                  label={t('inol.globalRmOverride')}
                  keyboardType="numeric"
                  value={draftGlobal}
                  onChangeText={setDraftGlobal}
                  placeholder={global1Rm ? String(global1Rm) : 'kg'}
                />
              </View>
            </View>

            <ActionButton label={t('common.save')} onPress={() => void saveOverrides()} />
          </>
        )}
        <ActionButton
          secondary
          icon="stats-chart-outline"
          label={t('inol.openHub')}
          onPress={() => {
            setSheetOpen(false);
            router.push('/inol' as never);
          }}
        />
        <ActionButton secondary label={t('common.cancel')} onPress={() => setSheetOpen(false)} />
      </Sheet>
    </>
  );
}

const baseStyles = StyleSheet.create({
  stripEmbedded: {
    borderRadius: 0,
    borderWidth: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    backgroundColor: 'transparent',
  },
  strip: {
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.control,
    borderWidth: 1,
  },
  emptyStrip: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.control,
    borderWidth: 1,
  },
  emptyHint: { flex: 1, minWidth: 0, fontFamily: fonts.body, fontSize: 12 },
  pillBtn: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: radii.control, alignSelf: 'center' },
  pillText: { fontFamily: fonts.monoBold, fontSize: 11, letterSpacing: 0.4, textTransform: 'uppercase' },
  stripTop: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  innerCard: { gap: 8 },
  gaugeTrack: { width: '100%', height: 6, borderRadius: radii.control, borderWidth: 1, overflow: 'hidden', position: 'relative' },
  gaugeTrackLg: { width: '100%', height: 10, borderRadius: radii.control, borderWidth: 1, overflow: 'hidden' },
  gaugeFill: { height: '100%' },
  gaugeTick: { position: 'absolute', top: 0, bottom: 0, width: 1 },
  scaleLabels: { flexDirection: 'row', justifyContent: 'space-between' },
  previewBox: { padding: 10, borderRadius: radii.control, borderWidth: 1, gap: 4 },
  monoTitle: { fontFamily: fonts.mono, fontSize: 13, fontWeight: '700' },
  monoSub: { fontFamily: fonts.mono, fontSize: 12 },
  tinyMono: { fontFamily: fonts.mono, fontSize: 11 },
  setList: { gap: 6 },
  setRow: { gap: 4, paddingTop: 6, borderTopWidth: 1 },
  setRowTop: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 6 },
  miniBarTrack: { width: '100%', height: 4, borderRadius: 2, overflow: 'hidden' },
  miniBarFill: { height: '100%' },
  inputsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  inputCol: { flexGrow: 1, flexShrink: 1, flexBasis: 130 },
});
