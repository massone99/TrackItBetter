import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { buildClusterSet } from '../../../src/domain/clusterSet';
import {
  analyzeVbtTrack,
  formatTrackedPointLabel,
  interpretVbtSet,
  isEquipmentTrackedPoint,
  type CalibrationInput,
  type ManualRepBoundary,
  type TrackedPointSource,
  type VbtRawTrack,
  type VbtRep,
  type VbtSessionAnalysis,
} from '../../../src/domain/vbt';
import { BodyPartSelector } from '../../../src/features/vbt/components/BodyPartSelector';
import { PinpointTargetCanvas } from '../../../src/features/vbt/components/PinpointTargetCanvas';
import { RepBoundarySheet } from '../../../src/features/vbt/components/RepBoundarySheet';
import {
  PositionVelocityCurve,
  RepVelocityAndLossCharts,
  RomAndDurationChart,
} from '../../../src/features/vbt/components/VbtCharts';
import { VbtVideoOverlay } from '../../../src/features/vbt/components/VbtVideoOverlay';
import {
  applyVbtResultToSet,
  deleteVbtSession,
  deleteVbtSessionVideoOnly,
  getVbtExerciseConfig,
  getVbtSession,
  recomputeStoredVbtSession,
  saveVbtExerciseConfig,
  type StoredVbtExerciseConfig,
  type VbtSessionDetail,
} from '../../../src/features/vbt/repository';
import { shareVbtExport, shareVbtVideo } from '../../../src/features/vbt/shareVbt';
import {
  cleanVbtPreviewCache,
  formatStorageBytes,
  getVbtFileSizeBytes,
  readVbtTrackJson,
  vbtVideoExists,
} from '../../../src/features/vbt/storage';
import { extractVbtPreviewFrame, vbtVisionAvailable } from '../../../src/features/vbt/videoRunner';
import {
  ActionButton,
  Body,
  Card,
  Chip,
  IconButton,
  Label,
  MenuList,
  MenuRow,
  Metric,
  PageHeading,
  Screen,
  SectionTitle,
  SegmentedControl,
  Sheet,
  SkeletonCard,
  SkeletonList,
  SwitchRow,
  Tag,
  Text,
  TextField,
  Toast,
} from '../../../src/shared/components/ui';
import { goBack } from '../../../src/shared/navigation/goBack';
import { LIST_COMPRESSED_KEY } from '../../../src/shared/settings/preferences';
import { useBooleanPreference } from '../../../src/shared/settings/useBooleanPreference';
import { useTheme } from '../../../src/shared/theme/ThemeProvider';
import { fonts } from '../../../src/shared/theme/typography';
import { radii, spacing } from '../../../src/shared/theme/tokens';
import { useScaledStyles } from '../../../src/shared/theme/useScaledStyles';
import { pressable } from '../../../src/shared/components/pressable';
import { Unfold } from '../../../src/shared/components/Unfold';

type SessionSection = 'summary' | 'charts' | 'reps';

function buildSessionCalib(s: VbtSessionDetail, track: VbtRawTrack): CalibrationInput {
  if (
    s.pixelsPerMeter !== null &&
    s.calibrationValidity !== 'invalid' &&
    s.calibrationValidity !== 'uncalibrated'
  ) {
    return {
      mode: s.calibrationMode === 'none' ? 'two_point' : s.calibrationMode,
      frameWidth: track.width,
      frameHeight: track.height,
      p1: { xNorm: 0.2, yNorm: 0.2 },
      p2: { xNorm: 0.2, yNorm: 0.2 + s.pixelsPerMeter / Math.max(1, track.height) },
      knownLengthMm: 1000,
      plateDiameterMm: 1000,
      athleteHeightCm: 175,
      anatomicalSpanPx: Math.round(s.pixelsPerMeter * 0.525),
      anatomicalSegment: 'torso',
    };
  }
  return { mode: 'none', frameWidth: track.width, frameHeight: track.height };
}

function getManualBoundaries(s: VbtSessionDetail, track?: VbtRawTrack | null): ManualRepBoundary[] | undefined {
  if (!s.reps.some((r) => r.manualEdited)) return undefined;
  const maxAllowed = (track?.durationMs ?? s.durationMs) + 5000;
  // Guard against legacy live sessions whose rep timestamps used raw monotonic uptime.
  if (s.reps.some((r) => r.startMs > maxAllowed)) return undefined;
  return s.reps.map((r) => ({
    repIndex: r.repIndex,
    concentricStartMs: r.concentricStartMs,
    concentricEndMs: r.concentricEndMs,
    eccentricStartMs: r.eccentricStartMs,
    eccentricEndMs: r.eccentricEndMs,
    classification: r.classification,
  }));
}

export default function VbtSessionDetailScreen() {
  const styles = useScaledStyles(baseStyles);
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const { palette, largeText } = useTheme();
  const { width: windowWidth } = useWindowDimensions();
  const [barebone, toggleBarebone] = useBooleanPreference(LIST_COMPRESSED_KEY, true);

  const [session, setSession] = useState<VbtSessionDetail | null>(null);
  const [rawTrack, setRawTrack] = useState<VbtRawTrack | null>(null);
  const [config, setConfig] = useState<StoredVbtExerciseConfig | null>(null);
  const [analysis, setAnalysis] = useState<VbtSessionAnalysis | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<SessionSection>('summary');

  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [editingRep, setEditingRep] = useState<VbtRep | null>(null);
  const [actionsSheetOpen, setActionsSheetOpen] = useState(false);
  const [deleteKind, setDeleteKind] = useState<'video_only' | 'full_session' | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [includePartials, setIncludePartials] = useState(false);
  const [referenceRepIndex, setReferenceRepIndex] = useState<number | null>(null);

  // Rules sheet
  const [rulesOpen, setRulesOpen] = useState(false);
  const [draftMinRomPct, setDraftMinRomPct] = useState('85');
  const [draftLockoutDeg, setDraftLockoutDeg] = useState('155');

  // Pinpoint target sheet
  const [targetSheetOpen, setTargetSheetOpen] = useState(false);
  const [draftTargetPoint, setDraftTargetPoint] = useState<TrackedPointSource>('shoulder_midpoint');
  const [targetFrameIndex, setTargetFrameIndex] = useState(0);
  const [targetPreviewUri, setTargetPreviewUri] = useState<string | null>(null);
  const [saveTargetDefault, setSaveTargetDefault] = useState(false);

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
      const calib = buildSessionCalib(loaded, track);
      const manual = getManualBoundaries(loaded);
      const sessionCfg: StoredVbtExerciseConfig = {
        ...cfg,
        filterMethod: loaded.filterMethod,
        trackingTarget: isEquipmentTrackedPoint(loaded.trackedPoint)
          ? loaded.trackedPoint === 'visual_marker'
            ? 'marker'
            : 'equipment'
          : 'anatomical',
        preferredTrackedPoint: loaded.trackedPoint,
      };
      const computed = analyzeVbtTrack(track, calib, sessionCfg, manual);
      // Preserve stored calibrationMode metadata so CSV/JSON export never clobbers original calibration mode.
      setAnalysis({
        ...computed,
        calibration: { ...computed.calibration, mode: loaded.calibrationMode },
      });
    }
    setLoading(false);
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const videoExists = vbtVideoExists(session?.videoFileName);
  const videoSizeBytes = getVbtFileSizeBytes('video', session?.videoFileName);
  const locale = i18n.language === 'it' ? 'it-IT' : 'en-US';

  const isMetric = Boolean(
    session &&
      session.pixelsPerMeter !== null &&
      (session.calibrationValidity === 'valid_metric' || session.calibrationValidity === 'low_confidence_anatomical'),
  );

  const reps = useMemo(() => analysis?.reps ?? session?.reps ?? [], [analysis, session]);
  const lossThreshold = config?.velocityLossThresholdPct ?? 20;
  const interpretation = useMemo(
    () => (config ? interpretVbtSet(reps, config, { includePartials, isMetric }) : null),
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

  const applyReferenceRep = (repIdx: number | null) => {
    setReferenceRepIndex(repIdx);
    if (!session || !rawTrack || !config) return;
    const calib = buildSessionCalib(session, rawTrack);
    const manual = getManualBoundaries(session);
    const nextAnalysis = analyzeVbtTrack(
      rawTrack,
      calib,
      {
        ...config,
        filterMethod: session.filterMethod,
        trackingTarget: isEquipmentTrackedPoint(session.trackedPoint)
          ? session.trackedPoint === 'visual_marker'
            ? 'marker'
            : 'equipment'
          : 'anatomical',
        preferredTrackedPoint: session.trackedPoint,
      },
      manual,
      { referenceRepIndex: repIdx },
    );
    setAnalysis({ ...nextAnalysis, calibration: { ...nextAnalysis.calibration, mode: session.calibrationMode } });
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
    const recomputed = await recomputeStoredVbtSession(session.id, calib, {
      ...updatedCfg,
      filterMethod: session.filterMethod,
      preferredTrackedPoint: session.trackedPoint,
    });
    if (recomputed) setAnalysis(recomputed);
    setRulesOpen(false);
    setToast(t('vbt.savedConfig'));
    await load();
  };

  const openPinpointTargetSheet = async () => {
    if (!session || !rawTrack || rawTrack.frames.length === 0) return;
    const initialPoint: TrackedPointSource = isEquipmentTrackedPoint(session.trackedPoint)
      ? 'shoulder_midpoint'
      : session.trackedPoint;
    setDraftTargetPoint(initialPoint);
    // Find frame closest to current playback time with landmarks.
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < rawTrack.frames.length; i += 1) {
      const f = rawTrack.frames[i];
      if (f.landmarks.length < 29) continue;
      const d = Math.abs(f.timestampMs - currentTimeMs);
      if (d < bestDiff) {
        bestDiff = d;
        bestIdx = i;
      }
    }
    setTargetFrameIndex(bestIdx);
    setTargetPreviewUri(null);
    setSaveTargetDefault(false);
    setTargetSheetOpen(true);

    if (session.videoUri && videoExists && vbtVisionAvailable) {
      try {
        const prev = await extractVbtPreviewFrame(session.videoUri, Math.round(rawTrack.frames[bestIdx].timestampMs));
        cleanVbtPreviewCache(prev.uri);
        setTargetPreviewUri(prev.uri);
      } catch {
        setTargetPreviewUri(null);
      }
    }
  };

  const stepTargetFrame = async (delta: number) => {
    if (!rawTrack || rawTrack.frames.length === 0) return;
    const nextIdx = Math.max(0, Math.min(rawTrack.frames.length - 1, targetFrameIndex + delta));
    setTargetFrameIndex(nextIdx);
    if (session?.videoUri && videoExists && vbtVisionAvailable) {
      try {
        const prev = await extractVbtPreviewFrame(session.videoUri, Math.round(rawTrack.frames[nextIdx].timestampMs));
        cleanVbtPreviewCache(prev.uri);
        setTargetPreviewUri(prev.uri);
      } catch {
        // Keep previous preview image.
      }
    }
  };

  const applyPinpointTarget = async () => {
    if (!session || !rawTrack || !config) return;
    const nextCfg: StoredVbtExerciseConfig = {
      ...config,
      trackingTarget: 'anatomical',
      preferredTrackedPoint: draftTargetPoint,
      filterMethod: session.filterMethod,
    };
    if (saveTargetDefault) {
      await saveVbtExerciseConfig(session.exerciseId, nextCfg);
      setConfig(nextCfg);
    }
    const calib = buildSessionCalib(session, rawTrack);
    const manual = getManualBoundaries(session);
    const recomputed = await recomputeStoredVbtSession(session.id, calib, nextCfg, manual);
    if (recomputed) setAnalysis(recomputed);
    setTargetSheetOpen(false);
    cleanVbtPreviewCache();
    setToast(t('vbt.pinpointRecomputed'));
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
    const calib = buildSessionCalib(session, rawTrack);
    const recomputed = await recomputeStoredVbtSession(
      session.id,
      calib,
      {
        ...config,
        filterMethod: session.filterMethod,
        trackingTarget: isEquipmentTrackedPoint(session.trackedPoint)
          ? session.trackedPoint === 'visual_marker'
            ? 'marker'
            : 'equipment'
          : 'anatomical',
        preferredTrackedPoint: session.trackedPoint,
      },
      allBoundaries,
    );
    if (recomputed) setAnalysis(recomputed);
    setEditingRep(null);
    await load();
  };

  const applyToWorkoutSet = async () => {
    if (!session?.setId) return;
    const strict = interpretation?.strictRepCount ?? session.strictRepCount;
    const partial = interpretation?.partialRepCount ?? session.partialRepCount;
    const count = includePartials ? strict + partial : strict;
    const mcv =
      session.fastestMeanVelocityMs !== null
        ? `${session.fastestMeanVelocityMs.toFixed(2)} m/s`
        : `${(session.fastestMeanVelocityNorm ?? 0).toFixed(2)} /s`;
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
    await applyVbtResultToSet(
      session.setId,
      count,
      `VBT: ${t('vbt.repsSummaryShort', { count })} · ${mcv} · ${t('vbt.lossShort', { pct: Number(loss.replace('%', '')) || 0 })}`,
      clusterData,
    );
    setToast(t('vbt.appliedToSet'));
  };

  const handleShareVideo = async () => {
    setActionsSheetOpen(false);
    if (!session?.videoUri || !videoExists) {
      Alert.alert(t('vbt.sessionTitle'), t('vbt.videoMissingSkeletonOnly'));
      return;
    }
    const res = await shareVbtVideo(session.videoUri, session.exerciseName);
    if (res === 'unavailable') Alert.alert(t('vbt.sessionTitle'), t('vbt.exportUnavailable'));
  };

  const handleConfirmDelete = async () => {
    if (!session || !deleteKind) return;
    const kind = deleteKind;
    setDeleteKind(null);
    setActionsSheetOpen(false);
    if (kind === 'video_only') {
      const freed = await deleteVbtSessionVideoOnly(session.id);
      setToast(t('vbt.videoDeletedMetricsKept', { size: formatStorageBytes(freed) }));
      await load();
    } else {
      await deleteVbtSession(session.id);
      goBack();
    }
  };

  if (loading) {
    return (
      <Screen>
        <SkeletonCard lines={3} />
        <SkeletonList rows={3} />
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

  const trackingTargetForOverlay = isEquipmentTrackedPoint(session.trackedPoint)
    ? session.trackedPoint === 'visual_marker'
      ? 'marker'
      : 'equipment'
    : 'anatomical';

  return (
    <Screen overlay={<Toast message={toast} onHide={() => setToast(null)} />}>
      <PageHeading
        title={session.exerciseName}
        subtitle={`${t(`vbt.archetypes.${session.archetype}`)} · ${session.recordedAt.toLocaleDateString(locale)}`}
        action={
          <IconButton
            icon="ellipsis-vertical"
            label={t('vbt.videoActions')}
            tone="plain"
            onPress={() => setActionsSheetOpen(true)}
          />
        }
      />

      {/* Headline KPI strip — instant set overview above the replayer */}
      <Card style={styles.kpiCard}>
        <View style={[styles.kpiGrid, largeText && styles.metricStacked]}>
          <View style={[styles.kpiTile, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}>
            <Text style={[styles.kpiValue, { color: palette.text }]}>
              {String(interpretation?.strictRepCount ?? session.strictRepCount)}
            </Text>
            <Text style={[styles.kpiLabel, { color: palette.textMuted }]}>{t('vbt.strictReps')}</Text>
          </View>
          <View style={[styles.kpiTile, { backgroundColor: palette.accentSoft, borderColor: palette.accent }]}>
            <Text style={[styles.kpiValue, { color: palette.accentStrong }]}>
              {interpretation?.meanVelocityMs !== null && interpretation?.meanVelocityMs !== undefined
                ? `${interpretation.meanVelocityMs.toFixed(2)}`
                : interpretation?.meanVelocityNorm !== null && interpretation?.meanVelocityNorm !== undefined
                  ? `${interpretation.meanVelocityNorm.toFixed(2)}`
                  : '—'}
            </Text>
            <Text style={[styles.kpiLabel, { color: palette.accentStrong }]}>
              {isMetric ? 'm/s' : '/s'}
            </Text>
          </View>
          <View style={[styles.kpiTile, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}>
            <Text
              style={[
                styles.kpiValue,
                {
                  color:
                    (interpretation?.velocityLossPct ?? session.velocityLossPct ?? 0) >= lossThreshold
                      ? palette.warning
                      : palette.text,
                },
              ]}
            >
              {`${Math.round(interpretation?.velocityLossPct ?? session.velocityLossPct ?? 0)}%`}
            </Text>
            <Text style={[styles.kpiLabel, { color: palette.textMuted }]}>{t('vbt.velocityLoss')}</Text>
          </View>
        </View>
      </Card>

      {/* Upgraded Synchronized Video & Skeleton Replayer */}
      {rawTrack ? (
        <Card style={styles.cardGap}>
          <SectionTitle title={t('vbt.playbackTitle')} />
          <VbtVideoOverlay
            videoUri={session.videoUri}
            videoMissing={Boolean(session.videoFileName) && !videoExists}
            rawTrack={rawTrack}
            reps={reps}
            series={analysis?.series}
            trackedPoint={session.trackedPoint}
            trackingTarget={trackingTargetForOverlay}
            archetype={session.archetype}
            currentTimeMs={currentTimeMs}
            onTimeChange={setCurrentTimeMs}
            maxWidth={Math.max(200, windowWidth - 64)}
          />
        </Card>
      ) : null}

      {/* Compact metadata & pinpoint target bar */}
      <Card style={styles.cardGap}>
        <View style={styles.rowBetween}>
          <View style={styles.targetMetaCol}>
            <Body>
              {t('vbt.trackedPointNote', { point: formatTrackedPointLabel(session.trackedPoint, t) })}
            </Body>
          </View>
          {rawTrack && rawTrack.frames.length > 0 ? (
            <ActionButton
              compact
              secondary
              icon="scan-outline"
              label={t('vbt.pinpointButton')}
              onPress={() => void openPinpointTargetSheet()}
            />
          ) : null}
        </View>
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
          {videoExists ? (
            <Tag color={palette.accent}>
              {videoSizeBytes > 0 ? `${t('vbt.videoAttached')} · ${formatStorageBytes(videoSizeBytes)}` : t('vbt.videoAttached')}
            </Tag>
          ) : null}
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

      {/* Progressive disclosure section switcher */}
      <SegmentedControl<SessionSection>
        value={activeTab}
        onChange={setActiveTab}
        options={[
          { value: 'summary', label: t('vbt.tabSummary') },
          { value: 'charts', label: t('vbt.tabCharts') },
          { value: 'reps', label: t('vbt.tabReps', { count: reps.length }) },
        ]}
      />

      {activeTab === 'summary' ? (
        <Unfold><Card style={styles.cardGap}>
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
                    const vel =
                      c.meanVelocityMs !== null
                        ? `${c.meanVelocityMs.toFixed(2)} m/s`
                        : `${c.meanVelocityNorm.toFixed(2)} /s`;
                    return (
                      <Text key={c.clusterIndex} style={[styles.monoSub, { color: palette.textMuted }]}>
                        {t('vbt.clusterLine', {
                          index: c.clusterIndex,
                          reps: c.repIndices.join(','),
                          vel,
                          loss: Math.round(c.velocityLossPct),
                        })}
                        {c.restBeforeSec !== null
                          ? ` · ${t('vbt.clusterRestShort', { sec: Math.round(c.restBeforeSec) })}`
                          : ''}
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
        </Card></Unfold>
      ) : null}

      {activeTab === 'charts' && analysis ? (
        <Unfold><Card style={styles.cardGap}>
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
        </Card></Unfold>
      ) : null}

      {activeTab === 'reps' ? (
        <Unfold key="reps" style={styles.unfold}>
          <Card style={styles.cardGap}>
            <View style={styles.rowBetween}>
              <SectionTitle title={t('vbt.repsTitle')} />
              <View style={styles.tagRow}>
                <Chip icon="list-outline" label={t('programsList.barebone')} selected={barebone} onPress={() => toggleBarebone()} />
                {referenceRepIndex ? (
                  <ActionButton compact secondary label={t('vbt.resetRefRep')} onPress={() => applyReferenceRep(null)} />
                ) : null}
              </View>
            </View>
            {reps.map((rep) => {
              const vel =
                isMetric && rep.meanConcentricVelocityMs !== null
                  ? t('vbt.repVelocityMetric', {
                      mcv: rep.meanConcentricVelocityMs.toFixed(2),
                      peak: rep.peakConcentricVelocityMs?.toFixed(2) ?? '—',
                    })
                  : `${rep.meanConcentricVelocityNorm.toFixed(2)} /s`;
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

              // Trailing action buttons live beside (NOT nested inside) the row Pressable per DESIGN.md.
              return (
                <View
                  key={rep.repIndex}
                  style={[
                    styles.repRow,
                    { borderTopColor: palette.border, backgroundColor: isActive ? palette.surfaceMuted : 'transparent' },
                  ]}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('vbt.repRowTitle', {
                      index: rep.repIndex,
                      classification: t(`vbt.classifications.${rep.classification}`),
                    })}
                    onPress={() => setCurrentTimeMs(rep.concentricStartMs)}
                    style={pressable(styles.repInfo)}
                  >
                    <View style={styles.tagRow}>
                      <Text style={[styles.repTitle, { color: palette.text }]}>
                        {`#${rep.repIndex}${rep.clusterIndex && rep.clusterIndex > 1 ? ` · C${rep.clusterIndex}` : ''}`}
                      </Text>
                      <Tag color={statusColor}>{t(`vbt.classifications.${rep.classification}`)}</Tag>
                      {referenceRepIndex === rep.repIndex ? <Tag color={palette.accent}>{t('vbt.refRepTag')}</Tag> : null}
                    </View>
                    <Text style={[styles.monoSub, { color: palette.text }]}>{vel}</Text>
                    {!barebone ? (
                      <>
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
                      </>
                    ) : null}
                  </Pressable>
                  <View style={styles.repActions}>
                    <ActionButton compact secondary label={t('vbt.useAsRefRep')} onPress={() => applyReferenceRep(rep.repIndex)} />
                    <ActionButton compact secondary label={t('simple.edit')} onPress={() => setEditingRep(rep)} />
                  </View>
                </View>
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
        </Unfold>
      ) : null}

      <RepBoundarySheet
        rep={editingRep}
        durationMs={session.durationMs}
        onClose={() => setEditingRep(null)}
        onSave={(b) => void handleSaveBoundary(b)}
      />

      {/* Pinpoint Target Selection & Instant Recompute Sheet */}
      <Sheet
        visible={targetSheetOpen}
        onClose={() => setTargetSheetOpen(false)}
        title={t('vbt.pinpointSheetTitle')}
        body={t('vbt.pinpointSheetBody')}
      >
        {rawTrack && rawTrack.frames[targetFrameIndex] ? (
          <View style={styles.cardGap}>
            <View style={styles.frameRow}>
              <ActionButton compact secondary label="-5" disabled={targetFrameIndex <= 0} onPress={() => void stepTargetFrame(-5)} />
              <ActionButton compact secondary label="-1" disabled={targetFrameIndex <= 0} onPress={() => void stepTargetFrame(-1)} />
              <Text style={[styles.monoSub, { color: palette.textMuted }]}>
                {`${(rawTrack.frames[targetFrameIndex].timestampMs / 1000).toFixed(2)}s · ${targetFrameIndex + 1}/${rawTrack.frames.length}`}
              </Text>
              <ActionButton compact secondary label="+1" disabled={targetFrameIndex >= rawTrack.frames.length - 1} onPress={() => void stepTargetFrame(1)} />
              <ActionButton compact secondary label="+5" disabled={targetFrameIndex >= rawTrack.frames.length - 1} onPress={() => void stepTargetFrame(5)} />
            </View>
            <PinpointTargetCanvas
              frameImageUri={targetPreviewUri}
              frame={rawTrack.frames[targetFrameIndex]}
              archetype={session.archetype}
              value={draftTargetPoint}
              onChange={setDraftTargetPoint}
              maxWidth={Math.max(200, windowWidth - 72)}
            />
            <BodyPartSelector value={draftTargetPoint} onChange={setDraftTargetPoint} compact />
            <SwitchRow
              title={t('vbt.saveTargetAsDefault')}
              value={saveTargetDefault}
              onChange={setSaveTargetDefault}
            />
            <ActionButton label={t('vbt.applyPinpointTarget')} onPress={() => void applyPinpointTarget()} />
            {videoExists ? (
              <ActionButton
                secondary
                icon="refresh-outline"
                label={t('vbt.reanalyzeEquipmentRoi')}
                onPress={() => {
                  setTargetSheetOpen(false);
                  router.push({
                    pathname: '/vbt/analyze',
                    params: { reanalyzeSessionId: session.id, exerciseId: session.exerciseId },
                  } as never);
                }}
              />
            ) : null}
          </View>
        ) : null}
      </Sheet>

      {/* Rep rules sheet */}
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

      {/* Session & Video Actions Sheet */}
      <Sheet visible={actionsSheetOpen && deleteKind === null} onClose={() => setActionsSheetOpen(false)} title={session.exerciseName}>
        <MenuList>
          {rawTrack && rawTrack.frames.length > 0 ? (
            <MenuRow
              icon="scan-outline"
              label={t('vbt.pinpointSheetTitle')}
              onPress={() => {
                setActionsSheetOpen(false);
                void openPinpointTargetSheet();
              }}
            />
          ) : null}
          {videoExists ? (
            <MenuRow
              icon="refresh-outline"
              label={t('vbt.reanalyzeVideo')}
              onPress={() => {
                setActionsSheetOpen(false);
                router.push({
                  pathname: '/vbt/analyze',
                  params: { reanalyzeSessionId: session.id, exerciseId: session.exerciseId },
                } as never);
              }}
            />
          ) : null}
          {videoExists ? (
            <MenuRow icon="share-outline" label={t('vbt.shareVideo')} onPress={() => void handleShareVideo()} />
          ) : null}
          {session.videoFileName ? (
            <MenuRow icon="cut-outline" label={t('vbt.deleteVideoOnly')} onPress={() => setDeleteKind('video_only')} />
          ) : null}
          <MenuRow icon="trash-outline" label={t('vbt.deleteSession')} tone="danger" onPress={() => setDeleteKind('full_session')} />
        </MenuList>
      </Sheet>

      {/* Delete confirmation sheet */}
      <Sheet
        visible={deleteKind !== null}
        onClose={() => setDeleteKind(null)}
        title={deleteKind === 'video_only' ? t('vbt.deleteVideoOnly') : t('vbt.deleteSession')}
        body={deleteKind === 'video_only' ? t('vbt.deleteVideoOnlyConfirm') : t('vbt.deleteConfirm')}
      >
        <ActionButton
          variant="danger"
          icon="trash-outline"
          label={deleteKind === 'video_only' ? t('vbt.deleteVideoOnly') : t('vbt.deleteSession')}
          onPress={() => void handleConfirmDelete()}
        />
        <ActionButton secondary label={t('common.cancel')} onPress={() => setDeleteKind(null)} />
      </Sheet>
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  unfold: { gap: spacing.md },
  cardGap: { gap: 12 },
  kpiCard: { padding: 12 },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kpiTile: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 88,
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: radii.control,
    borderWidth: 1,
    alignItems: 'center',
    gap: 2,
  },
  kpiValue: { fontFamily: fonts.display, fontSize: 24, fontVariant: ['tabular-nums'] },
  kpiLabel: { fontFamily: fonts.mono, fontSize: 12 },
  rowBetween: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  targetMetaCol: { flexGrow: 1, flexShrink: 1, flexBasis: 160 },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  frameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 8 },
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
