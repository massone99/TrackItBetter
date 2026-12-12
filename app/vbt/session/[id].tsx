import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { buildClusterSet } from '../../../src/domain/clusterSet';
import {
  analyzeVbtTrack,
  interpretVbtSet,
  type CalibrationInput,
  type ManualRepBoundary,
  type VbtRawTrack,
  type VbtRep,
  type VbtSessionAnalysis,
} from '../../../src/domain/vbt';
import {
  PositionVelocityCurve,
  RepVelocityAndLossCharts,
  RomAndDurationChart,
} from '../../../src/features/vbt/components/VbtCharts';
import { RepBoundarySheet } from '../../../src/features/vbt/components/RepBoundarySheet';
import { VbtVideoOverlay } from '../../../src/features/vbt/components/VbtVideoOverlay';
import {
  applyVbtResultToSet,
  deleteVbtSession,
  getVbtExerciseConfig,
  getVbtSession,
  recomputeStoredVbtSession,
  saveVbtExerciseConfig,
  type StoredVbtExerciseConfig,
  type VbtSessionDetail,
} from '../../../src/features/vbt/repository';
import { shareVbtExport } from '../../../src/features/vbt/shareVbt';
import { readVbtTrackJson } from '../../../src/features/vbt/storage';
import {
  ActionButton,
  Body,
  Card,
  Chip,
  IconButton,
  Label,
  Metric,
  PageHeading,
  Screen,
  SectionTitle,
  Sheet,
  SwitchRow,
  Tag,
  Text,
  TextField,
  Toast,
} from '../../../src/shared/components/ui';
import { goBack } from '../../../src/shared/navigation/goBack';
import { useTheme } from '../../../src/shared/theme/ThemeProvider';
import { fonts } from '../../../src/shared/theme/typography';
import { useScaledStyles } from '../../../src/shared/theme/useScaledStyles';

export default function VbtSessionDetailScreen() {
  const styles = useScaledStyles(baseStyles);
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const { palette, largeText } = useTheme();
  const { width: windowWidth } = useWindowDimensions();

  const [session, setSession] = useState<VbtSessionDetail | null>(null);
  const [rawTrack, setRawTrack] = useState<VbtRawTrack | null>(null);
  const [config, setConfig] = useState<StoredVbtExerciseConfig | null>(null);
  const [analysis, setAnalysis] = useState<VbtSessionAnalysis | null>(null);
  const [loading, setLoading] = useState(true);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [editingRep, setEditingRep] = useState<VbtRep | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [includePartials, setIncludePartials] = useState(false);
  const [referenceRepIndex, setReferenceRepIndex] = useState<number | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [draftMinRomPct, setDraftMinRomPct] = useState('85');
  const [draftLockoutDeg, setDraftLockoutDeg] = useState('155');

  const load = useCallback(async () => {
    if (!id) return;
    const loaded = await getVbtSession(id);
    if (!loaded) {
      setLoading(false);
      return;
    }
    const [track, cfg] = await Promise.all([
      readVbtTrackJson(loaded.trackFileName),
      getVbtExerciseConfig(loaded.exerciseId),
    ]);
    setSession(loaded);
    setRawTrack(track);
    setConfig(cfg);
    if (track) {
      const calib: CalibrationInput =
        loaded.pixelsPerMeter !== null && loaded.calibrationValidity !== 'invalid' && loaded.calibrationValidity !== 'uncalibrated'
          ? {
              mode: 'two_point',
              frameWidth: track.width,
              frameHeight: track.height,
              p1: { xNorm: 0.2, yNorm: 0.2 },
              p2: { xNorm: 0.2, yNorm: 0.2 + loaded.pixelsPerMeter / Math.max(1, track.height) },
              knownLengthMm: 1000,
            }
          : { mode: 'none', frameWidth: track.width, frameHeight: track.height };
      const manual: ManualRepBoundary[] = loaded.reps.some((r) => r.manualEdited)
        ? loaded.reps.map((r) => ({
            repIndex: r.repIndex,
            concentricStartMs: r.concentricStartMs,
            concentricEndMs: r.concentricEndMs,
            eccentricStartMs: r.eccentricStartMs,
            eccentricEndMs: r.eccentricEndMs,
            classification: r.classification,
          }))
        : [];
      setAnalysis(analyzeVbtTrack(track, calib, { ...cfg, filterMethod: loaded.filterMethod }, manual.length ? manual : undefined));
    }
    setLoading(false);
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const isMetric = Boolean(
    session &&
      session.pixelsPerMeter !== null &&
      (session.calibrationValidity === 'valid_metric' || session.calibrationValidity === 'low_confidence_anatomical'),
  );

  const reps = useMemo(() => analysis?.reps ?? session?.reps ?? [], [analysis, session]);
  const lossThreshold = config?.velocityLossThresholdPct ?? 20;
  const interpretation = useMemo(
    () =>
      config
        ? interpretVbtSet(reps, config, { includePartials, isMetric })
        : null,
    [reps, config, includePartials, isMetric],
  );
  const fastestRep = useMemo(
    () => (interpretation?.fastestRepIndex ? reps.find((r) => r.repIndex === interpretation.fastestRepIndex) ?? null : null),
    [interpretation, reps],
  );
  const slowestRep = useMemo(
    () => (interpretation?.slowestRepIndex ? reps.find((r) => r.repIndex === interpretation.slowestRepIndex) ?? null : null),
    [interpretation, reps],
  );

  const buildSessionCalib = (s: VbtSessionDetail, track: VbtRawTrack): CalibrationInput =>
    s.pixelsPerMeter !== null && s.calibrationValidity !== 'invalid' && s.calibrationValidity !== 'uncalibrated'
      ? {
          mode: 'two_point',
          frameWidth: track.width,
          frameHeight: track.height,
          p1: { xNorm: 0.2, yNorm: 0.2 },
          p2: { xNorm: 0.2, yNorm: 0.2 + s.pixelsPerMeter / Math.max(1, track.height) },
          knownLengthMm: 1000,
        }
      : { mode: 'none', frameWidth: track.width, frameHeight: track.height };

  const applyReferenceRep = (repIdx: number | null) => {
    setReferenceRepIndex(repIdx);
    if (!session || !rawTrack || !config) return;
    const calib = buildSessionCalib(session, rawTrack);
    const nextAnalysis = analyzeVbtTrack(
      rawTrack,
      calib,
      { ...config, filterMethod: session.filterMethod },
      undefined,
      { referenceRepIndex: repIdx },
    );
    setAnalysis(nextAnalysis);
    setToast(repIdx ? t('vbt.refRepApplied', { index: repIdx }) : t('vbt.refRepReset'));
  };

  const openRulesSheet = () => {
    if (!config) return;
    setDraftMinRomPct(String(Math.round(config.minRomRatio * 100)));
    setDraftLockoutDeg(String(Math.round(config.extensionAngleDeg)));
    setRulesOpen(true);
  };

  const saveRepRules = async () => {
    if (!session || !rawTrack || !config) return;
    const minRomNum = Number(draftMinRomPct);
    const lockoutNum = Number(draftLockoutDeg);
    const updatedCfg: StoredVbtExerciseConfig = {
      ...config,
      minRomRatio: Number.isFinite(minRomNum) ? Math.max(0.4, Math.min(1, minRomNum / 100)) : config.minRomRatio,
      extensionAngleDeg: Number.isFinite(lockoutNum) ? Math.max(90, Math.min(180, lockoutNum)) : config.extensionAngleDeg,
    };
    await saveVbtExerciseConfig(session.exerciseId, updatedCfg);
    setConfig(updatedCfg);
    const calib = buildSessionCalib(session, rawTrack);
    const recomputed = await recomputeStoredVbtSession(
      session.id,
      calib,
      { ...updatedCfg, filterMethod: session.filterMethod },
    );
    if (recomputed) setAnalysis(recomputed);
    setRulesOpen(false);
    setToast(t('vbt.savedConfig'));
    await load();
  };

  const handleSaveBoundary = async (updated: ManualRepBoundary) => {
    if (!session || !rawTrack || !config) return;
    const allBoundaries: ManualRepBoundary[] = reps.map((r) =>
      r.repIndex === updated.repIndex
        ? updated
        : {
            repIndex: r.repIndex,
            concentricStartMs: r.concentricStartMs,
            concentricEndMs: r.concentricEndMs,
            eccentricStartMs: r.eccentricStartMs,
            eccentricEndMs: r.eccentricEndMs,
            classification: r.classification,
          },
    );
    const calib: CalibrationInput =
      session.pixelsPerMeter !== null && session.calibrationValidity !== 'invalid' && session.calibrationValidity !== 'uncalibrated'
        ? {
            mode: 'two_point',
            frameWidth: rawTrack.width,
            frameHeight: rawTrack.height,
            p1: { xNorm: 0.2, yNorm: 0.2 },
            p2: { xNorm: 0.2, yNorm: 0.2 + session.pixelsPerMeter / Math.max(1, rawTrack.height) },
            knownLengthMm: 1000,
          }
        : { mode: 'none', frameWidth: rawTrack.width, frameHeight: rawTrack.height };

    const recomputed = await recomputeStoredVbtSession(session.id, calib, { ...config, filterMethod: session.filterMethod }, allBoundaries);
    if (recomputed) setAnalysis(recomputed);
    setEditingRep(null);
    await load();
  };

  const applyToWorkoutSet = async () => {
    if (!session?.setId) return;
    const count = session.strictRepCount + session.partialRepCount;
    const mcv =
      session.fastestMeanVelocityMs !== null
        ? `${session.fastestMeanVelocityMs.toFixed(2)} m/s`
        : `${(session.fastestMeanVelocityNorm ?? 0).toFixed(2)} norm/s`;
    const loss = session.velocityLossPct !== null ? `${Math.round(session.velocityLossPct)}%` : '0%';
    let clusterData = undefined;
    if (interpretation && interpretation.clusters.length > 1) {
      const restVals = interpretation.clusters.map((c) => c.restBeforeSec).filter((v): v is number => v !== null && v > 0);
      const avgRest = restVals.length ? Math.round(restVals.reduce((a, b) => a + b, 0) / restVals.length) : 10;
      const now = Date.now();
      clusterData = {
        ...buildClusterSet({ miniSets: interpretation.clusters.map((c) => c.repIndices.length), intraRestSec: avgRest }, 'reps'),
        miniSets: interpretation.clusters.map((c) => ({
          targetReps: c.repIndices.length,
          reps: c.repIndices.length,
          completedAtMs: now,
        })),
      };
    }
    await applyVbtResultToSet(session.setId, count, `VBT: ${count} reps · ${mcv} · ${loss} loss`, clusterData);
    setToast(t('vbt.appliedToSet'));
  };

  if (loading) {
    return (
      <Screen>
        <ActivityIndicator color={palette.accentStrong} />
      </Screen>
    );
  }
  if (!session) {
    return (
      <Screen>
        <PageHeading title={t('vbt.sessionTitle')} />
        <ActionButton secondary label={t('common.back')} onPress={() => goBack()} />
      </Screen>
    );
  }

  return (
    <Screen overlay={<Toast message={toast} onHide={() => setToast(null)} />}>
      <PageHeading
        title={session.exerciseName}
        subtitle={`${t(`vbt.archetypes.${session.archetype}`)} · ${session.recordedAt.toLocaleDateString()}`}
        action={<IconButton icon="trash-outline" label={t('vbt.deleteSession')} tone="plain" onPress={() => setDeleteOpen(true)} />}
      />

      <Card style={styles.cardGap}>
        <Body>{t('vbt.trackedPointNote', { point: t(`vbt.trackedPoints.${session.trackedPoint}`) })}</Body>
        <View style={styles.tagRow}>
          <Tag color={isMetric ? palette.success : palette.record}>
            {session.calibrationValidity === 'valid_metric'
              ? t('vbt.calibValidMetric', { pxPerM: Math.round(session.pixelsPerMeter ?? 0) })
              : session.calibrationValidity === 'low_confidence_anatomical'
                ? t('vbt.calibLowConfAnatomical', { pxPerM: Math.round(session.pixelsPerMeter ?? 0) })
                : t('vbt.calibUncalibrated')}
          </Tag>
          <Tag>{t('vbt.qualityScore', { score: session.qualityScore, fps: Math.round(session.fpsMeasured) })}</Tag>
          <Tag>{session.isVariableFrameRate ? t('vbt.vfrTag') : t('vbt.cfrTag')}</Tag>
        </View>
        {session.qualityFlags.length > 0 ? (
          <View style={styles.flagsList}>
            {session.qualityFlags.map((flag) => (
              <Text key={flag} style={[styles.flagText, { color: palette.warning }]}>
                {`• ${t(`vbt.flags.${flag}`)}`}
              </Text>
            ))}
          </View>
        ) : null}
      </Card>

      {rawTrack ? (
        <Card style={styles.cardGap}>
          <SectionTitle title={t('vbt.playbackTitle')} />
          <VbtVideoOverlay
            videoUri={session.videoUri}
            rawTrack={rawTrack}
            reps={reps}
            currentTimeMs={currentTimeMs}
            onTimeChange={setCurrentTimeMs}
            maxWidth={Math.max(200, windowWidth - 64)}
          />
        </Card>
      ) : null}

      <Card style={styles.cardGap}>
        <View style={styles.rowBetween}>
          <SectionTitle title={t('vbt.summaryTitle')} />
          <ActionButton compact secondary label={t('vbt.repRulesButton')} onPress={openRulesSheet} />
        </View>
        <View style={[styles.metricRow, largeText && styles.metricStacked]}>
          <Metric label={t('vbt.strictReps')} value={interpretation?.strictRepCount ?? session.strictRepCount} />
          <Metric label={t('vbt.partialReps')} value={interpretation?.partialRepCount ?? session.partialRepCount} />
          <Metric
            label={t('vbt.meanMcv')}
            value={
              interpretation?.meanVelocityMs !== null && interpretation?.meanVelocityMs !== undefined
                ? `${interpretation.meanVelocityMs.toFixed(2)} m/s`
                : interpretation?.meanVelocityNorm !== null && interpretation?.meanVelocityNorm !== undefined
                  ? `${interpretation.meanVelocityNorm.toFixed(2)} /s`
                  : '—'
            }
          />
          <Metric
            label={t('vbt.velocityLoss')}
            value={`${Math.round(interpretation?.velocityLossPct ?? session.velocityLossPct ?? 0)}%`}
          />
        </View>
        {interpretation ? (
          <View style={styles.interpBox}>
            <View style={styles.tagRow}>
              <Tag color={interpretation.effortZone === 'high_fatigue' ? palette.warning : palette.accent}>
                {t(`vbt.effortZones.${interpretation.effortZone}`)}
              </Tag>
              {interpretation.minRomPct !== null && interpretation.maxRomPct !== null ? (
                <Tag>{`ROM ${interpretation.minRomPct}–${interpretation.maxRomPct}%`}</Tag>
              ) : null}
            </View>
            {interpretation.insightKeys.map((k) => (
              <Body key={k}>{`• ${t(`vbt.insights.${k}`)}`}</Body>
            ))}
            {interpretation.clusters.length > 1 ? (
              <View style={styles.clusterWrap}>
                <Label>{t('vbt.clusterBreakdownTitle')}</Label>
                {interpretation.clusters.map((c) => {
                  const vel = c.meanVelocityMs !== null
                    ? `${c.meanVelocityMs.toFixed(2)} m/s`
                    : `${c.meanVelocityNorm.toFixed(2)} /s`;
                  return (
                    <Text key={c.clusterIndex} style={[styles.monoSub, { color: palette.textMuted }]}>
                      {`C${c.clusterIndex} (Reps ${c.repIndices.join(',')}): ${vel} · -${Math.round(c.velocityLossPct)}%${c.restBeforeSec !== null ? ` · ${Math.round(c.restBeforeSec)}s rest` : ''}`}
                    </Text>
                  );
                })}
              </View>
            ) : null}
            {interpretation.partialRepCount > 0 ? (
              <SwitchRow
                title={t('vbt.includePartialsToggle')}
                value={includePartials}
                onChange={setIncludePartials}
              />
            ) : null}
          </View>
        ) : null}
        {fastestRep && slowestRep ? (
          <Body>
            {`${t('vbt.fastestRep', { index: fastestRep.repIndex })} · ${t('vbt.slowestRep', { index: slowestRep.repIndex })}`}
          </Body>
        ) : null}
        {session.setId ? (
          <ActionButton icon="checkmark-done" label={t('vbt.applyToSet')} onPress={() => void applyToWorkoutSet()} />
        ) : null}
      </Card>

      {analysis ? (
        <Card style={styles.cardGap}>
          <SectionTitle title={t('vbt.chartsTitle')} />
          <PositionVelocityCurve
            series={analysis.series}
            isMetric={isMetric}
            currentTimeMs={currentTimeMs}
            onSelectTime={setCurrentTimeMs}
          />
          <RepVelocityAndLossCharts
            reps={reps}
            isMetric={isMetric}
            lossThresholdPct={lossThreshold}
            fastestRepIndex={analysis.fastestRepIndex}
            slowestRepIndex={analysis.slowestRepIndex}
            onSelectRep={(r) => setCurrentTimeMs(r.concentricStartMs)}
          />
          <RomAndDurationChart reps={reps} isMetric={isMetric} />
        </Card>
      ) : null}

      <Card style={styles.cardGap}>
        <View style={styles.rowBetween}>
          <SectionTitle title={t('vbt.repsTitle')} />
          {referenceRepIndex ? (
            <ActionButton compact secondary label={t('vbt.resetRefRep')} onPress={() => applyReferenceRep(null)} />
          ) : null}
        </View>
        {reps.map((rep) => {
          const vel =
            isMetric && rep.meanConcentricVelocityMs !== null
              ? `${rep.meanConcentricVelocityMs.toFixed(2)} m/s (peak ${rep.peakConcentricVelocityMs?.toFixed(2) ?? '—'})`
              : `${rep.meanConcentricVelocityNorm.toFixed(2)} norm/s`;
          const romCm = isMetric && rep.verticalDisplacementM !== null ? `${(rep.verticalDisplacementM * 100).toFixed(0)} cm` : null;
          const romPct = rep.romPctOfReference ?? Math.round(rep.romNormalized * 100);
          const romLabel = romCm ? `${romCm} (${romPct}%)` : `${romPct}%`;
          const isActive = currentTimeMs >= rep.startMs && currentTimeMs <= rep.endMs;
          const statusColor =
            rep.classification === 'strict_full_rom'
              ? palette.success
              : rep.classification === 'partial_rom'
                ? palette.warning
                : palette.record;

          return (
            <Pressable
              key={rep.repIndex}
              accessibilityRole="button"
              accessibilityLabel={t('vbt.repRowTitle', { index: rep.repIndex, classification: t(`vbt.classifications.${rep.classification}`) })}
              onPress={() => setCurrentTimeMs(rep.concentricStartMs)}
              style={[
                styles.repRow,
                { borderTopColor: palette.border, backgroundColor: isActive ? palette.surfaceMuted : 'transparent' },
              ]}
            >
              <View style={styles.repInfo}>
                <View style={styles.tagRow}>
                  <Text style={[styles.repTitle, { color: palette.text }]}>
                    {`#${rep.repIndex}${rep.clusterIndex && rep.clusterIndex > 1 ? ` · C${rep.clusterIndex}` : ''}`}
                  </Text>
                  <Tag color={statusColor}>{t(`vbt.classifications.${rep.classification}`)}</Tag>
                  {referenceRepIndex === rep.repIndex ? <Tag color={palette.accent}>{t('vbt.refRepTag')}</Tag> : null}
                </View>
                <Text style={[styles.monoSub, { color: palette.text }]}>{vel}</Text>
                <Text style={[styles.monoSub, { color: palette.textMuted }]}>
                  {`ROM ${romLabel} · ${rep.concentricDurationSec.toFixed(2)}s/${rep.eccentricDurationSec.toFixed(2)}s · -${Math.round(rep.velocityLossPct)}%`}
                </Text>
                {rep.partialReasons && rep.partialReasons.length > 0 ? (
                  <Text style={[styles.flagText, { color: palette.warning }]}>
                    {rep.partialReasons.map((reason) => t(`vbt.partialReasons.${reason}`)).join(' · ')}
                  </Text>
                ) : null}
                {rep.jointMetrics.chinOverBarConfirmed !== undefined && rep.jointMetrics.chinOverBarConfirmed !== null ? (
                  <Body>{t(rep.jointMetrics.chinOverBarConfirmed ? 'vbt.chinOverBarYes' : 'vbt.chinOverBarNo')}</Body>
                ) : rep.qualityFlags.includes('chin_clearance_uncertain') ? (
                  <Body>{t('vbt.chinOverBarUncertain')}</Body>
                ) : null}
              </View>
              <View style={styles.repActions}>
                <ActionButton
                  compact
                  secondary
                  label={t('vbt.useAsRefRep')}
                  onPress={() => applyReferenceRep(rep.repIndex)}
                />
                <ActionButton compact secondary label={t('simple.edit')} onPress={() => setEditingRep(rep)} />
              </View>
            </Pressable>
          );
        })}
      </Card>

      <Card style={styles.cardGap}>
        <View style={styles.btnRow}>
          {analysis ? (
            <>
              <ActionButton
                compact
                secondary
                icon="download-outline"
                label={t('vbt.exportCsv')}
                onPress={() =>
                  void shareVbtExport('csv', analysis, {
                    exerciseName: session.exerciseName,
                    recordedAt: session.recordedAt,
                    netLoadKg: session.netLoadKg,
                  })
                }
              />
              <ActionButton
                compact
                secondary
                icon="document-text-outline"
                label={t('vbt.exportJson')}
                onPress={() =>
                  void shareVbtExport('json', analysis, {
                    exerciseName: session.exerciseName,
                    recordedAt: session.recordedAt,
                    netLoadKg: session.netLoadKg,
                  })
                }
              />
            </>
          ) : null}
          <ActionButton
            compact
            secondary
            icon="stats-chart-outline"
            label={t('vbt.historyAction')}
            onPress={() => router.push({ pathname: '/vbt/exercise/[exerciseId]', params: { exerciseId: session.exerciseId } } as never)}
          />
        </View>
      </Card>

      <RepBoundarySheet
        rep={editingRep}
        durationMs={session.durationMs}
        onClose={() => setEditingRep(null)}
        onSave={(b) => void handleSaveBoundary(b)}
      />

      <Sheet visible={rulesOpen} onClose={() => setRulesOpen(false)} title={t('vbt.repRulesTitle')} body={t('vbt.repRulesBody')}>
        <Label>{t('vbt.configMinRom')}</Label>
        <View style={styles.tagRow}>
          {(['75', '85', '90', '95'] as const).map((pct) => (
            <Chip key={pct} label={`${pct}%`} selected={draftMinRomPct === pct} onPress={() => setDraftMinRomPct(pct)} />
          ))}
        </View>
        <TextField label={t('vbt.configMinRom')} keyboardType="numeric" value={draftMinRomPct} onChangeText={setDraftMinRomPct} />
        <TextField label={t('vbt.configLockoutDeg')} keyboardType="numeric" value={draftLockoutDeg} onChangeText={setDraftLockoutDeg} />
        <ActionButton label={t('vbt.recompute')} onPress={() => void saveRepRules()} />
        <ActionButton secondary label={t('common.cancel')} onPress={() => setRulesOpen(false)} />
      </Sheet>

      <Sheet visible={deleteOpen} onClose={() => setDeleteOpen(false)} title={t('vbt.deleteSession')} body={t('vbt.deleteConfirm')}>
        <ActionButton
          variant="danger"
          icon="trash-outline"
          label={t('vbt.deleteSession')}
          onPress={() => {
            setDeleteOpen(false);
            void deleteVbtSession(session.id).then(() => goBack());
          }}
        />
        <ActionButton secondary label={t('common.cancel')} onPress={() => setDeleteOpen(false)} />
      </Sheet>
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  cardGap: { gap: 12 },
  rowBetween: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  interpBox: { gap: 8 },
  clusterWrap: { gap: 4 },
  flagsList: { gap: 4 },
  flagText: { fontSize: 13 },
  metricRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  metricStacked: { flexDirection: 'column' },
  repRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 10, paddingHorizontal: 4, borderTopWidth: 1 },
  repInfo: { flexGrow: 1, flexShrink: 1, flexBasis: 180, gap: 4 },
  repActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  repTitle: { fontSize: 14, fontWeight: '700' },
  monoSub: { fontFamily: fonts.mono, fontSize: 12 },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
