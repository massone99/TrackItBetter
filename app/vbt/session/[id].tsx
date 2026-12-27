import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { buildClusterSet } from '../../../src/domain/clusterSet';
import {
  ANATOMICAL_HEIGHT_RATIOS,
  analyzeVbtTrack,
  formatTrackedPointLabel,
  interpretVbtSet,
  isEquipmentTrackedPoint,
  normalizeVbtRawTrackTimestamps,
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
import { VbtVideoOverlay, type VbtVideoOverlayController } from '../../../src/features/vbt/components/VbtVideoOverlay';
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
      anatomicalSpanPx: s.pixelsPerMeter * 1.75 * ANATOMICAL_HEIGHT_RATIOS.torso,
      anatomicalSegment: 'torso',
    };
  }
  return { mode: 'none', frameWidth: track.width, frameHeight: track.height };
}

const MIN_TRIM_SPAN_MS = 300;
const TRIM_NUDGE_MS = 500;

function buildSessionConfig(s: VbtSessionDetail, cfg: StoredVbtExerciseConfig): StoredVbtExerciseConfig {
  return {
    ...cfg,
    filterMethod: s.filterMethod,
    trackingTarget: isEquipmentTrackedPoint(s.trackedPoint)
      ? s.trackedPoint === 'visual_marker'
        ? 'marker'
        : 'equipment'
      : 'anatomical',
    preferredTrackedPoint: s.trackedPoint,
  };
}

function getManualBoundaries(s: VbtSessionDetail, track?: VbtRawTrack | null): ManualRepBoundary[] | undefined {
  if (!s.reps.some((r) => r.manualEdited || r.excluded)) return undefined;
  const maxAllowed = (track?.durationMs ?? s.durationMs) + 5000;
  // Guard against legacy live sessions whose rep timestamps used raw monotonic uptime.
  if (s.reps.some((r) => r.startMs > maxAllowed)) return undefined;
  return s.reps.map((r) => ({
    repIndex: r.repIndex,
    concentricStartMs: r.concentricStartMs,
    concentricEndMs: r.concentricEndMs,
    eccentricStartMs: r.eccentricStartMs,
    eccentricEndMs: r.eccentricEndMs,
    classification: r.manualEdited || r.classification === 'failed' ? r.classification : undefined,
    manualEdited: r.manualEdited,
    excluded: r.excluded,
  }));
}

function toManualBoundaries(reps: readonly VbtRep[]): ManualRepBoundary[] | undefined {
  if (!reps.some((r) => r.manualEdited || r.excluded)) return undefined;
  return reps.map((r) => ({
    repIndex: r.repIndex,
    concentricStartMs: r.concentricStartMs,
    concentricEndMs: r.concentricEndMs,
    eccentricStartMs: r.eccentricStartMs,
    eccentricEndMs: r.eccentricEndMs,
    classification: r.manualEdited || r.classification === 'failed' ? r.classification : undefined,
    manualEdited: r.manualEdited,
    excluded: r.excluded,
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
  const [undoExcludeIndex, setUndoExcludeIndex] = useState<number | null>(null);
  const [includePartials, setIncludePartials] = useState(false);
  const [referenceRepIndex, setReferenceRepIndex] = useState<number | null>(null);

  // Sequence trim panel
  const [trimOpen, setTrimOpen] = useState(false);
  const [draftTrimStartMs, setDraftTrimStartMs] = useState(0);
  const [draftTrimEndMs, setDraftTrimEndMs] = useState(0);
  const [recomputing, setRecomputing] = useState(false);
  const busyRef = useRef(false);
  /** The player is in full screen: it shows the messages, over a page that must not repeat them. */
  const [playerExpanded, setPlayerExpanded] = useState(false);
  const overlayControllerRef = useRef<VbtVideoOverlayController | null>(null);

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
    const [rawLoadedTrack, cfg] = await Promise.all([
      readVbtTrackJson(loaded.trackFileName),
      getVbtExerciseConfig(loaded.exerciseId),
    ]);
    const track = rawLoadedTrack ? normalizeVbtRawTrackTimestamps(rawLoadedTrack) : null;
    setSession(loaded);
    setRawTrack(track);
    setConfig(cfg);
    if (track) {
      const calib = buildSessionCalib(loaded, track);
      const manual = getManualBoundaries(loaded, track);
      const sessionCfg = buildSessionConfig(loaded, cfg);
      const computed = analyzeVbtTrack(track, calib, sessionCfg, manual, {
        trimStartMs: loaded.trimStartMs,
        trimEndMs: loaded.trimEndMs,
      });
      // Preserve stored calibrationMode metadata so CSV/JSON export never clobbers original calibration mode.
      setAnalysis({
        ...computed,
        calibration: { ...computed.calibration, mode: loaded.calibrationMode },
      });
    }
    setLoading(false);
  }, [id]);

  const refreshSessionMeta = useCallback(async (sessionId: string) => {
    const fresh = await getVbtSession(sessionId);
    if (fresh) setSession(fresh);
  }, []);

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
  const activeReps = useMemo(() => reps.filter((r) => !r.excluded), [reps]);
  const excludedCount = reps.length - activeReps.length;
  const trackDurationMs = Math.max(1, rawTrack?.durationMs ?? session?.durationMs ?? 1);
  const effectiveMinTrimSpanMs = Math.min(MIN_TRIM_SPAN_MS, trackDurationMs);
  const isTrimmed = Boolean(session && (session.trimStartMs !== null || session.trimEndMs !== null));
  const hasRepEditsOrExclusions = useMemo(() => reps.some((r) => r.manualEdited || r.excluded), [reps]);
  const lossThreshold = config?.velocityLossThresholdPct ?? 20;
  const interpretation = useMemo(
    () => (config ? interpretVbtSet(reps, config, { includePartials, isMetric }) : null),
    [reps, config, includePartials, isMetric],
  );
  const displayVelocityLossPct = interpretation
    ? interpretation.velocityLossPct
    : excludedCount > 0
      ? null
      : (session?.velocityLossPct ?? null);
  const applyCount = useMemo(() => {
    const strict = interpretation?.strictRepCount ?? session?.strictRepCount ?? 0;
    const partial = interpretation?.partialRepCount ?? session?.partialRepCount ?? 0;
    return includePartials ? strict + partial : strict;
  }, [interpretation, session, includePartials]);
  const fastestRep = useMemo(
    () => (interpretation?.fastestRepIndex ? activeReps.find((r) => r.repIndex === interpretation.fastestRepIndex) ?? null : null),
    [interpretation, activeReps],
  );
  const slowestRep = useMemo(
    () => (interpretation?.slowestRepIndex ? activeReps.find((r) => r.repIndex === interpretation.slowestRepIndex) ?? null : null),
    [interpretation, activeReps],
  );

  const openTrimPanel = () => {
    if (!session) return;
    setDraftTrimStartMs(session.trimStartMs ?? 0);
    setDraftTrimEndMs(session.trimEndMs ?? trackDurationMs);
    setTrimOpen(true);
  };

  const hideToast = () => {
    setToast(null);
    setUndoExcludeIndex(null);
  };

  /** Saves a trim (null and null: the full recording) and says whether it was saved. */
  const applyTrim = async (startMs: number | null, endMs: number | null): Promise<boolean> => {
    if (!session || !rawTrack || !config || busyRef.current) return false;
    const isFullRange =
      startMs === null && endMs === null
        ? true
        : (startMs ?? 0) <= 50 && (endMs ?? trackDurationMs) >= trackDurationMs - 50;
    const normStart = isFullRange ? null : Math.max(0, Math.round(startMs ?? 0));
    const normEnd = isFullRange ? null : Math.min(trackDurationMs, Math.round(endMs ?? trackDurationMs));
    if (normStart !== null && normEnd !== null) {
      if (normEnd - normStart < effectiveMinTrimSpanMs) {
        setUndoExcludeIndex(null);
        setToast(t('vbt.trimTooShort'));
        return false;
      }
      const framesInWindow = rawTrack.frames.filter(
        (f) => f.timestampMs >= normStart && f.timestampMs <= normEnd,
      ).length;
      if (framesInWindow < 2) {
        setUndoExcludeIndex(null);
        setToast(t('vbt.trimTooShort'));
        return false;
      }
    }
    busyRef.current = true;
    setRecomputing(true);
    try {
      const calib = buildSessionCalib(session, rawTrack);
      const recomputed = await recomputeStoredVbtSession(
        session.id,
        calib,
        buildSessionConfig(session, config),
        undefined,
        { trimStartMs: normStart, trimEndMs: normEnd },
      );
      if (!recomputed) throw new Error('VBT session or track missing');
      setAnalysis({ ...recomputed, calibration: { ...recomputed.calibration, mode: session.calibrationMode } });
      // The next recalculation reads the trim from here, also if reading the session back fails.
      setSession((current) => (current ? { ...current, trimStartMs: normStart, trimEndMs: normEnd } : current));
      setReferenceRepIndex(null);
      setUndoExcludeIndex(null);
      setTrimOpen(false);
      const liveMs = overlayControllerRef.current?.getTimeMs() ?? currentTimeMs;
      if (normStart !== null && liveMs < normStart) {
        overlayControllerRef.current?.seekAndPause(normStart);
        setCurrentTimeMs(normStart);
      } else if (normEnd !== null && liveMs > normEnd) {
        overlayControllerRef.current?.seekAndPause(normEnd);
        setCurrentTimeMs(normEnd);
      }
      await refreshSessionMeta(session.id).catch(() => undefined);
      setToast(isFullRange ? t('vbt.trimResetDone') : t('vbt.trimApplied'));
      return true;
    } catch {
      setUndoExcludeIndex(null);
      setToast(t('vbt.changeNotSaved'));
      return false;
    } finally {
      busyRef.current = false;
      setRecomputing(false);
    }
  };

  const toggleRepExcluded = async (repIndex: number, nextExcluded: boolean) => {
    if (!session || !rawTrack || !config || busyRef.current) return;
    busyRef.current = true;
    setRecomputing(true);
    try {
      const nextReps = reps.map((r) => (r.repIndex === repIndex ? { ...r, excluded: nextExcluded } : r));
      const nextRef = nextExcluded && referenceRepIndex === repIndex ? null : referenceRepIndex;
      const boundaries = toManualBoundaries(nextReps);
      const calib = buildSessionCalib(session, rawTrack);
      const recomputed = await recomputeStoredVbtSession(
        session.id,
        calib,
        buildSessionConfig(session, config),
        boundaries,
        {
          trimStartMs: session.trimStartMs,
          trimEndMs: session.trimEndMs,
          referenceRepIndex: nextRef,
        },
      );
      if (!recomputed) throw new Error('VBT session or track missing');
      setAnalysis({ ...recomputed, calibration: { ...recomputed.calibration, mode: session.calibrationMode } });
      setReferenceRepIndex(nextRef);
      // The message comes last: its Undo would do nothing while this change is still running.
      await refreshSessionMeta(session.id).catch(() => undefined);
      setUndoExcludeIndex(nextExcluded ? repIndex : null);
      setToast(
        nextExcluded
          ? t('vbt.repExcludedToast', { index: repIndex })
          : t('vbt.repRestoredToast', { index: repIndex }),
      );
    } catch {
      setUndoExcludeIndex(null);
      setToast(t('vbt.changeNotSaved'));
    } finally {
      busyRef.current = false;
      setRecomputing(false);
    }
  };

  const restoreAllExcluded = async () => {
    if (!session || !rawTrack || !config || busyRef.current) return;
    busyRef.current = true;
    setRecomputing(true);
    try {
      const nextReps = reps.map((r) => ({ ...r, excluded: false }));
      const boundaries = toManualBoundaries(nextReps);
      const calib = buildSessionCalib(session, rawTrack);
      const recomputed = await recomputeStoredVbtSession(
        session.id,
        calib,
        buildSessionConfig(session, config),
        boundaries,
        {
          trimStartMs: session.trimStartMs,
          trimEndMs: session.trimEndMs,
          referenceRepIndex,
        },
      );
      if (recomputed) {
        setAnalysis({ ...recomputed, calibration: { ...recomputed.calibration, mode: session.calibrationMode } });
      }
      setUndoExcludeIndex(null);
      setToast(t('vbt.allRepsRestoredToast'));
      await refreshSessionMeta(session.id);
    } finally {
      busyRef.current = false;
      setRecomputing(false);
    }
  };

  const applyReferenceRep = (repIdx: number | null) => {
    setReferenceRepIndex(repIdx);
    if (!session || !rawTrack || !config) return;
    const calib = buildSessionCalib(session, rawTrack);
    const manual = toManualBoundaries(reps);
    const nextAnalysis = analyzeVbtTrack(
      rawTrack,
      calib,
      buildSessionConfig(session, config),
      manual,
      {
        referenceRepIndex: repIdx,
        trimStartMs: session.trimStartMs,
        trimEndMs: session.trimEndMs,
      },
    );
    setAnalysis({ ...nextAnalysis, calibration: { ...nextAnalysis.calibration, mode: session.calibrationMode } });
    setUndoExcludeIndex(null);
    setToast(repIdx ? t('vbt.refRepApplied', { index: repIdx }) : t('vbt.refRepReset'));
  };

  const openRulesSheet = () => {
    if (!config) return;
    setDraftMinRomPct(String(Math.round(config.minRomRatio * 100)));
    setDraftLockoutDeg(String(Math.round(config.extensionAngleDeg)));
    setRulesOpen(true);
  };

  const saveRepRules = async () => {
    if (!session || !rawTrack || !config || busyRef.current) return;
    busyRef.current = true;
    setRecomputing(true);
    try {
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
      const manual = toManualBoundaries(reps);
      const recomputed = await recomputeStoredVbtSession(
        session.id,
        calib,
        buildSessionConfig(session, updatedCfg),
        manual,
        { trimStartMs: session.trimStartMs, trimEndMs: session.trimEndMs, referenceRepIndex },
      );
      if (recomputed) setAnalysis({ ...recomputed, calibration: { ...recomputed.calibration, mode: session.calibrationMode } });
      setRulesOpen(false);
      setUndoExcludeIndex(null);
      setToast(t('vbt.savedConfig'));
      await refreshSessionMeta(session.id);
    } finally {
      busyRef.current = false;
      setRecomputing(false);
    }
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
    if (!session || !rawTrack || !config || busyRef.current) return;
    busyRef.current = true;
    setRecomputing(true);
    try {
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
      const manual = toManualBoundaries(reps);
      const recomputed = await recomputeStoredVbtSession(
        session.id,
        calib,
        nextCfg,
        manual,
        { trimStartMs: session.trimStartMs, trimEndMs: session.trimEndMs, referenceRepIndex },
      );
      if (recomputed) setAnalysis({ ...recomputed, calibration: { ...recomputed.calibration, mode: session.calibrationMode } });
      setTargetSheetOpen(false);
      cleanVbtPreviewCache();
      setUndoExcludeIndex(null);
      setToast(t('vbt.pinpointRecomputed'));
      await refreshSessionMeta(session.id);
    } finally {
      busyRef.current = false;
      setRecomputing(false);
    }
  };

  const handleSaveBoundary = async (updated: ManualRepBoundary) => {
    if (!session || !rawTrack || !config || busyRef.current) return;
    busyRef.current = true;
    setRecomputing(true);
    try {
      const nextRef = updated.excluded && referenceRepIndex === updated.repIndex ? null : referenceRepIndex;
      if (nextRef !== referenceRepIndex) setReferenceRepIndex(nextRef);
      const allBoundaries: ManualRepBoundary[] = reps.map((r) =>
        r.repIndex === updated.repIndex
          ? updated
          : {
              repIndex: r.repIndex,
              concentricStartMs: r.concentricStartMs,
              concentricEndMs: r.concentricEndMs,
              eccentricStartMs: r.eccentricStartMs,
              eccentricEndMs: r.eccentricEndMs,
              classification: r.manualEdited || r.classification === 'failed' ? r.classification : undefined,
              manualEdited: r.manualEdited,
              excluded: r.excluded,
            },
      );
      const effectiveBoundaries = allBoundaries.some((b) => b.manualEdited || b.excluded) ? allBoundaries : undefined;
      const calib = buildSessionCalib(session, rawTrack);
      const recomputed = await recomputeStoredVbtSession(
        session.id,
        calib,
        buildSessionConfig(session, config),
        effectiveBoundaries,
        { trimStartMs: session.trimStartMs, trimEndMs: session.trimEndMs, referenceRepIndex: nextRef },
      );
      if (recomputed) setAnalysis({ ...recomputed, calibration: { ...recomputed.calibration, mode: session.calibrationMode } });
      setEditingRep(null);
      setUndoExcludeIndex(null);
      await refreshSessionMeta(session.id);
    } finally {
      busyRef.current = false;
      setRecomputing(false);
    }
  };

  const applyToWorkoutSet = async () => {
    if (!session?.setId || applyCount <= 0) return;
    const fastMs = analysis?.fastestMeanVelocityMs ?? session.fastestMeanVelocityMs;
    const fastNorm = analysis?.fastestMeanVelocityNorm ?? session.fastestMeanVelocityNorm;
    const mcv =
      fastMs !== null
        ? `${fastMs.toFixed(2)} m/s`
        : fastNorm !== null
          ? `${fastNorm.toFixed(2)} /s`
          : null;
    const lossVal = displayVelocityLossPct !== null ? Math.round(displayVelocityLossPct) : null;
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
    const noteParts = [
      `VBT: ${t('vbt.repsSummaryShort', { count: applyCount })}`,
      mcv,
      lossVal !== null ? t('vbt.lossShort', { pct: lossVal }) : null,
    ].filter(Boolean);
    await applyVbtResultToSet(
      session.setId,
      applyCount,
      noteParts.join(' · '),
      clusterData,
    );
    setUndoExcludeIndex(null);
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

  // No Undo while another change is being saved: it would be ignored.
  const canUndo = undoExcludeIndex !== null && !recomputing;
  const undoLabel = canUndo ? t('dailyGoals.undo') : undefined;
  const undoExclude = canUndo ? () => void toggleRepExcluded(undoExcludeIndex, false) : undefined;
  // Full screen has its own trim bar: the page's unsaved start and end stay on the page.
  const trimDraftShown = trimOpen && !playerExpanded;

  return (
    <Screen
      overlay={<Toast message={playerExpanded ? null : toast} actionLabel={undoLabel} onAction={undoExclude} onHide={hideToast} />}
    >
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
                    displayVelocityLossPct !== null && displayVelocityLossPct >= lossThreshold
                      ? palette.warning
                      : palette.text,
                },
              ]}
            >
              {displayVelocityLossPct !== null ? `${Math.round(displayVelocityLossPct)}%` : '—'}
            </Text>
            <Text style={[styles.kpiLabel, { color: palette.textMuted }]}>{t('vbt.velocityLoss')}</Text>
          </View>
        </View>
      </Card>

      {/* Upgraded Synchronized Video & Skeleton Replayer + Non-destructive Sequence Trim */}
      {rawTrack ? (
        <Card style={styles.cardGap}>
          <View style={styles.rowBetween}>
            <SectionTitle title={t('vbt.playbackTitle')} />
            {rawTrack.frames.length >= 2 ? (
              <ActionButton
                compact
                secondary
                icon="cut-outline"
                label={t(trimOpen ? 'vbt.trimHide' : 'vbt.trimButton')}
                onPress={() => (trimOpen ? setTrimOpen(false) : openTrimPanel())}
              />
            ) : null}
          </View>
          {isTrimmed && !trimOpen ? (
            <View style={styles.tagRow}>
              <Tag color={palette.accent}>
                {t('vbt.trimRangeTag', {
                  start: ((session.trimStartMs ?? 0) / 1000).toFixed(1),
                  end: ((session.trimEndMs ?? trackDurationMs) / 1000).toFixed(1),
                })}
              </Tag>
            </View>
          ) : null}
          <VbtVideoOverlay
            title={session.exerciseName}
            videoUri={session.videoUri}
            videoMissing={Boolean(session.videoFileName) && !videoExists}
            rawTrack={rawTrack}
            reps={reps}
            series={analysis?.series}
            trackedPoint={session.trackedPoint}
            trackingTarget={trackingTargetForOverlay}
            archetype={session.archetype}
            trimStartMs={trimDraftShown ? draftTrimStartMs : session.trimStartMs}
            trimEndMs={trimDraftShown ? draftTrimEndMs : session.trimEndMs}
            trimEditing={trimDraftShown}
            onApplyTrim={applyTrim}
            trimResetsEdits={hasRepEditsOrExclusions}
            onToggleExcludeRep={(repIndex, nextExcluded) => void toggleRepExcluded(repIndex, nextExcluded)}
            recomputing={recomputing}
            toastMessage={toast}
            toastActionLabel={undoLabel}
            onToastAction={undoExclude}
            onToastHide={hideToast}
            onExpandedChange={(expanded) => {
              // A message belongs to where it was shown: entering or leaving full screen closes it.
              hideToast();
              setPlayerExpanded(expanded);
            }}
            controllerRef={overlayControllerRef}
            currentTimeMs={currentTimeMs}
            onTimeChange={setCurrentTimeMs}
            maxWidth={Math.max(200, windowWidth - 64)}
          />
          {trimOpen ? (
            <Unfold style={[styles.trimPanel, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}>
              <View style={styles.rowBetween}>
                <Body style={styles.trimHintText}>{t('vbt.trimHint')}</Body>
                <Tag color={palette.accent}>
                  {`${(Math.max(0, draftTrimEndMs - draftTrimStartMs) / 1000).toFixed(1)}s / ${(trackDurationMs / 1000).toFixed(1)}s`}
                </Tag>
              </View>
              {hasRepEditsOrExclusions ? (
                <Text style={[styles.flagText, { color: palette.warning }]}>{t('vbt.trimResetsEditsNote')}</Text>
              ) : null}
              <View style={styles.trimRow}>
                <View style={styles.trimLabelCol}>
                  <Label>{t('vbt.trimStartLabel')}</Label>
                  <Text style={[styles.monoSub, { color: palette.text }]}>{`${(draftTrimStartMs / 1000).toFixed(2)}s`}</Text>
                </View>
                <View style={styles.trimButtons}>
                  <ActionButton
                    compact
                    secondary
                    label="-0.5s"
                    disabled={recomputing || draftTrimStartMs <= 0}
                    onPress={() => {
                      const next = Math.max(0, draftTrimStartMs - TRIM_NUDGE_MS);
                      setDraftTrimStartMs(next);
                      overlayControllerRef.current?.seekAndPause(next);
                      setCurrentTimeMs(next);
                    }}
                  />
                  <ActionButton
                    compact
                    secondary
                    label="+0.5s"
                    disabled={recomputing || draftTrimStartMs + TRIM_NUDGE_MS > draftTrimEndMs - effectiveMinTrimSpanMs}
                    onPress={() => {
                      const next = Math.max(0, Math.min(draftTrimEndMs - effectiveMinTrimSpanMs, draftTrimStartMs + TRIM_NUDGE_MS));
                      setDraftTrimStartMs(next);
                      overlayControllerRef.current?.seekAndPause(next);
                      setCurrentTimeMs(next);
                    }}
                  />
                  <ActionButton
                    compact
                    secondary
                    label={t('vbt.trimSetHere')}
                    disabled={recomputing}
                    onPress={() => {
                      const liveMs = overlayControllerRef.current?.getTimeMs() ?? currentTimeMs;
                      overlayControllerRef.current?.seekAndPause(liveMs);
                      const next = Math.max(0, Math.min(draftTrimEndMs - effectiveMinTrimSpanMs, Math.round(liveMs)));
                      setDraftTrimStartMs(next);
                    }}
                  />
                </View>
              </View>
              <View style={styles.trimRow}>
                <View style={styles.trimLabelCol}>
                  <Label>{t('vbt.trimEndLabel')}</Label>
                  <Text style={[styles.monoSub, { color: palette.text }]}>{`${(draftTrimEndMs / 1000).toFixed(2)}s`}</Text>
                </View>
                <View style={styles.trimButtons}>
                  <ActionButton
                    compact
                    secondary
                    label="-0.5s"
                    disabled={recomputing || draftTrimEndMs - TRIM_NUDGE_MS < draftTrimStartMs + effectiveMinTrimSpanMs}
                    onPress={() => {
                      const next = Math.min(trackDurationMs, Math.max(draftTrimStartMs + effectiveMinTrimSpanMs, draftTrimEndMs - TRIM_NUDGE_MS));
                      setDraftTrimEndMs(next);
                      overlayControllerRef.current?.seekAndPause(next);
                      setCurrentTimeMs(next);
                    }}
                  />
                  <ActionButton
                    compact
                    secondary
                    label="+0.5s"
                    disabled={recomputing || draftTrimEndMs >= trackDurationMs}
                    onPress={() => {
                      const next = Math.min(trackDurationMs, draftTrimEndMs + TRIM_NUDGE_MS);
                      setDraftTrimEndMs(next);
                      overlayControllerRef.current?.seekAndPause(next);
                      setCurrentTimeMs(next);
                    }}
                  />
                  <ActionButton
                    compact
                    secondary
                    label={t('vbt.trimSetHere')}
                    disabled={recomputing}
                    onPress={() => {
                      const liveMs = overlayControllerRef.current?.getTimeMs() ?? currentTimeMs;
                      overlayControllerRef.current?.seekAndPause(liveMs);
                      const next = Math.min(trackDurationMs, Math.max(draftTrimStartMs + effectiveMinTrimSpanMs, Math.round(liveMs)));
                      setDraftTrimEndMs(next);
                    }}
                  />
                </View>
              </View>
              <View style={styles.btnRow}>
                <ActionButton
                  compact
                  secondary
                  icon="play-outline"
                  label={t('vbt.trimPreview')}
                  disabled={recomputing || draftTrimEndMs <= draftTrimStartMs}
                  onPress={() => overlayControllerRef.current?.playRange(draftTrimStartMs, draftTrimEndMs)}
                />
                <ActionButton
                  compact
                  icon="cut-outline"
                  label={t('vbt.trimApply')}
                  disabled={recomputing}
                  onPress={() => void applyTrim(draftTrimStartMs, draftTrimEndMs)}
                />
                <ActionButton
                  compact
                  secondary
                  label={t('vbt.trimReset')}
                  disabled={recomputing || (!isTrimmed && draftTrimStartMs <= 0 && draftTrimEndMs >= trackDurationMs)}
                  onPress={() => {
                    if (!isTrimmed) {
                      setDraftTrimStartMs(0);
                      setDraftTrimEndMs(trackDurationMs);
                      return;
                    }
                    void applyTrim(null, null);
                  }}
                />
              </View>
            </Unfold>
          ) : null}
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
          { value: 'reps', label: t('vbt.tabReps', { count: activeReps.length }) },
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
              value={displayVelocityLossPct !== null ? `${Math.round(displayVelocityLossPct)}%` : '—'}
            />
          </View>
          {interpretation ? (
            <View style={styles.interpBox}>
              <View style={styles.tagRow}>
                {interpretation.effortZone ? (
                  <Tag color={interpretation.effortZone === 'high_fatigue' ? palette.warning : palette.accent}>
                    {t(`vbt.effortZones.${interpretation.effortZone}`)}
                  </Tag>
                ) : null}
                {interpretation.minRomPct !== null && interpretation.maxRomPct !== null ? (
                  <Tag>{`ROM ${interpretation.minRomPct}–${interpretation.maxRomPct}%`}</Tag>
                ) : null}
                {excludedCount > 0 ? (
                  <Tag color={palette.textMuted}>{t('vbt.excludedCountTag', { count: excludedCount })}</Tag>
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
            <ActionButton
              icon="checkmark-done"
              label={t('vbt.applyToSet')}
              disabled={recomputing || applyCount <= 0}
              onPress={() => void applyToWorkoutSet()}
            />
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
          {activeReps.length === 0 ? (
            <Body>{t(excludedCount > 0 ? 'vbt.allRepsExcludedCharts' : 'vbt.noRepsInWindow')}</Body>
          ) : (
            <>
              <RepVelocityAndLossCharts
                reps={activeReps}
                isMetric={isMetric}
                lossThresholdPct={lossThreshold}
                fastestRepIndex={interpretation?.fastestRepIndex ?? analysis.fastestRepIndex}
                slowestRepIndex={interpretation?.slowestRepIndex ?? analysis.slowestRepIndex}
                onSelectRep={(r) => setCurrentTimeMs(r.concentricStartMs)}
              />
              <RomAndDurationChart reps={activeReps} isMetric={isMetric} />
            </>
          )}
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
            {excludedCount > 0 ? (
              <View style={styles.rowBetween}>
                <Tag color={palette.warning}>{t('vbt.excludedCountTag', { count: excludedCount })}</Tag>
                <ActionButton
                  compact
                  secondary
                  icon="refresh-outline"
                  label={t('vbt.restoreAllExcluded')}
                  disabled={recomputing}
                  onPress={() => void restoreAllExcluded()}
                />
              </View>
            ) : null}
            {reps.length === 0 ? <Body>{t('vbt.noRepsInWindow')}</Body> : null}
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
              const statusColor = rep.excluded
                ? palette.textMuted
                : rep.classification === 'strict_full_rom'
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
                    rep.excluded && styles.repRowExcluded,
                    { borderTopColor: palette.border, backgroundColor: isActive ? palette.surfaceMuted : 'transparent' },
                  ]}
                >
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('vbt.repRowTitle', {
                      index: rep.repIndex,
                      classification: rep.excluded ? t('vbt.excludedTag') : t(`vbt.classifications.${rep.classification}`),
                    })}
                    onPress={() => {
                      overlayControllerRef.current?.seekAndPause(rep.concentricStartMs);
                      setCurrentTimeMs(rep.concentricStartMs);
                    }}
                    style={pressable(styles.repInfo)}
                  >
                    <View style={styles.tagRow}>
                      <Text
                        style={[
                          styles.repTitle,
                          rep.excluded && styles.repTitleExcluded,
                          { color: rep.excluded ? palette.textMuted : palette.text },
                        ]}
                      >
                        {`#${rep.repIndex}${!rep.excluded && rep.clusterIndex && rep.clusterIndex > 1 ? ` · C${rep.clusterIndex}` : ''}`}
                      </Text>
                      {rep.excluded ? (
                        <Tag color={palette.textMuted}>{t('vbt.excludedTag')}</Tag>
                      ) : (
                        <Tag color={statusColor}>{t(`vbt.classifications.${rep.classification}`)}</Tag>
                      )}
                      {!rep.excluded && referenceRepIndex === rep.repIndex ? <Tag color={palette.accent}>{t('vbt.refRepTag')}</Tag> : null}
                    </View>
                    <Text style={[styles.monoSub, { color: rep.excluded ? palette.textMuted : palette.text }]}>
                      {barebone
                        ? rep.excluded
                          ? `${(rep.startMs / 1000).toFixed(1)}s–${(rep.endMs / 1000).toFixed(1)}s · ROM ${romPct}%`
                          : `${vel} · ROM ${romPct}% · -${Math.round(rep.velocityLossPct)}%`
                        : vel}
                    </Text>
                    {!barebone ? (
                      <>
                        <Text style={[styles.monoSub, { color: palette.textMuted }]}>
                          {rep.excluded
                            ? `${(rep.startMs / 1000).toFixed(2)}s–${(rep.endMs / 1000).toFixed(2)}s · ROM ${romLabel}`
                            : `ROM ${romLabel} · ${rep.concentricDurationSec.toFixed(2)}s/${rep.eccentricDurationSec.toFixed(2)}s · -${Math.round(rep.velocityLossPct)}%`}
                        </Text>
                        {!rep.excluded && rep.partialReasons && rep.partialReasons.length > 0 ? (
                          <Text style={[styles.flagText, { color: palette.warning }]}>
                            {rep.partialReasons.map((reason) => t(`vbt.partialReasons.${reason}`)).join(' · ')}
                          </Text>
                        ) : null}
                        {!rep.excluded && rep.jointMetrics.chinOverBarConfirmed !== undefined && rep.jointMetrics.chinOverBarConfirmed !== null ? (
                          <Body>{t(rep.jointMetrics.chinOverBarConfirmed ? 'vbt.chinOverBarYes' : 'vbt.chinOverBarNo')}</Body>
                        ) : !rep.excluded && rep.qualityFlags.includes('chin_clearance_uncertain') ? (
                          <Body>{t('vbt.chinOverBarUncertain')}</Body>
                        ) : null}
                      </>
                    ) : null}
                  </Pressable>
                  <View style={styles.repActions}>
                    <ActionButton
                      compact
                      secondary
                      icon={rep.excluded ? 'refresh-outline' : 'eye-off-outline'}
                      label={t(rep.excluded ? 'vbt.restoreRep' : 'vbt.excludeRep')}
                      disabled={recomputing}
                      onPress={() => void toggleRepExcluded(rep.repIndex, !rep.excluded)}
                    />
                    {!rep.excluded ? (
                      <ActionButton compact secondary label={t('vbt.useAsRefRep')} disabled={recomputing} onPress={() => applyReferenceRep(rep.repIndex)} />
                    ) : null}
                    <ActionButton compact secondary label={t('simple.edit')} disabled={recomputing} onPress={() => setEditingRep(rep)} />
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
        durationMs={trackDurationMs}
        minMs={session.trimStartMs ?? 0}
        maxMs={session.trimEndMs ?? trackDurationMs}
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
          {rawTrack && rawTrack.frames.length >= 2 ? (
            <MenuRow
              icon="cut-outline"
              label={t('vbt.trimButton')}
              onPress={() => {
                setActionsSheetOpen(false);
                openTrimPanel();
              }}
            />
          ) : null}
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
  repRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingVertical: spacing.md, paddingHorizontal: spacing.xs, borderTopWidth: 1 },
  repRowExcluded: { opacity: 0.72 },
  repInfo: { flexGrow: 1, flexShrink: 1, flexBasis: 180, gap: spacing.xs },
  repActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  repTitle: { fontSize: 14, fontWeight: '700' },
  repTitleExcluded: { textDecorationLine: 'line-through' },
  monoSub: { fontFamily: fonts.mono, fontSize: 12 },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  trimPanel: { padding: spacing.md, borderRadius: radii.control, borderWidth: 1, gap: spacing.md },
  trimHintText: { flexGrow: 1, flexShrink: 1, flexBasis: 160 },
  trimRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  trimLabelCol: { flexGrow: 1, flexShrink: 1, flexBasis: 110, gap: spacing.xs },
  trimButtons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
