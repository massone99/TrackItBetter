import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import {
  ARCHETYPE_DEFAULTS,
  defaultConfigForExercise,
  formatTrackedPointLabel,
  type FilterMethod,
  type TrackingTarget,
  type VbtArchetype,
  type VbtGesturePreset,
  type VbtHandGestureConfig,
} from '../../src/domain/vbt';
import type { Exercise } from '../../src/db/schema';
import { listExercises } from '../../src/features/exercises/repository';
import { BodyPartSelector } from '../../src/features/vbt/components/BodyPartSelector';
import {
  readVbtFastMode,
  readVbtGestureConfig,
  writeVbtFastMode,
  writeVbtGestureConfig,
} from '../../src/features/vbt/preferences';
import {
  deleteCalibrationPreset,
  getVbtExerciseConfig,
  listCalibrationPresets,
  listVbtExerciseConfigs,
  saveVbtExerciseConfig,
  type StoredVbtExerciseConfig,
  type VbtCalibrationPreset,
} from '../../src/features/vbt/repository';
import { ShowMore, usePaged } from '../../src/shared/components/paging';
import {
  ActionButton,
  Body,
  Card,
  Chip,
  Heading,
  IconButton,
  Label,
  ListGroup,
  ListRow,
  PageHeading,
  Screen,
  SegmentedControl,
  Sheet,
  SwitchRow,
  TextField,
  Toast,
} from '../../src/shared/components/ui';
import { HelpTopicButton } from '../../src/shared/components/Help';
import { LIST_COMPRESSED_KEY } from '../../src/shared/settings/preferences';
import { useBooleanPreference } from '../../src/shared/settings/useBooleanPreference';
import { MIN_TOUCH_TARGET } from '../../src/shared/theme/tokens';
import { useScaledStyles } from '../../src/shared/theme/useScaledStyles';

const ARCHETYPES: VbtArchetype[] = ['pull_up', 'dip', 'push_up', 'squat', 'bench_press', 'deadlift', 'custom_vertical'];
const GESTURE_PRESETS: readonly VbtGesturePreset[] = ['open_hand_camera', 'one_hand_toggle', 'raise_and_cross', 'wave_toggle'];
const HOLD_DURATION_CHOICES = [800, 1200, 1800] as const;
const START_DELAY_CHOICES = [0, 2, 3, 5] as const;

interface EditingDraft {
  exercise: Exercise;
  config: StoredVbtExerciseConfig;
  minRomText: string;
  lockoutText: string;
  lossText: string;
  cutoffText: string;
  swingText: string;
}

export default function VbtSettingsScreen() {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const [barebone, toggleBarebone] = useBooleanPreference(LIST_COMPRESSED_KEY, true);

  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [configs, setConfigs] = useState<Map<string, StoredVbtExerciseConfig>>(new Map());
  const [presets, setPresets] = useState<VbtCalibrationPreset[]>([]);
  const [search, setSearch] = useState('');
  const [enabledOnly, setEnabledOnly] = useState(false);
  const [fastMode, setFastMode] = useState(readVbtFastMode);
  const [gestureConfig, setGestureConfig] = useState<VbtHandGestureConfig>(readVbtGestureConfig);
  const [editing, setEditing] = useState<EditingDraft | null>(null);
  const [deletingPreset, setDeletingPreset] = useState<VbtCalibrationPreset | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const updateGestureConfig = (patch: Partial<VbtHandGestureConfig>) => {
    setGestureConfig((current) => {
      const next = { ...current, ...patch };
      writeVbtGestureConfig(next);
      return next;
    });
  };

  const load = useCallback(async () => {
    const [allEx, allCfg, allPresets] = await Promise.all([
      listExercises(),
      listVbtExerciseConfigs(),
      listCalibrationPresets(),
    ]);
    setExercises(allEx.filter((e) => !e.archived));
    setConfigs(new Map(allCfg.map((c) => [c.exerciseId, c])));
    setPresets(allPresets);
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = exercises.filter((e) => {
      if (enabledOnly && !configs.get(e.id)?.enabled) return false;
      if (q && !e.name.toLowerCase().includes(q)) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      const ae = configs.get(a.id)?.enabled ? 0 : 1;
      const be = configs.get(b.id)?.enabled ? 0 : 1;
      if (ae !== be) return ae - be;
      return a.name.localeCompare(b.name);
    });
  }, [exercises, configs, search, enabledOnly]);

  const paged = usePaged(filtered, 20);

  const openEditor = async (exercise: Exercise) => {
    const cfg = configs.get(exercise.id) ?? (await getVbtExerciseConfig(exercise.id));
    setEditing({
      exercise,
      config: { ...cfg },
      minRomText: String(Math.round(cfg.minRomRatio * 100)),
      lockoutText: String(Math.round(cfg.extensionAngleDeg)),
      lossText: String(Math.round(cfg.velocityLossThresholdPct)),
      cutoffText: String(cfg.cutoffHz),
      swingText: cfg.swingThresholdRatio.toFixed(2),
    });
  };

  const saveEditing = async () => {
    if (!editing) return;
    const minRom = Number(editing.minRomText);
    const lockout = Number(editing.lockoutText);
    const loss = Number(editing.lossText);
    const cutoff = Number(editing.cutoffText);
    const swing = Number(editing.swingText);

    const validated: StoredVbtExerciseConfig = {
      ...editing.config,
      minRomRatio: Number.isFinite(minRom) ? Math.max(0.3, Math.min(1, minRom / 100)) : editing.config.minRomRatio,
      extensionAngleDeg: Number.isFinite(lockout) ? Math.max(90, Math.min(180, lockout)) : editing.config.extensionAngleDeg,
      velocityLossThresholdPct: Number.isFinite(loss) ? Math.max(5, Math.min(60, loss)) : editing.config.velocityLossThresholdPct,
      cutoffHz: Number.isFinite(cutoff) ? Math.max(2, Math.min(15, cutoff)) : editing.config.cutoffHz,
      swingThresholdRatio: Number.isFinite(swing) ? Math.max(0.1, Math.min(1.0, swing)) : editing.config.swingThresholdRatio,
    };
    await saveVbtExerciseConfig(editing.exercise.id, validated);
    setEditing(null);
    setToast(t('vbt.savedConfig'));
    await load();
  };

  return (
    <Screen overlay={<Toast message={toast} onHide={() => setToast(null)} />}>
      <PageHeading title={t('vbt.settingsTitle')} subtitle={t('vbt.settingsBody')} />

      <Card>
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

      <Card style={styles.cardGap}>
        <SwitchRow
          title={t('vbt.gestures.title')}
          subtitle={t('vbt.gestures.sheetBody')}
          value={gestureConfig.enabled}
          onChange={(enabled) => updateGestureConfig({ enabled })}
        />
        {gestureConfig.enabled ? (
          <>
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
          </>
        ) : null}
      </Card>

      {presets.length > 0 ? (
        <>
          <Heading>{t('vbt.calibrationSection')}</Heading>
          <ListGroup>
            {presets.map((p) => (
              <ListRow
                key={p.id}
                icon="resize-outline"
                title={p.name}
                subtitle={`${t(`vbt.calibModes.${p.mode}`)} · ${p.pixelsPerMeter ? `${Math.round(p.pixelsPerMeter)} px/m` : '—'}`}
                trailing={
                  <IconButton
                    icon="trash-outline"
                    tone="plain"
                    label={t('vbt.deletePreset')}
                    onPress={() => setDeletingPreset(p)}
                  />
                }
              />
            ))}
          </ListGroup>
        </>
      ) : null}

      <Heading>{t('vbt.selectExercise')}</Heading>
      <TextField
        value={search}
        onChangeText={setSearch}
        placeholder={t('stats.search')}
        style={styles.searchField}
        clearable
      />
      <View style={styles.chipWrap}>
        <Chip label={t('vbt.enabledOnly')} selected={enabledOnly} onPress={() => setEnabledOnly((v) => !v)} />
        <Chip icon="list-outline" label={t('programsList.barebone')} selected={barebone} onPress={() => toggleBarebone()} />
      </View>

      <ListGroup>
        {paged.shown.map((ex) => {
          const cfg = configs.get(ex.id);
          const enabled = Boolean(cfg?.enabled);
          const subtitle = barebone
            ? undefined
            : cfg
              ? `${t(`vbt.archetypes.${cfg.archetype}`)} · ${formatTrackedPointLabel(cfg.preferredTrackedPoint, t)}`
              : t('vbt.archetypes.custom_vertical');
          return (
            <ListRow
              key={ex.id}
              icon={barebone ? undefined : enabled ? 'checkmark-circle' : 'ellipse-outline'}
              title={ex.name}
              subtitle={subtitle}
              value={enabled ? `${cfg?.velocityLossThresholdPct ?? 20}%` : undefined}
              onPress={() => void openEditor(ex)}
            />
          );
        })}
        <ShowMore remaining={paged.remaining} onPress={paged.more} />
      </ListGroup>

      {editing ? (
        <Sheet visible onClose={() => setEditing(null)} title={editing.exercise.name}>
          <SwitchRow
            title={t('vbt.configEnabled')}
            value={editing.config.enabled}
            onChange={(enabled) => setEditing({ ...editing, config: { ...editing.config, enabled } })}
          />

          <Label>{t('vbt.configArchetype')}</Label>
          <View style={styles.chipWrap}>
            {ARCHETYPES.map((arch) => (
              <Chip
                key={arch}
                label={t(`vbt.archetypes.${arch}`)}
                selected={editing.config.archetype === arch}
                onPress={() => {
                  const base = defaultConfigForExercise(editing.exercise.id, arch);
                  setEditing({
                    ...editing,
                    config: { ...editing.config, ...base, enabled: editing.config.enabled },
                    minRomText: String(Math.round(base.minRomRatio * 100)),
                    lockoutText: String(Math.round(base.extensionAngleDeg)),
                    lossText: String(Math.round(base.velocityLossThresholdPct)),
                    cutoffText: String(base.cutoffHz),
                    swingText: base.swingThresholdRatio.toFixed(2),
                  });
                }}
              />
            ))}
          </View>

          <Label>{t('vbt.configTrackingTarget')}</Label>
          <SegmentedControl<TrackingTarget>
            value={editing.config.trackingTarget}
            onChange={(trackingTarget) =>
              setEditing({
                ...editing,
                config: {
                  ...editing.config,
                  trackingTarget,
                  preferredTrackedPoint:
                    trackingTarget === 'equipment'
                      ? 'barbell_plate'
                      : trackingTarget === 'marker'
                        ? 'visual_marker'
                        : editing.config.trackingTarget === 'anatomical'
                          ? editing.config.preferredTrackedPoint
                          : ARCHETYPE_DEFAULTS[editing.config.archetype].preferredTrackedPoint,
                },
              })
            }
            options={[
              { value: 'anatomical', label: t('vbt.trackingTargets.anatomical') },
              { value: 'equipment', label: t('vbt.trackingTargets.equipment') },
              { value: 'marker', label: t('vbt.trackingTargets.marker') },
            ]}
          />

          {editing.config.trackingTarget === 'anatomical' ? (
            <BodyPartSelector
              value={editing.config.preferredTrackedPoint}
              onChange={(preferredTrackedPoint) =>
                setEditing({
                  ...editing,
                  config: { ...editing.config, preferredTrackedPoint },
                })
              }
            />
          ) : null}

          <Label>{t('vbt.filterMethod')}</Label>
          <View style={styles.chipWrap}>
            {(['butterworth', 'savitzky_golay', 'one_euro'] as FilterMethod[]).map((fm) => (
              <Chip
                key={fm}
                label={t(`vbt.filters.${fm}`)}
                selected={editing.config.filterMethod === fm}
                onPress={() => setEditing({ ...editing, config: { ...editing.config, filterMethod: fm } })}
              />
            ))}
          </View>

          <View style={styles.helpRow}>
            <Label>{t('vbt.repRulesTitle')}</Label>
            <HelpTopicButton title={t('vbt.repRulesTitle')} sections={[{ body: t('vbt.repRulesBody') }]} />
          </View>
          <View style={styles.chipWrap}>
            {([75, 85, 90, 95] as const).map((pct) => (
              <Chip
                key={pct}
                label={`${pct}%`}
                selected={editing.minRomText === String(pct)}
                onPress={() => setEditing({ ...editing, minRomText: String(pct) })}
              />
            ))}
          </View>

          <View style={styles.numGrid}>
            <View style={styles.numCell}>
              <TextField
                label={t('vbt.configMinRom')}
                keyboardType="numeric"
                value={editing.minRomText}
                onChangeText={(minRomText) => setEditing({ ...editing, minRomText })}
              />
            </View>
            <View style={styles.numCell}>
              <TextField
                label={t('vbt.configLockoutDeg')}
                keyboardType="numeric"
                value={editing.lockoutText}
                onChangeText={(lockoutText) => setEditing({ ...editing, lockoutText })}
              />
            </View>
            <View style={styles.numCell}>
              <TextField
                label={t('vbt.configLossThreshold')}
                keyboardType="numeric"
                value={editing.lossText}
                onChangeText={(lossText) => setEditing({ ...editing, lossText })}
              />
            </View>
            <View style={styles.numCell}>
              <TextField
                label={t('vbt.configCutoffHz')}
                keyboardType="numeric"
                value={editing.cutoffText}
                onChangeText={(cutoffText) => setEditing({ ...editing, cutoffText })}
              />
            </View>
            <View style={styles.numCell}>
              <TextField
                label={t('vbt.configSwingRatio')}
                keyboardType="numeric"
                value={editing.swingText}
                onChangeText={(swingText) => setEditing({ ...editing, swingText })}
              />
            </View>
          </View>

          <ActionButton label={t('vbt.saveConfig')} onPress={() => void saveEditing()} />
        </Sheet>
      ) : null}

      <Sheet
        visible={deletingPreset !== null}
        title={t('vbt.deletePreset')}
        body={t('vbt.deletePresetConfirm', { name: deletingPreset?.name ?? '' })}
        onClose={() => setDeletingPreset(null)}
      >
        <ActionButton
          variant="danger"
          icon="trash-outline"
          label={t('vbt.deletePreset')}
          onPress={() => {
            if (!deletingPreset) return;
            const id = deletingPreset.id;
            setDeletingPreset(null);
            void deleteCalibrationPreset(id).then(() => {
              setToast(t('vbt.presetDeleted'));
              return load();
            });
          }}
        />
        <ActionButton secondary label={t('common.cancel')} onPress={() => setDeletingPreset(null)} />
      </Sheet>
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  cardGap: { gap: 12 },
  searchField: { minHeight: MIN_TOUCH_TARGET },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  helpRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  numGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  numCell: { flexGrow: 1, flexShrink: 1, flexBasis: 140 },
});
