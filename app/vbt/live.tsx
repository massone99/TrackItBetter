import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import {
  analyzeVbtTrack,
  LiveVbtTracker,
  resolveCalibration,
  VbtHandGestureDetector,
  type CalibrationInput,
  type CalibrationMode,
  type CalibrationPoint,
  type LiveVbtSnapshot,
  type NormalizedLandmark,
  type VbtGesturePreset,
  type VbtHandGestureConfig,
} from '../../src/domain/vbt';
import { getExerciseById } from '../../src/features/exercises/repository';
import { GuidedCalibrationPanel } from '../../src/features/vbt/components/GuidedCalibrationPanel';
import { LiveCameraPreview } from '../../src/features/vbt/components/LiveCameraPreview';
import { readVbtGestureConfig, writeVbtGestureConfig } from '../../src/features/vbt/preferences';
import {
  getVbtExerciseConfig,
  listCalibrationPresets,
  saveVbtSession,
  type StoredVbtExerciseConfig,
  type VbtCalibrationPreset,
} from '../../src/features/vbt/repository';
import { getVbtModelUri, vbtVisionAvailable } from '../../src/features/vbt/videoRunner';
import { playBeep } from '../../src/shared/audio/beeps';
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
  Sheet,
  SwitchRow,
  Tag,
  Text,
  Toast,
} from '../../src/shared/components/ui';
import { alertPermissionDenied } from '../../src/shared/media/permissionDenied';
import { useTheme } from '../../src/shared/theme/ThemeProvider';
import { fonts } from '../../src/shared/theme/typography';
import { radii, spacing } from '../../src/shared/theme/tokens';
import { useScaledStyles } from '../../src/shared/theme/useScaledStyles';

const DEFAULT_P1: CalibrationPoint = { xNorm: 0.2, yNorm: 0.25 };
const DEFAULT_P2: CalibrationPoint = { xNorm: 0.8, yNorm: 0.25 };
const GESTURE_PRESETS: readonly VbtGesturePreset[] = ['one_hand_toggle', 'raise_and_cross', 'wave_toggle'];
const HOLD_DURATION_CHOICES = [800, 1200, 1800] as const;
const START_DELAY_CHOICES = [0, 2, 3, 5] as const;

export default function VbtLiveScreen() {
  const styles = useScaledStyles(baseStyles);
  const { exerciseId: paramExerciseId, setId: paramSetId, workoutId: paramWorkoutId } = useLocalSearchParams<{
    exerciseId?: string;
    setId?: string;
    workoutId?: string;
  }>();
  const { t } = useTranslation();
  const { palette, largeText } = useTheme();
  const exerciseId = paramExerciseId ?? 'pull-up';

  const [exerciseName, setExerciseName] = useState(exerciseId);
  const [config, setConfig] = useState<StoredVbtExerciseConfig | null>(null);
  const [presets, setPresets] = useState<VbtCalibrationPreset[]>([]);
  const [modelUri, setModelUri] = useState<string | null>(null);
  const [cameraGranted, setCameraGranted] = useState(false);
  const [recording, setRecording] = useState(false);
  const [facingFront, setFacingFront] = useState(false);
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
  const countdownEndRef = useRef<number | null>(null);
  const savingRef = useRef(false);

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

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      const freshGestures = readVbtGestureConfig();
      setGestureConfig(freshGestures);
      ensureDetector(freshGestures);
      void Promise.all([
        getExerciseById(exerciseId),
        getVbtExerciseConfig(exerciseId),
        listCalibrationPresets(),
      ]).then(([ex, cfg, allPresets]) => {
        if (!alive) return;
        setExerciseName(ex?.name ?? exerciseId);
        setConfig(cfg);
        setPresets(allPresets);
      });
      if (vbtVisionAvailable) {
        void getVbtModelUri().then((uri) => { if (alive) setModelUri(uri); }).catch(() => undefined);
        void ImagePicker.getCameraPermissionsAsync().then((perm) => {
          if (alive && perm.granted) setCameraGranted(true);
        }).catch(() => undefined);
      }
      return () => {
        alive = false;
      };
    }, [exerciseId, ensureDetector]),
  );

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
    if (!config) return;
    if (!cameraGranted) {
      const ok = await requestCamera();
      if (!ok) return;
    }
    cancelCountdown();
    setCalibratingOverlay(false);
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
  }, [calibrationInput, cameraGranted, cancelCountdown, config, requestCamera, t]);

  const stopAndSave = useCallback(async (options?: { trimAfterMs?: number | null; fromGesture?: boolean }) => {
    if (savingRef.current) return;
    savingRef.current = true;
    recordingRef.current = false;
    setRecording(false);
    setGestureProgress(0);
    setGesturePendingAction(null);
    try {
      const tracker = trackerRef.current;
      if (!tracker || !config) return;
      const rawTrack = tracker.toRawTrack(options?.trimAfterMs);
      if (rawTrack.frames.length < 6) {
        if (options?.fromGesture) {
          playBeep('soft');
          setToast(t('vbt.gestures.stoppedShortToast'));
        }
        return;
      }

      if (options?.fromGesture) {
        playBeep('done');
      }

      const finalCalib: CalibrationInput = {
        ...calibrationInput,
        frameWidth: rawTrack.width,
        frameHeight: rawTrack.height,
      };
      // Run zero-phase verification over the recorded live frames when saving.
      const analysis = analyzeVbtTrack(rawTrack, finalCalib, { ...config, filterMethod: 'butterworth' });
      const sessionId = await saveVbtSession({
        exerciseId,
        setId: paramSetId ?? null,
        workoutId: paramWorkoutId ?? null,
        rawTrack,
        analysis,
      });
      router.replace({ pathname: '/vbt/session/[id]', params: { id: sessionId } } as never);
    } finally {
      savingRef.current = false;
    }
  }, [calibrationInput, config, exerciseId, paramSetId, paramWorkoutId, t]);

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
    if (!config || recordingRef.current || countdownEndRef.current !== null) return;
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
    if (frame.width > 0 && frame.height > 0 && (frame.width !== frameDims.width || frame.height !== frameDims.height)) {
      setFrameDims({ width: frame.width, height: frame.height });
    }
    const lms = frame.landmarks ?? [];
    if (!firstFrameReceived) setFirstFrameReceived(true);
    if (cameraError) setCameraError(null);
    setPreviewLandmarks(lms);
    setPoseDetected(lms.length >= 25);

    if (gestureConfig.enabled && !calibratingOverlay && config) {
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
      ? t(
          recording
            ? `vbt.gestures.hintStop.${gestureConfig.preset}`
            : `vbt.gestures.hintStart.${gestureConfig.preset}`,
        )
      : null;

  const gestureActiveLabel =
    gesturePendingAction === 'start'
      ? t('vbt.gestures.holdingStart')
      : gesturePendingAction === 'stop'
        ? t('vbt.gestures.holdingStop')
        : null;

  const gestureSummary = gestureConfig.enabled
    ? `${t(`vbt.gestures.presets.${gestureConfig.preset}.name`)}${
        gestureConfig.startDelaySec > 0 ? ` · ${gestureConfig.startDelaySec}s` : ''
      }`
    : t('vbt.gestures.offSummary');

  return (
    <Screen
      overlay={<Toast message={toast} onHide={() => setToast(null)} />}
      footer={
        countdownSec !== null ? (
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

      <Card style={styles.cardGap}>
        <LiveCameraPreview
          active={cameraGranted}
          modelUri={modelUri}
          facingFront={facingFront}
          onFrame={(f) => handleFrame(f as never)}
          onError={(msg) => setCameraError(msg)}
          unavailableLabel={t('vbt.liveUnavailable')}
          landmarks={previewLandmarks}
          trackedPointNorm={snapshot?.trackedPointNorm ?? null}
          referenceTopNormY={snapshot?.referenceTopNormY ?? null}
          statusLabel={
            cameraGranted
              ? !modelUri || !firstFrameReceived
                ? t('vbt.liveLoadingModel')
                : poseDetected
                  ? t('vbt.livePoseReady')
                  : t('vbt.liveStepInFrame')
              : null
          }
          statusReady={poseDetected}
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
        <View style={styles.rowBetween}>
          <SwitchRow
            title={facingFront ? t('vbt.frontCamera') : t('vbt.rearCamera')}
            value={facingFront}
            onChange={setFacingFront}
          />
        </View>
        <View style={[styles.gestureControlBlock, { borderTopColor: palette.border }]}>
          <SwitchRow
            title={t('vbt.gestures.title')}
            subtitle={gestureSummary}
            value={gestureConfig.enabled}
            onChange={(enabled) => updateGestureConfig({ enabled })}
          />
          {gestureConfig.enabled && !recording ? (
            <ActionButton
              compact
              secondary
              icon="hand-left-outline"
              label={t('vbt.gestures.configure')}
              onPress={() => setGestureSheetOpen(true)}
            />
          ) : null}
        </View>
      </Card>

      {!recording ? (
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
              if (m === 'two_point' || m === 'weight_plate') setCalibratingOverlay(true);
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
      ) : null}

      <Card style={styles.cardGap}>
        <View style={styles.rowBetween}>
          <SectionTitle title={t('vbt.liveHudTitle')} />
          {snapshot && snapshot.clusterIndex > 1 ? (
            <Tag color={palette.accent}>{t('vbt.clusterBadge', { index: snapshot.clusterIndex })}</Tag>
          ) : null}
        </View>
        <View style={[styles.metricRow, largeText && styles.metricStacked]}>
          <Metric label={t('vbt.lastRepMcv')} value={latestVelText} />
          <Metric label={t('vbt.peakVelocity')} value={peakVelText} />
          <Metric label={t('vbt.strictReps')} value={snapshot?.strictRepCount ?? 0} />
          <Metric label={t('vbt.partialReps')} value={snapshot?.partialRepCount ?? 0} />
          <Metric label={t('vbt.velocityLoss')} value={`${lossPct}%`} />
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

      {snapshot && snapshot.reps.length > 0 ? (
        <Card style={styles.cardGap}>
          <SectionTitle title={t('vbt.repsTitle')} />
          {[...snapshot.reps].reverse().map((rep) => {
            const vel = rep.meanConcentricVelocityMs !== null
              ? `${rep.meanConcentricVelocityMs.toFixed(2)} m/s`
              : `${rep.meanConcentricVelocityNorm.toFixed(2)} /s`;
            const isPartial = rep.classification === 'partial_rom';
            return (
              <View key={rep.repIndex} style={[styles.repRow, { borderTopColor: palette.border }]}>
                <View style={styles.repMain}>
                  <Text style={[styles.repTitle, { color: palette.text }]}>
                    {`#${rep.repIndex} · ${vel}`}
                  </Text>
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
          onPress={() => router.replace({ pathname: '/vbt/analyze', params: { exerciseId } } as never)}
        />
      ) : null}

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
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  cardGap: { gap: spacing.md },
  rowBetween: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  gestureControlBlock: { borderTopWidth: 1, paddingTop: spacing.sm, gap: spacing.sm },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  metricRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
  metricStacked: { flexDirection: 'column' },
  lossBarTrack: { width: '100%', height: 8, borderRadius: radii.control, borderWidth: 1, overflow: 'hidden' },
  lossBarFill: { height: '100%' },
  repRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1 },
  repMain: { flexGrow: 1, flexShrink: 1, flexBasis: 160, gap: 2 },
  repTitle: { fontFamily: fonts.mono, fontSize: 15, fontWeight: '700' },
  monoSub: { fontFamily: fonts.mono, fontSize: 12 },
});
