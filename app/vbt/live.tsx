import * as Crypto from 'expo-crypto';
import * as ImagePicker from 'expo-image-picker';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router, useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import {
  analyzeVbtTrack,
  detectCameraFraming,
  formatTrackedPointLabel,
  LiveVbtTracker,
  resolveCalibration,
  VbtHandGestureDetector,
  type CalibrationInput,
  type CalibrationMode,
  type CalibrationPoint,
  type LiveVbtSnapshot,
  type NormalizedLandmark,
  type TrackedPointSource,
  type VbtFramingStatus,
  type VbtGesturePreset,
  type VbtHandGestureConfig,
} from '../../src/domain/vbt';
import type { Exercise } from '../../src/db/schema';
import { listExercises } from '../../src/features/exercises/repository';
import { BodyPartSelector } from '../../src/features/vbt/components/BodyPartSelector';
import { GuidedCalibrationPanel } from '../../src/features/vbt/components/GuidedCalibrationPanel';
import { LiveCameraPreview } from '../../src/features/vbt/components/LiveCameraPreview';
import { readLiveCamera, readVbtGestureConfig, writeLiveCamera, writeVbtGestureConfig, type LiveCamera } from '../../src/features/vbt/preferences';
import {
  getSetVbtContext,
  getVbtExerciseConfig,
  listCalibrationPresets,
  saveVbtExerciseConfig,
  saveVbtSession,
  type StoredVbtExerciseConfig,
  type VbtCalibrationPreset,
} from '../../src/features/vbt/repository';
import { deleteVbtFiles, prepareLiveVbtVideoTarget, vbtVideoExists } from '../../src/features/vbt/storage';
import {
  getVbtModelUri,
  startLiveVbtVideoRecording,
  stopLiveVbtVideoRecording,
  vbtVisionAvailable,
} from '../../src/features/vbt/videoRunner';
import { playBeep } from '../../src/shared/audio/beeps';
import { ShowMore, usePaged } from '../../src/shared/components/paging';
import {
  ActionButton,
  Body,
  Card,
  Chip,
  FooterAction,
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
  Tag,
  Text,
  TextField,
  Toast,
} from '../../src/shared/components/ui';
import { alertPermissionDenied } from '../../src/shared/media/permissionDenied';
import { useTheme } from '../../src/shared/theme/ThemeProvider';
import { fonts } from '../../src/shared/theme/typography';
import { radii, spacing } from '../../src/shared/theme/tokens';
import { useScaledStyles } from '../../src/shared/theme/useScaledStyles';

const DEFAULT_P1: CalibrationPoint = { xNorm: 0.2, yNorm: 0.25 };
const DEFAULT_P2: CalibrationPoint = { xNorm: 0.8, yNorm: 0.25 };
const GESTURE_PRESETS: readonly VbtGesturePreset[] = ['open_hand_camera', 'one_hand_toggle', 'raise_and_cross', 'wave_toggle'];
const HOLD_DURATION_CHOICES = [800, 1200, 1800] as const;
const START_DELAY_CHOICES = [0, 2, 3, 5] as const;
const LIVE_KEEP_AWAKE_TAG = 'vbt-live-session';

export default function VbtLiveScreen() {
  const styles = useScaledStyles(baseStyles);
  const { exerciseId: paramExerciseId, setId: paramSetId, workoutId: paramWorkoutId } = useLocalSearchParams<{
    exerciseId?: string;
    setId?: string;
    workoutId?: string;
  }>();
  const navigation = useNavigation();
  const { t } = useTranslation();
  const { palette, largeText } = useTheme();

  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [selectedExerciseId, setSelectedExerciseId] = useState(paramExerciseId ?? 'pull-up');
  const [exercisePickerOpen, setExercisePickerOpen] = useState(false);
  const [exerciseSearch, setExerciseSearch] = useState('');
  const [targetSheetOpen, setTargetSheetOpen] = useState(false);
  const [setupExpanded, setSetupExpanded] = useState(false);
  const [pendingLeaveAction, setPendingLeaveAction] = useState<unknown>(null);

  const [workoutId, setWorkoutId] = useState<string | null>(paramWorkoutId ?? null);
  const [apparatusId, setApparatusId] = useState<string | null>(null);
  const [externalLoadText, setExternalLoadText] = useState('0');
  const [bodyweightText, setBodyweightText] = useState('');

  const [config, setConfig] = useState<StoredVbtExerciseConfig | null>(null);
  const [presets, setPresets] = useState<VbtCalibrationPreset[]>([]);
  const [modelUri, setModelUri] = useState<string | null>(null);
  const [cameraGranted, setCameraGranted] = useState(false);
  const [recording, setRecording] = useState(false);
  const [saving, setSaving] = useState(false);
  const [camera, setCamera] = useState<LiveCamera>(readLiveCamera);
  const facingFront = camera === 'front';
  const [sideViewMode, setSideViewMode] = useState(false);
  const [framing, setFraming] = useState<VbtFramingStatus>({
    viewAngle: 'unknown',
    isSideView: false,
    nearSide: null,
    inFrame: false,
  });
  const [calibratingOverlay, setCalibratingOverlay] = useState(false);
  const [presetSheetOpen, setPresetSheetOpen] = useState(false);

  // Hand gesture hands-free control state
  const [gestureConfig, setGestureConfig] = useState<VbtHandGestureConfig>(readVbtGestureConfig);
  const [gestureSheetOpen, setGestureSheetOpen] = useState(false);
  const [gestureProgress, setGestureProgress] = useState(0);
  const [gesturePendingAction, setGesturePendingAction] = useState<'start' | 'stop' | null>(null);
  const [countdownSec, setCountdownSec] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Live calibration state
  const [calibMode, setCalibMode] = useState<CalibrationMode>('anatomical_fallback');
  const [p1, setP1] = useState<CalibrationPoint>(DEFAULT_P1);
  const [p2, setP2] = useState<CalibrationPoint>(DEFAULT_P2);
  const [knownLengthMm, setKnownLengthMm] = useState('900');
  const [plateDiameterMm, setPlateDiameterMm] = useState('450');
  const [athleteHeightCm, setAthleteHeightCm] = useState('175');
  const [anatomicalSegment, setAnatomicalSegment] = useState<'torso' | 'upper_arm' | 'forearm'>('torso');

  // Live frame preview + tracker state
  const [frameDims, setFrameDims] = useState({ width: 720, height: 1280 });
  const [previewLandmarks, setPreviewLandmarks] = useState<NormalizedLandmark[]>([]);
  const [poseDetected, setPoseDetected] = useState(false);
  const [firstFrameReceived, setFirstFrameReceived] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<LiveVbtSnapshot | null>(null);

  const trackerRef = useRef<LiveVbtTracker | null>(null);
  const gestureDetectorRef = useRef<VbtHandGestureDetector | null>(null);
  const frameIndexRef = useRef(0);
  const lastRepCountRef = useRef(0);
  const lastAlertedRepRef = useRef(0);
  const recordingRef = useRef(false);
  const startingRef = useRef(false);
  const countdownEndRef = useRef<number | null>(null);
  const savingRef = useRef(false);
  const liveVideoFileNameRef = useRef<string | null>(null);
  const recordingStartMsRef = useRef<number | null>(null);

  const ensureDetector = useCallback((cfg: VbtHandGestureConfig) => {
    if (!gestureDetectorRef.current) {
      gestureDetectorRef.current = new VbtHandGestureDetector(cfg);
    } else {
      gestureDetectorRef.current.updateConfig(cfg);
    }
    return gestureDetectorRef.current;
  }, []);

  const updateGestureConfig = useCallback((patch: Partial<VbtHandGestureConfig>) => {
    setGestureConfig((current) => {
      const next = { ...current, ...patch };
      writeVbtGestureConfig(next);
      ensureDetector(next);
      return next;
    });
  }, [ensureDetector]);

  // The phone stands on its own here: keep the screen on as long as the camera is, also while it waits for a gesture.
  useEffect(() => {
    if (!cameraGranted) return;
    void activateKeepAwakeAsync(LIVE_KEEP_AWAKE_TAG).catch(() => undefined);
    return () => {
      void deactivateKeepAwake(LIVE_KEEP_AWAKE_TAG).catch(() => undefined);
    };
  }, [cameraGranted]);

  // Save-first cleanup on unexpected unmount: finalize any active MP4 so the file stays playable.
  useEffect(() => {
    return () => {
      if (recordingRef.current && liveVideoFileNameRef.current) {
        recordingRef.current = false;
        void stopLiveVbtVideoRecording();
      }
    };
  }, []);

  // Confirm via Sheet before discarding an active recording on hardware/header back.
  useEffect(() => {
    const sub = navigation.addListener('beforeRemove', (e) => {
      if (!recordingRef.current || savingRef.current) return;
      e.preventDefault();
      setPendingLeaveAction(e.data.action);
    });
    return sub;
  }, [navigation]);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      const freshGestures = readVbtGestureConfig();
      setGestureConfig(freshGestures);
      ensureDetector(freshGestures);
      void (async () => {
        const [allEx, allPresets] = await Promise.all([listExercises(), listCalibrationPresets()]);
        if (!alive) return;
        setExercises(allEx.filter((e) => !e.archived));
        setPresets(allPresets);

        let exId = paramExerciseId ?? selectedExerciseId;
        if (paramSetId) {
          const ctx = await getSetVbtContext(paramSetId);
          if (ctx && alive) {
            exId = ctx.exerciseId;
            setWorkoutId(ctx.workoutId);
            setApparatusId(ctx.apparatusId);
            setExternalLoadText(String(ctx.addedLoadKg));
            if (ctx.bodyweightKg !== null) setBodyweightText(String(ctx.bodyweightKg));
          }
        }
        setSelectedExerciseId(exId);
        const cfg = await getVbtExerciseConfig(exId);
        if (alive) setConfig(cfg);
      })();
      if (vbtVisionAvailable) {
        void getVbtModelUri().then((uri) => { if (alive) setModelUri(uri); }).catch(() => undefined);
        void ImagePicker.getCameraPermissionsAsync().then((perm) => {
          if (alive && perm.granted) setCameraGranted(true);
        }).catch(() => undefined);
      }
      return () => {
        alive = false;
      };
    }, [paramExerciseId, paramSetId, selectedExerciseId, ensureDetector]),
  );

  const selectExercise = async (id: string) => {
    setSelectedExerciseId(id);
    setExercisePickerOpen(false);
    setExerciseSearch('');
    const cfg = await getVbtExerciseConfig(id);
    setConfig(cfg);
  };

  const updateLiveTargetPoint = async (pt: TrackedPointSource) => {
    if (!config) return;
    const next: StoredVbtExerciseConfig = { ...config, trackingTarget: 'anatomical', preferredTrackedPoint: pt };
    setConfig(next);
    await saveVbtExerciseConfig(selectedExerciseId, next);
  };

  const filteredExercises = useMemo(() => {
    const q = exerciseSearch.trim().toLowerCase();
    const list = q ? exercises.filter((e) => e.name.toLowerCase().includes(q)) : exercises;
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [exercises, exerciseSearch]);
  const exercisePage = usePaged(filteredExercises, 20);

  const exerciseName = exercises.find((e) => e.id === selectedExerciseId)?.name ?? selectedExerciseId;

  const calibrationInput = useMemo<CalibrationInput>(() => ({
    mode: calibMode,
    frameWidth: frameDims.width,
    frameHeight: frameDims.height,
    p1,
    p2,
    knownLengthMm: Number(knownLengthMm) || undefined,
    plateDiameterMm: Number(plateDiameterMm) || undefined,
    athleteHeightCm: Number(athleteHeightCm) || undefined,
    anatomicalSpanPx: Math.round(frameDims.height * 0.25),
    anatomicalSegment,
  }), [calibMode, frameDims.width, frameDims.height, p1, p2, knownLengthMm, plateDiameterMm, athleteHeightCm, anatomicalSegment]);

  const calibrationPreview = useMemo(() => resolveCalibration(calibrationInput), [calibrationInput]);

  const requestCamera = useCallback(async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      alertPermissionDenied(t, t('vbt.liveTitle'), t('vbt.livePermission'), perm);
      return false;
    }
    setCameraGranted(true);
    return true;
  }, [t]);

  const toggleSideViewMode = useCallback(() => {
    setSideViewMode((prev) => {
      const next = !prev;
      if (next) {
        // Side-view 1-tap setup: anatomical torso calibration is immune to horizontal bar foreshortening.
        setCalibMode('anatomical_fallback');
        setAnatomicalSegment('torso');
        setCalibratingOverlay(false);
        setToast(t('vbt.sideViewEnabledToast'));
      }
      return next;
    });
  }, [t]);

  const applyPreset = (preset: VbtCalibrationPreset) => {
    setCalibMode(preset.mode as CalibrationMode);
    if (preset.p1X !== null && preset.p1Y !== null) setP1({ xNorm: preset.p1X, yNorm: preset.p1Y });
    if (preset.p2X !== null && preset.p2Y !== null) setP2({ xNorm: preset.p2X, yNorm: preset.p2Y });
    if (preset.referenceLengthMm !== null) setKnownLengthMm(String(preset.referenceLengthMm));
    if (preset.plateDiameterMm !== null) setPlateDiameterMm(String(preset.plateDiameterMm));
    if (preset.athleteHeightCm !== null) setAthleteHeightCm(String(preset.athleteHeightCm));
    setPresetSheetOpen(false);
  };

  const cancelCountdown = useCallback(() => {
    countdownEndRef.current = null;
    setCountdownSec(null);
  }, []);

  const startLive = useCallback(async (fromGesture = false) => {
    if (!config || recordingRef.current || startingRef.current || savingRef.current) return;
    startingRef.current = true;
    try {
      if (!cameraGranted) {
        const ok = await requestCamera();
        if (!ok) return;
      }
      cancelCountdown();
      setCalibratingOverlay(false);

      // Save-first: start native MP4 capture directly into app-private storage before tracking frames.
      const videoFileName = `live-${Crypto.randomUUID()}.mp4`;
      let startedVideoFile: string | null = null;
      let recOriginMs: number | null = null;
      try {
        const target = prepareLiveVbtVideoTarget(videoFileName);
        const recStart = await startLiveVbtVideoRecording(target.uri);
        if (recStart.started) {
          startedVideoFile = target.fileName;
          recOriginMs = recStart.recordingStartMs > 0 ? recStart.recordingStartMs : null;
        } else if (vbtVisionAvailable && recStart.reason === 'video_capture_unavailable') {
          setToast(t('vbt.liveVideoUnavailable'));
        }
      } catch {
        startedVideoFile = null;
        recOriginMs = null;
      }
      if (savingRef.current) return;
      liveVideoFileNameRef.current = startedVideoFile;
      recordingStartMsRef.current = recOriginMs;

      trackerRef.current = new LiveVbtTracker(calibrationInput, config);
      frameIndexRef.current = 0;
      lastRepCountRef.current = 0;
      lastAlertedRepRef.current = 0;
      recordingRef.current = true;
      setSnapshot(null);
      setRecording(true);
      setGestureProgress(0);
      setGesturePendingAction(null);
      if (fromGesture) {
        playBeep('go');
        setToast(t('vbt.gestures.startedToast'));
      } else {
        gestureDetectorRef.current?.reset();
      }
    } finally {
      startingRef.current = false;
    }
  }, [calibrationInput, cameraGranted, cancelCountdown, config, requestCamera, t]);

  const stopAndSave = useCallback(async (options?: { trimAfterMs?: number | null; fromGesture?: boolean }) => {
    if (savingRef.current) return;
    savingRef.current = true;
    cancelCountdown();
    setSaving(true);
    recordingRef.current = false;
    setRecording(false);
    setGestureProgress(0);
    setGesturePendingAction(null);
    try {
      const tracker = trackerRef.current;
      // Save-first: ALWAYS finalize the MP4 recording first so the moov atom is flushed and playable.
      const candidateFileName = liveVideoFileNameRef.current;
      const fallbackOriginMs = recordingStartMsRef.current;
      liveVideoFileNameRef.current = null;
      recordingStartMsRef.current = null;

      const stopRes = await stopLiveVbtVideoRecording();
      const originMs = stopRes.recordingStartMs > 0 ? stopRes.recordingStartMs : fallbackOriginMs;
      const savedVideoFileName =
        candidateFileName && (stopRes.sizeBytes > 0 || vbtVideoExists(candidateFileName))
          ? candidateFileName
          : null;

      if (!tracker || !config) return;
      const rawTrack = tracker.toRawTrack({
        trimAfterMs: options?.trimAfterMs ?? null,
        originMs,
        videoDurationMs: stopRes.durationMs > 0 ? stopRes.durationMs : null,
      });

      // Save-first: never throw away a valid recorded video even if few pose frames were captured.
      if (rawTrack.frames.length < 6 && !savedVideoFileName) {
        if (options?.fromGesture) {
          playBeep('soft');
          setToast(t('vbt.gestures.stoppedShortToast'));
        }
        return;
      }

      if (options?.fromGesture) playBeep('done');

      const finalCalib: CalibrationInput = {
        ...calibrationInput,
        frameWidth: rawTrack.width,
        frameHeight: rawTrack.height,
      };
      const analysis = analyzeVbtTrack(rawTrack, finalCalib, { ...config, filterMethod: 'butterworth' });
      const extLoad = Number(externalLoadText) || 0;
      const bw = Number(bodyweightText);
      const validBw = Number.isFinite(bw) && bw > 20 ? bw : null;
      const netLoad = validBw !== null || extLoad > 0 ? (validBw ?? 0) + extLoad : null;

      const sessionId = await saveVbtSession({
        exerciseId: selectedExerciseId,
        setId: paramSetId ?? null,
        workoutId,
        apparatusId,
        externalLoadKg: extLoad,
        bodyweightKg: validBw,
        netLoadKg: netLoad,
        videoFileName: savedVideoFileName,
        rawTrack,
        analysis,
      });
      router.replace({ pathname: '/vbt/session/[id]', params: { id: sessionId } } as never);
    } catch {
      setToast(t('vbt.liveSaveFailed'));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [calibrationInput, cancelCountdown, config, selectedExerciseId, paramSetId, workoutId, apparatusId, externalLoadText, bodyweightText, t]);

  useEffect(() => {
    if (countdownSec === null) return;
    const id = setInterval(() => {
      const end = countdownEndRef.current;
      if (!end) {
        setCountdownSec(null);
        return;
      }
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      if (left <= 0) {
        countdownEndRef.current = null;
        setCountdownSec(null);
        void startLive(true);
      } else {
        setCountdownSec((prev) => {
          if (prev !== left) playBeep('tick');
          return left;
        });
      }
    }, 150);
    return () => clearInterval(id);
  }, [countdownSec, startLive]);

  const triggerGestureStart = useCallback(() => {
    if (!config || recordingRef.current || startingRef.current || savingRef.current || countdownEndRef.current !== null) return;
    const delay = gestureConfig.startDelaySec;
    if (delay > 0) {
      playBeep('tick');
      countdownEndRef.current = Date.now() + delay * 1000;
      setCountdownSec(delay);
    } else {
      void startLive(true);
    }
  }, [config, gestureConfig.startDelaySec, startLive]);

  const handleFrame = (frame: { timestampMs: number; width: number; height: number; landmarks: NormalizedLandmark[] }) => {
    if (savingRef.current) return;
    try {
      if (frame.width > 0 && frame.height > 0 && (frame.width !== frameDims.width || frame.height !== frameDims.height)) {
        setFrameDims({ width: frame.width, height: frame.height });
      }
      const lms = Array.isArray(frame.landmarks) ? frame.landmarks : [];
      if (!firstFrameReceived) setFirstFrameReceived(true);
      if (cameraError) setCameraError(null);
      setPreviewLandmarks(lms);
      const detected = lms.length >= 25;
      setPoseDetected(detected);
      setFraming(detected ? detectCameraFraming(lms) : { viewAngle: 'unknown', isSideView: false, nearSide: null, inFrame: false });

      if (gestureConfig.enabled && !calibratingOverlay && !startingRef.current && config) {
        const detector = ensureDetector(gestureConfig);
        const isCountingDown = countdownEndRef.current !== null;
        const gStatus = detector.pushFrame(lms, frame.timestampMs, recordingRef.current || isCountingDown);
        setGestureProgress(gStatus.progress);
        setGesturePendingAction(gStatus.progress > 0.05 ? gStatus.pendingAction : null);

        if (gStatus.triggeredAction === 'start' && !recordingRef.current && !isCountingDown) {
          triggerGestureStart();
        } else if (gStatus.triggeredAction === 'stop') {
          if (isCountingDown) {
            cancelCountdown();
            playBeep('soft');
            setToast(t('vbt.gestures.cancelledToast'));
          } else if (recordingRef.current) {
            void stopAndSave({ trimAfterMs: gStatus.gestureStartedAtMs, fromGesture: true });
            return;
          }
        }
      } else if (gestureProgress !== 0 || gesturePendingAction !== null) {
        setGestureProgress(0);
        setGesturePendingAction(null);
      }

      if (!recordingRef.current) return;
      const tracker = trackerRef.current;
      if (!tracker || !config) return;
      const idx = frameIndexRef.current;
      frameIndexRef.current += 1;
      const next = tracker.pushFrame({
        frameIndex: idx,
        timestampMs: frame.timestampMs,
        width: frame.width,
        height: frame.height,
        landmarks: lms,
      });
      setSnapshot(next);

      if (next.repCount > lastRepCountRef.current) {
        lastRepCountRef.current = next.repCount;
        if (
          next.latestRep &&
          next.latestRep.repIndex > lastAlertedRepRef.current &&
          next.velocityLossPct >= config.velocityLossThresholdPct
        ) {
          lastAlertedRepRef.current = next.latestRep.repIndex;
          playBeep('sharp');
        } else {
          playBeep('soft');
        }
      }
    } catch {
      // Never let an unexpected frame payload crash the live camera session.
    }
  };

  const showCalibHandles: 'none' | 'line' | 'plate' =
    !recording && calibratingOverlay && (calibMode === 'two_point' || calibMode === 'reference_object')
      ? 'line'
      : !recording && calibratingOverlay && calibMode === 'weight_plate'
        ? 'plate'
        : 'none';

  const latestVelText = snapshot?.latestRep
    ? snapshot.latestRep.meanConcentricVelocityMs !== null
      ? `${snapshot.latestRep.meanConcentricVelocityMs.toFixed(2)} m/s`
      : `${snapshot.latestRep.meanConcentricVelocityNorm.toFixed(2)} /s`
    : '—';

  const peakVelText = snapshot?.latestRep
    ? snapshot.latestRep.peakConcentricVelocityMs !== null
      ? `${snapshot.latestRep.peakConcentricVelocityMs.toFixed(2)} m/s`
      : `${snapshot.latestRep.peakConcentricVelocityNorm.toFixed(2)} /s`
    : '—';

  const lossPct = Math.round(snapshot?.velocityLossPct ?? 0);
  const lossThreshold = config?.velocityLossThresholdPct ?? 20;

  const gestureHint =
    cameraGranted && gestureConfig.enabled && !calibratingOverlay && countdownSec === null
      ? t(recording ? `vbt.gestures.hintStop.${gestureConfig.preset}` : `vbt.gestures.hintStart.${gestureConfig.preset}`)
      : null;

  const gestureActiveLabel =
    gesturePendingAction === 'start'
      ? t('vbt.gestures.holdingStart')
      : gesturePendingAction === 'stop'
        ? t('vbt.gestures.holdingStop')
        : null;

  const gestureSummary = gestureConfig.enabled
    ? `${t(`vbt.gestures.presets.${gestureConfig.preset}.name`)}${gestureConfig.startDelaySec > 0 ? ` · ${gestureConfig.startDelaySec}s` : ''}`
    : t('vbt.gestures.offSummary');

  const liveStatusLabel = !cameraGranted
    ? null
    : !modelUri || !firstFrameReceived
      ? t('vbt.liveLoadingModel')
      : !poseDetected
        ? t('vbt.liveStepInFrame')
        : sideViewMode
          ? framing.isSideView
            ? framing.inFrame
              ? t('vbt.sideViewLocked')
              : t('vbt.sideViewAdjustFrame')
            : t('vbt.sideViewTurnPrompt')
          : framing.isSideView
            ? t('vbt.sideViewAutoDetected')
            : t('vbt.livePoseReady');

  const liveStatusReady = poseDetected && (!sideViewMode || (framing.isSideView && framing.inFrame));

  return (
    <Screen
      overlay={<Toast message={toast} onHide={() => setToast(null)} />}
      footer={
        saving ? (
          <FooterAction icon="save-outline" label={t('vbt.liveSaving')} disabled onPress={() => undefined} />
        ) : countdownSec !== null ? (
          <FooterAction icon="close" label={t('vbt.gestures.cancelCountdown', { seconds: countdownSec })} onPress={cancelCountdown} />
        ) : recording ? (
          <FooterAction icon="stop" label={t('vbt.liveStop')} onPress={() => void stopAndSave()} />
        ) : (
          <FooterAction
            icon="play"
            label={t('vbt.liveStart')}
            disabled={!vbtVisionAvailable || !config}
            onPress={() => void startLive(false)}
          />
        )
      }
    >
      <PageHeading title={t('vbt.liveTitle')} subtitle={`${exerciseName} · ${t('vbt.liveSubtitle')}`} />

      {/* Quick exercise & pinpoint target strip before recording */}
      {!recording ? (
        <View style={styles.chipWrap}>
          {!paramSetId ? (
            <Chip icon="barbell-outline" label={exerciseName} selected onPress={() => setExercisePickerOpen(true)} />
          ) : null}
          {config ? (
            <Chip
              icon="scan-outline"
              label={formatTrackedPointLabel(config.preferredTrackedPoint, t)}
              onPress={() => setTargetSheetOpen(true)}
            />
          ) : null}
          <Chip
            icon="body-outline"
            label={t('vbt.sideViewChip')}
            selected={sideViewMode}
            onPress={toggleSideViewMode}
          />
          <Chip
            icon="options-outline"
            label={setupExpanded ? t('vbt.hideSetup') : t('vbt.showSetup')}
            selected={setupExpanded}
            onPress={() => setSetupExpanded((v) => !v)}
          />
        </View>
      ) : null}

      {/* Camera Preview */}
      <Card style={styles.cardGap}>
        <LiveCameraPreview
          active={cameraGranted}
          modelUri={modelUri}
          facingFront={facingFront}
          frameWidth={frameDims.width}
          frameHeight={frameDims.height}
          onFrame={(f) => handleFrame(f as never)}
          onError={(msg) => setCameraError(msg)}
          unavailableLabel={t('vbt.liveUnavailable')}
          landmarks={previewLandmarks}
          trackedPointNorm={snapshot?.trackedPointNorm ?? null}
          referenceTopNormY={snapshot?.referenceTopNormY ?? null}
          statusLabel={liveStatusLabel}
          statusReady={liveStatusReady}
          showSideGuide={sideViewMode && !recording && !calibratingOverlay}
          phaseLabel={recording && snapshot ? t(`vbt.phases.${snapshot.phase}`) : null}
          gestureHint={gestureHint}
          gestureActiveLabel={gestureActiveLabel}
          gestureProgress={gestureProgress}
          countdownSec={countdownSec}
          calibOverlayMode={showCalibHandles}
          p1={p1}
          p2={p2}
          onChangePoints={(np1, np2) => {
            setP1(np1);
            setP2(np2);
          }}
        />
        {cameraError ? (
          <Text style={{ color: palette.warning, fontWeight: '700' }}>{cameraError}</Text>
        ) : null}
        {!cameraGranted && vbtVisionAvailable ? (
          <ActionButton icon="camera-outline" label={t('vbt.liveEnableCamera')} onPress={() => void requestCamera()} />
        ) : null}
        {!recording && !saving ? (
          <View style={styles.cameraChoice}>
            <Label>{t('vbt.cameraChoice')}</Label>
            <SegmentedControl<LiveCamera>
              value={camera}
              onChange={(next) => { setCamera(next); writeLiveCamera(next); }}
              options={[{ value: 'rear', label: t('vbt.rearCamera') }, { value: 'front', label: t('vbt.frontCamera') }]}
            />
          </View>
        ) : null}
      </Card>

      {/* Live Velocity HUD promoted directly below camera preview */}
      <Card style={styles.cardGap}>
        <View style={styles.rowBetween}>
          <SectionTitle title={t('vbt.liveHudTitle')} />
          {snapshot && snapshot.clusterIndex > 1 ? (
            <Tag color={palette.accent}>{t('vbt.clusterBadge', { index: snapshot.clusterIndex })}</Tag>
          ) : null}
        </View>
        <View style={[styles.metricRow, largeText && styles.metricStacked]}>
          <Metric compact label={t('vbt.lastRepMcv')} value={latestVelText} />
          <Metric compact label={t('vbt.peakVelocity')} value={peakVelText} />
          <Metric compact label={t('vbt.strictReps')} value={snapshot?.strictRepCount ?? 0} />
          <Metric compact label={t('vbt.partialReps')} value={snapshot?.partialRepCount ?? 0} />
          <Metric compact label={t('vbt.velocityLoss')} value={`${lossPct}%`} />
        </View>

        <View style={[styles.lossBarTrack, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}>
          <View
            style={[
              styles.lossBarFill,
              {
                width: `${Math.min(100, Math.max(0, (lossPct / Math.max(1, lossThreshold)) * 100))}%`,
                backgroundColor: lossPct >= lossThreshold ? palette.warning : palette.accent,
              },
            ]}
          />
        </View>

        {snapshot ? (
          <Body>
            {`${t(`vbt.phases.${snapshot.phase}`)} · ~${snapshot.estimatedLatencyMs} ms${snapshot.intraRestSec >= 3 ? ` · ${t('vbt.intraRestElapsed', { sec: Math.round(snapshot.intraRestSec) })}` : ''}`}
          </Body>
        ) : (
          <Tag color={palette.record}>{t('vbt.liveLatencyNote')}</Tag>
        )}

        {config && snapshot && snapshot.velocityLossPct >= config.velocityLossThresholdPct ? (
          <Text style={{ color: palette.warning, fontWeight: '700' }}>
            {t('vbt.lossThresholdAlert', {
              loss: Math.round(snapshot.velocityLossPct),
              threshold: Math.round(config.velocityLossThresholdPct),
            })}
          </Text>
        ) : null}
      </Card>

      {/* Collapsible Setup: Calibration, Load & Hands-Free Gestures */}
      {!recording && setupExpanded ? (
        <>
          <Card style={styles.cardGap}>
            <Heading>{t('vbt.loadSection')}</Heading>
            <View style={styles.chipWrap}>
              <View style={styles.halfField}>
                <TextField label={t('vbt.externalLoad')} keyboardType="numeric" value={externalLoadText} onChangeText={setExternalLoadText} />
              </View>
              <View style={styles.halfField}>
                <TextField
                  label={t('vbt.bodyweight')}
                  keyboardType="numeric"
                  value={bodyweightText}
                  onChangeText={setBodyweightText}
                  placeholder={t('vbt.optionalPlaceholder')}
                />
              </View>
            </View>
          </Card>

          <Card style={styles.cardGap}>
            <SwitchRow
              title={t('vbt.gestures.title')}
              subtitle={gestureSummary}
              value={gestureConfig.enabled}
              onChange={(enabled) => updateGestureConfig({ enabled })}
            />
            {gestureConfig.enabled ? (
              <ActionButton
                compact
                secondary
                icon="hand-left-outline"
                label={t('vbt.gestures.configure')}
                onPress={() => setGestureSheetOpen(true)}
              />
            ) : null}
          </Card>

          <Card style={styles.cardGap}>
            <View style={styles.rowBetween}>
              <Heading>{t('vbt.calibrationSection')}</Heading>
              {calibMode === 'two_point' || calibMode === 'reference_object' || calibMode === 'weight_plate' ? (
                <ActionButton
                  compact
                  secondary={!calibratingOverlay}
                  label={calibratingOverlay ? t('vbt.calibDoneMarkers') : t('vbt.calibPlaceMarkers')}
                  onPress={() => setCalibratingOverlay((v) => !v)}
                />
              ) : null}
            </View>
            <GuidedCalibrationPanel
              calibMode={calibMode}
              onChangeMode={(m) => {
                setCalibMode(m);
                if (m === 'two_point' || m === 'reference_object' || m === 'weight_plate') setCalibratingOverlay(true);
                else setCalibratingOverlay(false);
              }}
              knownLengthMm={knownLengthMm}
              onChangeKnownLengthMm={setKnownLengthMm}
              plateDiameterMm={plateDiameterMm}
              onChangePlateDiameterMm={setPlateDiameterMm}
              athleteHeightCm={athleteHeightCm}
              onChangeAthleteHeightCm={setAthleteHeightCm}
              anatomicalSegment={anatomicalSegment}
              onChangeAnatomicalSegment={setAnatomicalSegment}
              calibrationPreview={calibrationPreview}
              onOpenPresets={() => setPresetSheetOpen(true)}
              compact
            />
          </Card>
        </>
      ) : null}

      {snapshot && snapshot.reps.length > 0 ? (
        <Card style={styles.cardGap}>
          <SectionTitle title={t('vbt.repsTitle')} />
          {[...snapshot.reps].reverse().map((rep) => {
            const vel =
              rep.meanConcentricVelocityMs !== null
                ? `${rep.meanConcentricVelocityMs.toFixed(2)} m/s`
                : `${rep.meanConcentricVelocityNorm.toFixed(2)} /s`;
            const isPartial = rep.classification === 'partial_rom';
            return (
              <View key={rep.repIndex} style={[styles.repRow, { borderTopColor: palette.border }]}>
                <View style={styles.repMain}>
                  <Text style={[styles.repTitle, { color: palette.text }]}>{`#${rep.repIndex} · ${vel}`}</Text>
                  <Text style={[styles.monoSub, { color: palette.textMuted }]}>
                    {`ROM ${rep.romPctOfReference}% · -${Math.round(rep.velocityLossPct)}%${rep.clusterIndex > 1 ? ` · C${rep.clusterIndex}` : ''}`}
                  </Text>
                </View>
                <Tag color={isPartial ? palette.warning : palette.success}>
                  {t(`vbt.classifications.${rep.classification}`)}
                </Tag>
              </View>
            );
          })}
        </Card>
      ) : null}

      {!recording ? (
        <ActionButton
          secondary
          label={t('vbt.analyzeVideo')}
          onPress={() => router.replace({ pathname: '/vbt/analyze', params: { exerciseId: selectedExerciseId } } as never)}
        />
      ) : null}

      {/* Searchable Exercise Picker Sheet */}
      <Sheet visible={exercisePickerOpen} onClose={() => setExercisePickerOpen(false)} title={t('vbt.selectExercise')}>
        <TextField value={exerciseSearch} onChangeText={setExerciseSearch} placeholder={t('stats.search')} clearable />
        <ListGroup>
          {exercisePage.shown.map((ex) => (
            <ListRow
              key={ex.id}
              title={ex.name}
              icon={ex.id === selectedExerciseId ? 'checkmark-circle' : undefined}
              onPress={() => void selectExercise(ex.id)}
            />
          ))}
          <ShowMore remaining={exercisePage.remaining} onPress={exercisePage.more} />
        </ListGroup>
      </Sheet>

      {/* Body Part Target Sheet */}
      <Sheet visible={targetSheetOpen} onClose={() => setTargetSheetOpen(false)} title={t('vbt.targetSection')}>
        {config ? (
          <BodyPartSelector
            value={config.preferredTrackedPoint}
            onChange={(pt) => {
              void updateLiveTargetPoint(pt);
              setTargetSheetOpen(false);
            }}
          />
        ) : null}
      </Sheet>

      <Sheet visible={presetSheetOpen} onClose={() => setPresetSheetOpen(false)} title={t('vbt.calibApplyPreset')}>
        {presets.length === 0 ? (
          <Body>{t('vbt.noPresets')}</Body>
        ) : (
          <ListGroup>
            {presets.map((p) => (
              <ListRow
                key={p.id}
                icon="resize-outline"
                title={p.name}
                subtitle={`${t(`vbt.calibModes.${p.mode}`)} · ${p.pixelsPerMeter ? `${Math.round(p.pixelsPerMeter)} px/m` : '—'}`}
                onPress={() => applyPreset(p)}
              />
            ))}
          </ListGroup>
        )}
      </Sheet>

      <Sheet
        visible={gestureSheetOpen}
        onClose={() => setGestureSheetOpen(false)}
        title={t('vbt.gestures.sheetTitle')}
        body={t('vbt.gestures.sheetBody')}
      >
        <SwitchRow
          title={t('vbt.gestures.enable')}
          value={gestureConfig.enabled}
          onChange={(enabled) => updateGestureConfig({ enabled })}
        />
        <Label>{t('vbt.gestures.presetLabel')}</Label>
        <View style={styles.chipWrap}>
          {GESTURE_PRESETS.map((preset) => (
            <Chip
              key={preset}
              label={t(`vbt.gestures.presets.${preset}.name`)}
              selected={gestureConfig.preset === preset}
              onPress={() => updateGestureConfig({ preset })}
            />
          ))}
        </View>
        <Body>{t(`vbt.gestures.presets.${gestureConfig.preset}.desc`)}</Body>

        {gestureConfig.preset !== 'wave_toggle' ? (
          <>
            <Label>{t('vbt.gestures.holdDurationLabel')}</Label>
            <View style={styles.chipWrap}>
              {HOLD_DURATION_CHOICES.map((ms) => (
                <Chip
                  key={ms}
                  label={`${(ms / 1000).toFixed(1)} s`}
                  selected={gestureConfig.holdDurationMs === ms}
                  onPress={() => updateGestureConfig({ holdDurationMs: ms })}
                />
              ))}
            </View>
          </>
        ) : null}

        <Label>{t('vbt.gestures.startDelayLabel')}</Label>
        <View style={styles.chipWrap}>
          {START_DELAY_CHOICES.map((sec) => (
            <Chip
              key={sec}
              label={sec === 0 ? t('vbt.gestures.instant') : `${sec} s`}
              selected={gestureConfig.startDelaySec === sec}
              onPress={() => updateGestureConfig({ startDelaySec: sec })}
            />
          ))}
        </View>

        <Body>{t('vbt.gestures.safetyNote')}</Body>
        <ActionButton label={t('logger.done')} onPress={() => setGestureSheetOpen(false)} />
      </Sheet>

      <Sheet
        visible={pendingLeaveAction !== null}
        onClose={() => setPendingLeaveAction(null)}
        title={t('vbt.liveDiscardTitle')}
        body={t('vbt.liveDiscardBody')}
      >
        <ActionButton
          icon="save-outline"
          label={t('vbt.liveStop')}
          onPress={() => {
            setPendingLeaveAction(null);
            void stopAndSave();
          }}
        />
        <ActionButton secondary label={t('common.cancel')} onPress={() => setPendingLeaveAction(null)} />
        <ActionButton
          variant="danger"
          label={t('vbt.liveDiscardAction')}
          onPress={() => {
            const action = pendingLeaveAction;
            setPendingLeaveAction(null);
            recordingRef.current = false;
            setRecording(false);
            const discardedFile = liveVideoFileNameRef.current;
            liveVideoFileNameRef.current = null;
            recordingStartMsRef.current = null;
            void stopLiveVbtVideoRecording().finally(() => {
              if (discardedFile) deleteVbtFiles(null, discardedFile);
            });
            if (action) navigation.dispatch(action as never);
          }}
        />
      </Sheet>
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  cardGap: { gap: spacing.md },
  cameraChoice: { gap: spacing.xs },
  rowBetween: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  halfField: { flexGrow: 1, flexShrink: 1, flexBasis: 140 },
  metricRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
  metricStacked: { flexDirection: 'column' },
  lossBarTrack: { width: '100%', height: 8, borderRadius: radii.control, borderWidth: 1, overflow: 'hidden' },
  lossBarFill: { height: '100%' },
  repRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1 },
  repMain: { flexGrow: 1, flexShrink: 1, flexBasis: 160, gap: 2 },
  repTitle: { fontFamily: fonts.mono, fontSize: 15, fontWeight: '700' },
  monoSub: { fontFamily: fonts.mono, fontSize: 12 },
});
