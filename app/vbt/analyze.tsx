import * as Crypto from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, StyleSheet, useWindowDimensions, View } from 'react-native';
import {
  analyzeVbtTrack,
  resolveCalibration,
  type CalibrationInput,
  type CalibrationMode,
  type CalibrationPoint,
  type FilterMethod,
  type VbtRawTrack,
} from '../../src/domain/vbt';
import type { Exercise } from '../../src/db/schema';
import { listExercises } from '../../src/features/exercises/repository';
import { CalibrationCanvas } from '../../src/features/vbt/components/CalibrationCanvas';
import { GuidedCalibrationPanel } from '../../src/features/vbt/components/GuidedCalibrationPanel';
import { readVbtFastMode, writeVbtFastMode } from '../../src/features/vbt/preferences';
import {
  getSetVbtContext,
  getVbtExerciseConfig,
  listCalibrationPresets,
  saveCalibrationPreset,
  saveVbtSession,
  type StoredVbtExerciseConfig,
  type VbtCalibrationPreset,
} from '../../src/features/vbt/repository';
import { copyVbtVideo } from '../../src/features/vbt/storage';
import {
  cancelVbtVideoInference,
  extractVbtPreviewFrame,
  runVbtVideoInference,
  vbtVisionAvailable,
} from '../../src/features/vbt/videoRunner';
import {
  ActionButton,
  Body,
  Card,
  Chip,
  FooterAction,
  Heading,
  Label,
  PageHeading,
  Screen,
  Sheet,
  SwitchRow,
  Text,
  TextField,
} from '../../src/shared/components/ui';
import { alertPermissionDenied } from '../../src/shared/media/permissionDenied';
import { isPickerUnavailableError } from '../../src/shared/media/pickerErrors';
import { useTheme } from '../../src/shared/theme/ThemeProvider';
import { fonts } from '../../src/shared/theme/typography';
import { useScaledStyles } from '../../src/shared/theme/useScaledStyles';

const DEFAULT_P1: CalibrationPoint = { xNorm: 0.28, yNorm: 0.25 };
const DEFAULT_P2: CalibrationPoint = { xNorm: 0.28, yNorm: 0.55 };
const DEFAULT_SEED: CalibrationPoint = { xNorm: 0.5, yNorm: 0.5 };

export default function VbtAnalyzeScreen() {
  const styles = useScaledStyles(baseStyles);
  const { exerciseId: paramExerciseId, setId: paramSetId, workoutId: paramWorkoutId } = useLocalSearchParams<{
    exerciseId?: string;
    setId?: string;
    workoutId?: string;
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
  const [importedTrack, setImportedTrack] = useState<VbtRawTrack | null>(null);

  const [externalLoadText, setExternalLoadText] = useState('0');
  const [bodyweightText, setBodyweightText] = useState('');

  const [calibMode, setCalibMode] = useState<CalibrationMode>('two_point');
  const [p1, setP1] = useState<CalibrationPoint>(DEFAULT_P1);
  const [p2, setP2] = useState<CalibrationPoint>(DEFAULT_P2);
  const [knownLengthMm, setKnownLengthMm] = useState('1000');
  const [plateDiameterMm, setPlateDiameterMm] = useState('450');
  const [athleteHeightCm, setAthleteHeightCm] = useState('175');
  const [anatomicalSegment, setAnatomicalSegment] = useState<'torso' | 'upper_arm' | 'forearm'>('torso');
  const [cameraTiltText, setCameraTiltText] = useState('0');

  const [seed, setSeed] = useState<CalibrationPoint>(DEFAULT_SEED);
  const [filterMethod, setFilterMethod] = useState<FilterMethod>('butterworth');
  const [fastMode, setFastMode] = useState(readVbtFastMode);
  const [presetSheetOpen, setPresetSheetOpen] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [progress, setProgress] = useState<{ stage: string; doneFrames: number; estimatedTotalFrames: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void (async () => {
        const [allEx, allPresets] = await Promise.all([listExercises(), listCalibrationPresets()]);
        if (!active) return;
        setExercises(allEx.filter((e) => !e.archived));
        setPresets(allPresets);

        let exId = paramExerciseId ?? 'pull-up';
        if (paramSetId) {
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
          setFilterMethod(cfg.filterMethod);
        }
      })();
      return () => {
        active = false;
      };
    }, [paramExerciseId, paramSetId]),
  );

  const selectExercise = async (id: string) => {
    setSelectedExerciseId(id);
    setPickerOpen(false);
    const cfg = await getVbtExerciseConfig(id);
    setConfig(cfg);
    setFilterMethod(cfg.filterMethod);
  };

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
    setError(null);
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
        const frame = await extractVbtPreviewFrame(asset.uri, 400);
        setPreview(frame);
      } else {
        setPreview({ uri: '', width: asset.width || 720, height: asset.height || 1280, durationMs: asset.duration ?? 0 });
      }
    } catch (err) {
      if (isPickerUnavailableError(err)) {
        Alert.alert(t('common.pickerRestartTitle'), t('common.pickerRestart'));
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
    }
  };

  const importTrack = async () => {
    setError(null);
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/json', 'public.json'], copyToCacheDirectory: true });
      if (picked.canceled || !picked.assets[0]) return;
      const text = await new File(picked.assets[0].uri).text();
      const parsed = JSON.parse(text) as VbtRawTrack;
      if (!parsed || !Array.isArray(parsed.frames) || parsed.frames.length < 2) {
        throw new Error('Invalid VBT raw track JSON');
      }
      setVideoUri(null);
      setPreview(null);
      setImportedTrack(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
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
  };

  const saveCurrentPreset = async () => {
    if (!presetName.trim()) return;
    await saveCalibrationPreset({
      name: presetName,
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
  };

  const runAnalysis = async () => {
    if (!config) return;
    setError(null);
    try {
      let track = importedTrack;
      let storedVideoFileName: string | null = null;

      if (!track) {
        if (!videoUri) {
          setError('Select or record a video first.');
          return;
        }
        setProgress({ stage: 'decoding', doneFrames: 0, estimatedTotalFrames: 0 });
        track = await runVbtVideoInference(
          videoUri,
          {
            maxFps: fastMode ? 30 : 60,
            trackEquipment: config.trackingTarget !== 'anatomical',
            seedXNorm: seed.xNorm,
            seedYNorm: seed.yNorm,
            seedRadiusNorm: 0.045,
            equipmentSource: config.trackingTarget === 'marker' ? 'marker' : 'equipment',
          },
          (p) => setProgress(p),
        );
        storedVideoFileName = `${Crypto.randomUUID()}.mp4`;
        await copyVbtVideo(videoUri, storedVideoFileName).catch(() => {
          storedVideoFileName = null;
        });
      }

      const activeConfig = { ...config, filterMethod };
      const analysis = analyzeVbtTrack(track, calibrationInput, activeConfig);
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
        videoFileName: storedVideoFileName,
        rawTrack: track,
        analysis,
      });

      setProgress(null);
      router.replace({ pathname: '/vbt/session/[id]', params: { id: sessionId } } as never);
    } catch (err) {
      setProgress(null);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const currentExerciseName = exercises.find((e) => e.id === selectedExerciseId)?.name ?? selectedExerciseId;
  const canRun = Boolean(importedTrack || (videoUri && vbtVisionAvailable)) && !progress;
  const maxCanvasW = Math.max(200, windowWidth - 64);

  return (
    <Screen
      footer={
        progress ? (
          <FooterAction
            secondary
            label={t('vbt.cancel')}
            onPress={() => {
              cancelVbtVideoInference();
              setProgress(null);
            }}
          />
        ) : (
          <FooterAction
            icon="speedometer-outline"
            label={t('vbt.runAnalysis')}
            disabled={!canRun}
            onPress={() => void runAnalysis()}
          />
        )
      }
    >
      <PageHeading title={t('vbt.analyzeVideo')} subtitle={currentExerciseName} />

      {!paramSetId ? (
        <Card style={styles.cardGap}>
          <Label>{t('vbt.selectExercise')}</Label>
          <ActionButton secondary label={currentExerciseName} onPress={() => setPickerOpen(true)} />
        </Card>
      ) : null}

      <Card style={styles.cardGap}>
        <Heading>{t('vbt.videoSection')}</Heading>
        <Body>{t('vbt.framingTip')}</Body>
        {!vbtVisionAvailable ? <Body>{t('vbt.nativeOnlyNote')}</Body> : null}
        <View style={styles.btnRow}>
          <ActionButton icon="videocam-outline" label={t('vbt.recordVideo')} onPress={() => void pickVideo('camera')} />
          <ActionButton icon="folder-open-outline" secondary label={t('vbt.pickVideo')} onPress={() => void pickVideo('library')} />
          <ActionButton icon="document-outline" secondary label={t('vbt.importTrackJson')} onPress={() => void importTrack()} />
        </View>
      </Card>

      <Card style={styles.cardGap}>
        <Heading>{t('vbt.loadSection')}</Heading>
        <View style={styles.btnRow}>
          <View style={styles.halfField}>
            <TextField label={t('vbt.externalLoad')} keyboardType="numeric" value={externalLoadText} onChangeText={setExternalLoadText} />
          </View>
          <View style={styles.halfField}>
            <TextField label={t('vbt.bodyweight')} keyboardType="numeric" value={bodyweightText} onChangeText={setBodyweightText} placeholder="Optional" />
          </View>
        </View>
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

        {preview && calibMode !== 'none' && calibMode !== 'anatomical_fallback' ? (
          <>
            <Body>{t('vbt.calibDragHint')}</Body>
            <CalibrationCanvas
              uri={preview.uri}
              imageWidth={preview.width}
              imageHeight={preview.height}
              maxWidth={maxCanvasW}
              mode={calibMode === 'weight_plate' ? 'plate' : 'line'}
              p1={p1}
              p2={p2}
              onChangePoints={(np1, np2) => {
                setP1(np1);
                setP2(np2);
              }}
            />
          </>
        ) : null}

        {preview && config && config.trackingTarget !== 'anatomical' ? (
          <>
            <Body>{t('vbt.equipmentSeedHint')}</Body>
            <CalibrationCanvas
              uri={preview.uri}
              imageWidth={preview.width}
              imageHeight={preview.height}
              maxWidth={maxCanvasW}
              mode="seed"
              p1={p1}
              p2={p2}
              seed={seed}
              onChangeSeed={setSeed}
            />
          </>
        ) : null}
      </Card>

      <Card style={styles.cardGap}>
        <Heading>{t('vbt.processingSection')}</Heading>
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
      </Card>

      {progress ? (
        <Card style={styles.progressCard}>
          <ActivityIndicator color={palette.accentStrong} />
          <Body>
            {progress.stage === 'decoding'
              ? t('vbt.decodingStage')
              : t('vbt.analyzingStage', { done: progress.doneFrames, total: progress.estimatedTotalFrames || '?' })}
          </Body>
        </Card>
      ) : null}

      {error ? (
        <Card style={{ borderColor: palette.warning }}>
          <Text style={{ color: palette.warning }}>{error}</Text>
        </Card>
      ) : null}

      <Sheet visible={pickerOpen} onClose={() => setPickerOpen(false)} title={t('vbt.selectExercise')}>
        {exercises.slice(0, 40).map((ex) => (
          <ActionButton key={ex.id} secondary label={ex.name} onPress={() => void selectExercise(ex.id)} />
        ))}
      </Sheet>

      <Sheet visible={presetSheetOpen} onClose={() => setPresetSheetOpen(false)} title={t('vbt.calibrationSection')}>
        {presets.map((p) => (
          <ActionButton
            key={p.id}
            secondary
            label={`${p.name} (${p.pixelsPerMeter ? `${Math.round(p.pixelsPerMeter)} px/m` : t(`vbt.calibModes.${p.mode}`)})`}
            onPress={() => applyPreset(p)}
          />
        ))}
        <TextField label={t('vbt.calibPresetName')} placeholder={t('vbt.calibPresetPlaceholder')} value={presetName} onChangeText={setPresetName} />
        <ActionButton label={t('vbt.calibSavePreset')} onPress={() => void saveCurrentPreset()} />
      </Sheet>
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  cardGap: { gap: 12 },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  halfField: { flexGrow: 1, flexShrink: 1, flexBasis: 140 },
  calibHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  statusText: { fontFamily: fonts.mono, fontSize: 13 },
  progressCard: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
