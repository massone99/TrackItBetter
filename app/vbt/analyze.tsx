import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, StyleSheet, useWindowDimensions, View } from 'react-native';
import {
  ARCHETYPE_DEFAULTS,
  formatTrackedPointLabel,
  resolveCalibration,
  type CalibrationInput,
  type CalibrationMode,
  type CalibrationPoint,
  type FilterMethod,
  type TrackedPointSource,
  type TrackingTarget,
  type VbtRawTrack,
} from '../../src/domain/vbt';
import type { Exercise } from '../../src/db/schema';
import { listExercises } from '../../src/features/exercises/repository';
import {
  cancelVbtJob,
  dismissVbtJob,
  enqueueVbtJob,
  isVbtJobActive,
  useVbtBackgroundQueue,
} from '../../src/features/vbt/backgroundQueue';
import { BodyPartSelector } from '../../src/features/vbt/components/BodyPartSelector';
import { CalibrationCanvas } from '../../src/features/vbt/components/CalibrationCanvas';
import { GuidedCalibrationPanel } from '../../src/features/vbt/components/GuidedCalibrationPanel';
import { readVbtFastMode, writeVbtFastMode } from '../../src/features/vbt/preferences';
import {
  getSetVbtContext,
  getVbtExerciseConfig,
  getVbtSession,
  listCalibrationPresets,
  saveCalibrationPreset,
  type StoredVbtExerciseConfig,
  type VbtCalibrationPreset,
} from '../../src/features/vbt/repository';
import { cleanVbtPreviewCache, vbtVideoExists } from '../../src/features/vbt/storage';
import {
  extractVbtPreviewFrame,
  vbtVisionAvailable,
} from '../../src/features/vbt/videoRunner';
import { goBack } from '../../src/shared/navigation/goBack';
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
  PageHeading,
  Screen,
  SegmentedControl,
  Sheet,
  SwitchRow,
  Tag,
  Text,
  TextField,
  Toast,
} from '../../src/shared/components/ui';
import { alertPermissionDenied } from '../../src/shared/media/permissionDenied';
import { isPickerUnavailableError } from '../../src/shared/media/pickerErrors';
import { useTheme } from '../../src/shared/theme/ThemeProvider';
import { fonts } from '../../src/shared/theme/typography';
import { useScaledStyles } from '../../src/shared/theme/useScaledStyles';

const DEFAULT_P1: CalibrationPoint = { xNorm: 0.28, yNorm: 0.25 };
const DEFAULT_P2: CalibrationPoint = { xNorm: 0.28, yNorm: 0.55 };
const DEFAULT_SEED: CalibrationPoint = { xNorm: 0.5, yNorm: 0.5 };
const ROI_RADIUS_CHOICES = [0.025, 0.045, 0.07, 0.1] as const;

export default function VbtAnalyzeScreen() {
  const styles = useScaledStyles(baseStyles);
  const {
    exerciseId: paramExerciseId,
    setId: paramSetId,
    workoutId: paramWorkoutId,
    reanalyzeSessionId,
  } = useLocalSearchParams<{
    exerciseId?: string;
    setId?: string;
    workoutId?: string;
    reanalyzeSessionId?: string;
  }>();
  const { t } = useTranslation();
  const { palette } = useTheme();
  const { width: windowWidth } = useWindowDimensions();

  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [selectedExerciseId, setSelectedExerciseId] = useState(paramExerciseId ?? 'pull-up');
  const [config, setConfig] = useState<StoredVbtExerciseConfig | null>(null);
  const [presets, setPresets] = useState<VbtCalibrationPreset[]>([]);
  const [apparatusId, setApparatusId] = useState<string | null>(null);
  const [workoutId, setWorkoutId] = useState<string | null>(paramWorkoutId ?? null);

  const [videoUri, setVideoUri] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ uri: string; width: number; height: number; durationMs: number } | null>(null);
  const [previewTimeMs, setPreviewTimeMs] = useState(0);
  const [extractingPreview, setExtractingPreview] = useState(false);
  const [importedTrack, setImportedTrack] = useState<VbtRawTrack | null>(null);

  // Target & canvas mode
  const [trackingTarget, setTrackingTarget] = useState<TrackingTarget>('anatomical');
  const [trackedPoint, setTrackedPoint] = useState<TrackedPointSource>('shoulder_midpoint');
  const [seed, setSeed] = useState<CalibrationPoint>(DEFAULT_SEED);
  const [seedRadiusNorm, setSeedRadiusNorm] = useState<number>(0.045);
  const [canvasTab, setCanvasTab] = useState<'calibrate' | 'target'>('calibrate');
  const [saveTargetAsDefault, setSaveTargetAsDefault] = useState(false);

  // Load & advanced progressive disclosure
  const [externalLoadText, setExternalLoadText] = useState('0');
  const [bodyweightText, setBodyweightText] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // Calibration
  const [calibMode, setCalibMode] = useState<CalibrationMode>('two_point');
  const [p1, setP1] = useState<CalibrationPoint>(DEFAULT_P1);
  const [p2, setP2] = useState<CalibrationPoint>(DEFAULT_P2);
  const [knownLengthMm, setKnownLengthMm] = useState('1000');
  const [plateDiameterMm, setPlateDiameterMm] = useState('450');
  const [athleteHeightCm, setAthleteHeightCm] = useState('175');
  const [anatomicalSegment, setAnatomicalSegment] = useState<'torso' | 'upper_arm' | 'forearm'>('torso');
  const [cameraTiltText, setCameraTiltText] = useState('0');

  const [filterMethod, setFilterMethod] = useState<FilterMethod>('butterworth');
  const [fastMode, setFastMode] = useState(readVbtFastMode);
  const [presetSheetOpen, setPresetSheetOpen] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [exerciseSearch, setExerciseSearch] = useState('');
  const [watchedJobId, setWatchedJobId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const bgJobs = useVbtBackgroundQueue();
  const watchedJob = useMemo(
    () => (watchedJobId ? bgJobs.find((j) => j.id === watchedJobId) ?? null : null),
    [bgJobs, watchedJobId],
  );
  const activeBgCount = useMemo(() => bgJobs.filter(isVbtJobActive).length, [bgJobs]);

  // If the user stayed on this screen watching their job, auto-open the session when it finishes.
  useEffect(() => {
    if (!watchedJob) return;
    if (watchedJob.status === 'done' && watchedJob.sessionId) {
      const sid = watchedJob.sessionId;
      dismissVbtJob(watchedJob.id);
      router.replace({ pathname: '/vbt/session/[id]', params: { id: sid } } as never);
    } else if (watchedJob.status === 'error') {
      Alert.alert(t('vbt.analyzeVideo'), watchedJob.errorMessage ?? t('vbt.bgFailedGeneric'));
      dismissVbtJob(watchedJob.id);
    }
  }, [watchedJob, t]);

  const loadPreviewAt = useCallback(async (uri: string, timeMs: number) => {
    if (!vbtVisionAvailable) return;
    setExtractingPreview(true);
    try {
      const frame = await extractVbtPreviewFrame(uri, Math.max(0, Math.round(timeMs)));
      cleanVbtPreviewCache(frame.uri);
      setPreview(frame);
      setPreviewTimeMs(Math.max(0, Math.round(timeMs)));
    } catch {
      // Keep previous preview if seeking fails.
    } finally {
      setExtractingPreview(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void (async () => {
        const [allEx, allPresets] = await Promise.all([listExercises(), listCalibrationPresets()]);
        if (!active) return;
        setExercises(allEx.filter((e) => !e.archived));
        setPresets(allPresets);

        let exId = paramExerciseId ?? 'pull-up';

        if (reanalyzeSessionId) {
          const existing = await getVbtSession(reanalyzeSessionId);
          if (existing && active) {
            exId = existing.exerciseId;
            setWorkoutId(existing.workoutId);
            setApparatusId(existing.apparatusId);
            setExternalLoadText(String(existing.externalLoadKg));
            if (existing.bodyweightKg !== null) setBodyweightText(String(existing.bodyweightKg));
            setCalibMode(existing.calibrationMode);
            setFilterMethod(existing.filterMethod);
            if (existing.videoUri && vbtVideoExists(existing.videoFileName)) {
              setVideoUri(existing.videoUri);
              void loadPreviewAt(existing.videoUri, 0);
            }
          }
        } else if (paramSetId) {
          const ctx = await getSetVbtContext(paramSetId);
          if (ctx && active) {
            exId = ctx.exerciseId;
            setWorkoutId(ctx.workoutId);
            setApparatusId(ctx.apparatusId);
            setExternalLoadText(String(ctx.addedLoadKg));
            if (ctx.bodyweightKg !== null) setBodyweightText(String(ctx.bodyweightKg));
          }
        }

        setSelectedExerciseId(exId);
        const cfg = await getVbtExerciseConfig(exId);
        if (active) {
          setConfig(cfg);
          setTrackingTarget(cfg.trackingTarget);
          setTrackedPoint(cfg.preferredTrackedPoint);
          setFilterMethod(cfg.filterMethod);
          if (cfg.trackingTarget !== 'anatomical') {
            setCanvasTab('target');
          }
        }
      })();
      return () => {
        active = false;
      };
    }, [paramExerciseId, paramSetId, reanalyzeSessionId, loadPreviewAt]),
  );

  const selectExercise = async (id: string) => {
    setSelectedExerciseId(id);
    setPickerOpen(false);
    setExerciseSearch('');
    const cfg = await getVbtExerciseConfig(id);
    setConfig(cfg);
    setTrackingTarget(cfg.trackingTarget);
    setTrackedPoint(cfg.preferredTrackedPoint);
    setFilterMethod(cfg.filterMethod);
  };

  const filteredExercises = useMemo(() => {
    const q = exerciseSearch.trim().toLowerCase();
    const list = q ? exercises.filter((e) => e.name.toLowerCase().includes(q)) : exercises;
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [exercises, exerciseSearch]);
  const exercisePage = usePaged(filteredExercises, 20);

  const frameWidth = preview?.width ?? importedTrack?.width ?? 720;
  const frameHeight = preview?.height ?? importedTrack?.height ?? 1280;

  const calibrationInput = useMemo<CalibrationInput>(() => {
    const tilt = Number(cameraTiltText);
    return {
      mode: calibMode,
      frameWidth,
      frameHeight,
      p1,
      p2,
      knownLengthMm: Number(knownLengthMm) || undefined,
      plateDiameterMm: Number(plateDiameterMm) || undefined,
      athleteHeightCm: Number(athleteHeightCm) || undefined,
      anatomicalSpanPx: Math.round(frameHeight * 0.25),
      anatomicalSegment,
      cameraTiltDeg: Number.isFinite(tilt) ? tilt : 0,
    };
  }, [calibMode, frameWidth, frameHeight, p1, p2, knownLengthMm, plateDiameterMm, athleteHeightCm, anatomicalSegment, cameraTiltText]);

  const calibrationPreview = useMemo(() => resolveCalibration(calibrationInput), [calibrationInput]);

  const pickVideo = async (source: 'camera' | 'library') => {
    try {
      if (source === 'camera') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          alertPermissionDenied(t, t('formCheck.permissionTitle'), t('formCheck.permissionBody'), permission);
          return;
        }
      }
      const res =
        source === 'camera'
          ? await ImagePicker.launchCameraAsync({ mediaTypes: ['videos'], videoMaxDuration: 60, videoQuality: ImagePicker.UIImagePickerControllerQualityType.IFrame1280x720 })
          : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], videoQuality: ImagePicker.UIImagePickerControllerQualityType.IFrame1280x720 });
      if (res.canceled || !res.assets[0]) return;
      const asset = res.assets[0];
      setImportedTrack(null);
      setVideoUri(asset.uri);
      if (vbtVisionAvailable) {
        await loadPreviewAt(asset.uri, 0);
      } else {
        setPreview({ uri: '', width: asset.width || 720, height: asset.height || 1280, durationMs: asset.duration ?? 0 });
        setPreviewTimeMs(0);
      }
    } catch (err) {
      if (isPickerUnavailableError(err)) {
        Alert.alert(t('common.pickerRestartTitle'), t('common.pickerRestart'));
      } else {
        Alert.alert(t('vbt.analyzeVideo'), err instanceof Error ? err.message : String(err));
      }
    }
  };

  const importTrack = async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/json', 'public.json'], copyToCacheDirectory: true });
      if (picked.canceled || !picked.assets[0]) return;
      const text = await new File(picked.assets[0].uri).text();
      const parsed = JSON.parse(text) as VbtRawTrack;
      if (!parsed || !Array.isArray(parsed.frames) || parsed.frames.length < 2) {
        throw new Error(t('vbt.invalidTrackJson'));
      }
      setVideoUri(null);
      setPreview(null);
      setImportedTrack(parsed);
      setToast(t('vbt.trackImported', { count: parsed.frames.length }));
    } catch (err) {
      Alert.alert(t('vbt.importTrackJson'), err instanceof Error ? err.message : String(err));
    }
  };

  const applyPreset = (preset: VbtCalibrationPreset) => {
    setCalibMode(preset.mode as CalibrationMode);
    if (preset.p1X !== null && preset.p1Y !== null) setP1({ xNorm: preset.p1X, yNorm: preset.p1Y });
    if (preset.p2X !== null && preset.p2Y !== null) setP2({ xNorm: preset.p2X, yNorm: preset.p2Y });
    if (preset.referenceLengthMm !== null) setKnownLengthMm(String(preset.referenceLengthMm));
    if (preset.plateDiameterMm !== null) setPlateDiameterMm(String(preset.plateDiameterMm));
    if (preset.athleteHeightCm !== null) setAthleteHeightCm(String(preset.athleteHeightCm));
    if (preset.cameraTiltDeg !== null) setCameraTiltText(String(preset.cameraTiltDeg));
    setPresetSheetOpen(false);
    setToast(t('vbt.presetApplied', { name: preset.name }));
  };

  const saveCurrentPreset = async () => {
    if (!presetName.trim()) return;
    if (calibrationPreview.validity === 'invalid' || calibrationPreview.validity === 'uncalibrated') {
      Alert.alert(t('vbt.calibrationSection'), t('vbt.calibInvalidPreset'));
      return;
    }
    await saveCalibrationPreset({
      name: presetName.trim(),
      exerciseId: selectedExerciseId,
      apparatusId,
      mode: calibrationPreview.mode,
      pixelsPerMeter: calibrationPreview.pixelsPerMeter,
      referenceLengthMm: Number(knownLengthMm) || null,
      p1X: p1.xNorm,
      p1Y: p1.yNorm,
      p2X: p2.xNorm,
      p2Y: p2.yNorm,
      plateDiameterMm: Number(plateDiameterMm) || null,
      athleteHeightCm: Number(athleteHeightCm) || null,
      cameraTiltDeg: Number(cameraTiltText) || 0,
      validity: calibrationPreview.validity,
    });
    setPresetName('');
    setPresets(await listCalibrationPresets());
    setToast(t('vbt.presetSaved'));
  };

  const submitAnalysis = (inBackground: boolean) => {
    if (!config) return;
    if (!importedTrack && !videoUri) {
      Alert.alert(t('vbt.analyzeVideo'), t('vbt.selectVideoFirst'));
      return;
    }
    const activeConfig: StoredVbtExerciseConfig = {
      ...config,
      trackingTarget,
      preferredTrackedPoint:
        trackingTarget === 'equipment'
          ? 'barbell_plate'
          : trackingTarget === 'marker'
            ? 'visual_marker'
            : trackedPoint,
      filterMethod,
    };
    const extLoad = Number(externalLoadText) || 0;
    const bw = Number(bodyweightText);
    const validBw = Number.isFinite(bw) && bw > 20 ? bw : null;
    const netLoad = validBw !== null || extLoad > 0 ? (validBw ?? 0) + extLoad : null;

    const jobId = enqueueVbtJob({
      exerciseId: selectedExerciseId,
      exerciseName: currentExerciseName,
      reanalyzeSessionId: reanalyzeSessionId ?? null,
      setId: paramSetId ?? null,
      workoutId,
      apparatusId,
      sourceVideoUri: videoUri,
      importedTrack,
      calibrationInput,
      config: activeConfig,
      inferenceOptions: {
        maxFps: fastMode ? 30 : 60,
        trackEquipment: trackingTarget !== 'anatomical',
        seedXNorm: seed.xNorm,
        seedYNorm: seed.yNorm,
        seedRadiusNorm,
        equipmentSource: trackingTarget === 'marker' ? 'marker' : 'equipment',
      },
      externalLoadKg: extLoad,
      bodyweightKg: validBw,
      netLoadKg: netLoad,
      saveTargetAsDefault,
    });

    if (inBackground) {
      goBack();
    } else {
      setWatchedJobId(jobId);
    }
  };

  const currentExerciseName = exercises.find((e) => e.id === selectedExerciseId)?.name ?? selectedExerciseId;
  const hasMedia = Boolean(importedTrack || videoUri);
  const isWatchingActive = Boolean(watchedJob && isVbtJobActive(watchedJob));
  const canRun = Boolean(importedTrack || (videoUri && vbtVisionAvailable)) && !isWatchingActive;
  const maxCanvasW = Math.max(200, windowWidth - 64);

  const needsCalibCanvas = calibMode !== 'none' && calibMode !== 'anatomical_fallback';
  const needsSeedCanvas = trackingTarget !== 'anatomical';
  const showInteractiveCanvas = Boolean(preview && (needsCalibCanvas || needsSeedCanvas));
  const activeCanvasMode: 'line' | 'plate' | 'seed' =
    needsSeedCanvas && (!needsCalibCanvas || canvasTab === 'target')
      ? 'seed'
      : calibMode === 'weight_plate'
        ? 'plate'
        : 'line';

  return (
    <Screen
      overlay={<Toast message={toast} onHide={() => setToast(null)} />}
      footer={
        isWatchingActive && watchedJob ? (
          <>
            <FooterAction
              icon="arrow-back"
              label={t('vbt.bgContinueInBackground')}
              onPress={() => {
                setWatchedJobId(null);
                goBack();
              }}
            />
            <FooterAction
              secondary
              label={t('vbt.cancel')}
              onPress={() => {
                cancelVbtJob(watchedJob.id);
                setWatchedJobId(null);
              }}
            />
          </>
        ) : (
          <>
            <FooterAction
              icon="speedometer-outline"
              label={reanalyzeSessionId ? t('vbt.reanalyzeVideo') : t('vbt.runAnalysis')}
              disabled={!canRun}
              onPress={() => submitAnalysis(true)}
            />
            <FooterAction
              icon="hourglass-outline"
              secondary
              label={t('vbt.bgStayAndWait')}
              disabled={!canRun}
              onPress={() => submitAnalysis(false)}
            />
          </>
        )
      }
    >
      <PageHeading
        title={reanalyzeSessionId ? t('vbt.reanalyzeVideo') : t('vbt.analyzeVideo')}
        subtitle={currentExerciseName}
      />

      {isWatchingActive && watchedJob ? (
        <Card style={[styles.progressCard, { borderColor: palette.accent }]}>
          <ActivityIndicator color={palette.accentStrong} />
          <View style={styles.sectionBlock}>
            <Body>
              {watchedJob.status === 'queued'
                ? t('vbt.bgQueuedStage')
                : watchedJob.status === 'saving'
                  ? t('vbt.bgSavingStage')
                  : watchedJob.status === 'decoding'
                    ? t('vbt.decodingStage')
                    : t('vbt.analyzingStage', {
                        done: watchedJob.doneFrames,
                        total: watchedJob.estimatedTotalFrames || '?',
                      })}
            </Body>
            <Body>{t('vbt.bgSafeToLeaveHint')}</Body>
          </View>
        </Card>
      ) : activeBgCount > 0 ? (
        <Card style={[styles.progressCard, { borderColor: palette.accent }]}>
          <ActivityIndicator color={palette.accentStrong} />
          <Body>{t('vbt.bgActiveQueueNote', { count: activeBgCount })}</Body>
        </Card>
      ) : null}

      {/* Step 1: Exercise & Video Source */}
      <Card style={styles.cardGap}>
        {!paramSetId && !reanalyzeSessionId ? (
          <View style={styles.sectionBlock}>
            <Label>{t('vbt.selectExercise')}</Label>
            <ActionButton secondary label={currentExerciseName} onPress={() => setPickerOpen(true)} />
          </View>
        ) : null}

        <Heading>{t('vbt.videoSection')}</Heading>
        <Body>{t('vbt.framingTip')}</Body>
        {!vbtVisionAvailable ? <Body>{t('vbt.nativeOnlyNote')}</Body> : null}
        {!reanalyzeSessionId ? (
          <View style={styles.btnRow}>
            <ActionButton icon="videocam-outline" label={t('vbt.recordVideo')} onPress={() => void pickVideo('camera')} />
            <ActionButton icon="folder-open-outline" secondary label={t('vbt.pickVideo')} onPress={() => void pickVideo('library')} />
            <ActionButton icon="document-outline" secondary label={t('vbt.importTrackJson')} onPress={() => void importTrack()} />
          </View>
        ) : (
          <Tag color={palette.accent}>{t('vbt.reanalyzeLoadedNotice')}</Tag>
        )}
        {extractingPreview ? (
          <View style={styles.progressCard}>
            <ActivityIndicator color={palette.accentStrong} />
            <Body>{t('vbt.loadingPreviewFrame')}</Body>
          </View>
        ) : null}
        {importedTrack ? (
          <Tag color={palette.success}>{t('vbt.trackImported', { count: importedTrack.frames.length })}</Tag>
        ) : null}
      </Card>

      {/* Step 2: Pinpoint Target & Calibration (shown cleanly once media is loaded, or always accessible) */}
      {hasMedia ? (
        <>
          <Card style={styles.cardGap}>
            <Heading>{t('vbt.targetSection')}</Heading>
            <SegmentedControl<TrackingTarget>
              value={trackingTarget}
              onChange={(next) => {
                setTrackingTarget(next);
                if (next !== 'anatomical') {
                  setCanvasTab('target');
                } else if (config) {
                  setTrackedPoint(
                    config.trackingTarget === 'anatomical'
                      ? config.preferredTrackedPoint
                      : ARCHETYPE_DEFAULTS[config.archetype].preferredTrackedPoint,
                  );
                }
              }}
              options={[
                { value: 'anatomical', label: t('vbt.trackingTargets.anatomical') },
                { value: 'equipment', label: t('vbt.trackingTargets.equipment') },
                { value: 'marker', label: t('vbt.trackingTargets.marker') },
              ]}
            />

            {trackingTarget === 'anatomical' ? (
              <BodyPartSelector value={trackedPoint} onChange={setTrackedPoint} />
            ) : (
              <View style={styles.sectionBlock}>
                <Body>{t('vbt.equipmentSeedHint')}</Body>
                <Label>{t('vbt.roiRadiusLabel')}</Label>
                <View style={styles.chipWrap}>
                  {ROI_RADIUS_CHOICES.map((r) => (
                    <Chip
                      key={r}
                      label={`${Math.round(r * 100)}%`}
                      selected={Math.abs(seedRadiusNorm - r) < 0.005}
                      onPress={() => setSeedRadiusNorm(r)}
                    />
                  ))}
                </View>
              </View>
            )}

            <SwitchRow
              title={t('vbt.saveTargetAsDefault')}
              subtitle={formatTrackedPointLabel(
                trackingTarget === 'equipment'
                  ? 'barbell_plate'
                  : trackingTarget === 'marker'
                    ? 'visual_marker'
                    : trackedPoint,
                t,
              )}
              value={saveTargetAsDefault}
              onChange={setSaveTargetAsDefault}
            />
          </Card>

          <Card style={styles.cardGap}>
            <Heading>{t('vbt.calibrationSection')}</Heading>
            <GuidedCalibrationPanel
              calibMode={calibMode}
              onChangeMode={setCalibMode}
              knownLengthMm={knownLengthMm}
              onChangeKnownLengthMm={setKnownLengthMm}
              plateDiameterMm={plateDiameterMm}
              onChangePlateDiameterMm={setPlateDiameterMm}
              athleteHeightCm={athleteHeightCm}
              onChangeAthleteHeightCm={setAthleteHeightCm}
              anatomicalSegment={anatomicalSegment}
              onChangeAnatomicalSegment={setAnatomicalSegment}
              cameraTiltText={cameraTiltText}
              onChangeCameraTiltText={setCameraTiltText}
              calibrationPreview={calibrationPreview}
              onOpenPresets={() => setPresetSheetOpen(true)}
              showAdvancedTilt
            />

            {/* Unified single interactive canvas for both calibration & equipment ROI */}
            {showInteractiveCanvas && preview ? (
              <View style={styles.sectionBlock}>
                {needsCalibCanvas && needsSeedCanvas ? (
                  <SegmentedControl<'calibrate' | 'target'>
                    value={canvasTab}
                    onChange={setCanvasTab}
                    options={[
                      { value: 'calibrate', label: t('vbt.canvasTabCalibrate') },
                      { value: 'target', label: t('vbt.canvasTabTarget') },
                    ]}
                  />
                ) : null}

                {videoUri && vbtVisionAvailable && preview.durationMs > 500 ? (
                  <View style={styles.frameRow}>
                    <ActionButton
                      compact
                      secondary
                      label="−0.5s"
                      disabled={extractingPreview || previewTimeMs <= 0}
                      onPress={() => void loadPreviewAt(videoUri, Math.max(0, previewTimeMs - 500))}
                    />
                    <ActionButton
                      compact
                      secondary
                      label="0.0s"
                      disabled={extractingPreview || previewTimeMs === 0}
                      onPress={() => void loadPreviewAt(videoUri, 0)}
                    />
                    <ActionButton
                      compact
                      secondary
                      label="+0.5s"
                      disabled={extractingPreview || previewTimeMs >= preview.durationMs - 200}
                      onPress={() => void loadPreviewAt(videoUri, Math.min(preview.durationMs, previewTimeMs + 500))}
                    />
                    <Text style={[styles.statusText, { color: palette.textMuted }]}>
                      {`${(previewTimeMs / 1000).toFixed(1)}s`}
                    </Text>
                  </View>
                ) : null}

                {activeCanvasMode === 'seed' && previewTimeMs > 0 ? (
                  <Tag color={palette.warning}>{t('vbt.seedFrameZeroNote')}</Tag>
                ) : null}

                <Body>{activeCanvasMode === 'seed' ? t('vbt.equipmentSeedHint') : t('vbt.calibDragHint')}</Body>
                <CalibrationCanvas
                  uri={preview.uri}
                  imageWidth={preview.width}
                  imageHeight={preview.height}
                  maxWidth={maxCanvasW}
                  mode={activeCanvasMode}
                  p1={p1}
                  p2={p2}
                  seed={seed}
                  seedRadiusNorm={seedRadiusNorm}
                  onChangePoints={(np1, np2) => {
                    setP1(np1);
                    setP2(np2);
                  }}
                  onChangeSeed={setSeed}
                />
              </View>
            ) : null}
          </Card>
        </>
      ) : null}

      {/* Step 3: Load & Advanced Options (progressive disclosure) */}
      <Card style={styles.cardGap}>
        <View style={styles.calibHeader}>
          <Heading>{t('vbt.loadAndAdvanced')}</Heading>
          <ActionButton
            compact
            secondary
            label={advancedOpen ? t('vbt.hideAdvanced') : t('vbt.showAdvanced')}
            onPress={() => setAdvancedOpen((v) => !v)}
          />
        </View>
        {advancedOpen ? (
          <>
            <View style={styles.btnRow}>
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

            <Label>{t('vbt.filterMethod')}</Label>
            <View style={styles.chipWrap}>
              {(['butterworth', 'savitzky_golay', 'one_euro'] as FilterMethod[]).map((fm) => (
                <Chip
                  key={fm}
                  label={t(`vbt.filters.${fm}`)}
                  selected={filterMethod === fm}
                  onPress={() => setFilterMethod(fm)}
                />
              ))}
            </View>
            <SwitchRow
              title={t('vbt.fastMode30Fps')}
              subtitle={t('vbt.fastMode30FpsBody')}
              value={fastMode}
              onChange={(val) => {
                setFastMode(val);
                writeVbtFastMode(val);
              }}
            />
          </>
        ) : (
          <Body>
            {`${t('vbt.externalLoad')}: ${externalLoadText || '0'} kg · ${t(`vbt.filters.${filterMethod}`)}${fastMode ? ' · 30 fps' : ' · 60 fps'}`}
          </Body>
        )}
      </Card>

      {/* Searchable Exercise Picker Sheet */}
      <Sheet visible={pickerOpen} onClose={() => setPickerOpen(false)} title={t('vbt.selectExercise')}>
        <TextField
          value={exerciseSearch}
          onChangeText={setExerciseSearch}
          placeholder={t('stats.search')}
          clearable
        />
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

      {/* Standardized Calibration Presets Sheet */}
      <Sheet visible={presetSheetOpen} onClose={() => setPresetSheetOpen(false)} title={t('vbt.calibrationSection')}>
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
        <TextField label={t('vbt.calibPresetName')} placeholder={t('vbt.calibPresetPlaceholder')} value={presetName} onChangeText={setPresetName} />
        <ActionButton label={t('vbt.calibSavePreset')} onPress={() => void saveCurrentPreset()} />
      </Sheet>
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  cardGap: { gap: 12 },
  sectionBlock: { gap: 8 },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  frameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  halfField: { flexGrow: 1, flexShrink: 1, flexBasis: 140 },
  calibHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  statusText: { fontFamily: fonts.mono, fontSize: 13 },
  progressCard: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
