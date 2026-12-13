import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import {
  ARCHETYPE_DEFAULTS,
  defaultConfigForExercise,
  type FilterMethod,
  type TrackingTarget,
  type VbtArchetype,
  type VbtGesturePreset,
  type VbtHandGestureConfig,
} from '../../src/domain/vbt';
import type { Exercise } from '../../src/db/schema';
import { listExercises } from '../../src/features/exercises/repository';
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
import { ShowMore, usePaged } from '../../src/shared/components/paging';
import { MIN_TOUCH_TARGET } from '../../src/shared/theme/tokens';
import { useScaledStyles } from '../../src/shared/theme/useScaledStyles';

const ARCHETYPES: VbtArchetype[] = ['pull_up', 'dip', 'push_up', 'squat', 'bench_press', 'deadlift', 'custom_vertical'];
const GESTURE_PRESETS: readonly VbtGesturePreset[] = ['one_hand_toggle', 'raise_and_cross', 'wave_toggle'];
const HOLD_DURATION_CHOICES = [800, 1200, 1800] as const;
const START_DELAY_CHOICES = [0, 2, 3, 5] as const;

export default function VbtSettingsScreen() {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [configs, setConfigs] = useState<Map<string, StoredVbtExerciseConfig>>(new Map());
  const [presets, setPresets] = useState<VbtCalibrationPreset[]>([]);
  const [search, setSearch] = useState('');
  const [fastMode, setFastMode] = useState(readVbtFastMode);
  const [gestureConfig, setGestureConfig] = useState<VbtHandGestureConfig>(readVbtGestureConfig);
  const [editing, setEditing] = useState<{ exercise: Exercise; config: StoredVbtExerciseConfig } | null>(null);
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
    const list = q
      ? exercises.filter((e) => e.name.toLowerCase().includes(q))
      : exercises;
    return [...list].sort((a, b) => {
      const ae = configs.get(a.id)?.enabled ? 0 : 1;
      const be = configs.get(b.id)?.enabled ? 0 : 1;
      if (ae !== be) return ae - be;
      return a.name.localeCompare(b.name);
    });
  }, [exercises, configs, search]);

  const paged = usePaged(filtered, 20);

  const openEditor = async (exercise: Exercise) => {
    const cfg = configs.get(exercise.id) ?? (await getVbtExerciseConfig(exercise.id));
    setEditing({ exercise, config: { ...cfg } });
  };

  const saveEditing = async () => {
    if (!editing) return;
    await saveVbtExerciseConfig(editing.exercise.id, editing.config);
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
                    label={t('vbt.deleteSession')}
                    onPress={() => {
                      void deleteCalibrationPreset(p.id).then(load);
                    }}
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

      <ListGroup>
        {paged.shown.map((ex) => {
          const cfg = configs.get(ex.id);
          const enabled = Boolean(cfg?.enabled);
          return (
            <ListRow
              key={ex.id}
              icon={enabled ? 'checkmark-circle' : 'ellipse-outline'}
              title={ex.name}
              subtitle={cfg ? t(`vbt.archetypes.${cfg.archetype}`) : t('vbt.archetypes.custom_vertical')}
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

          <Label>{t('vbt.filterMethod')}</Label>
          <SegmentedControl<FilterMethod>
            value={editing.config.filterMethod}
            onChange={(filterMethod) => setEditing({ ...editing, config: { ...editing.config, filterMethod } })}
            options={[
              { value: 'butterworth', label: t('vbt.filters.butterworth') },
              { value: 'savitzky_golay', label: t('vbt.filters.savitzky_golay') },
            ]}
          />

          <Label>{t('vbt.repRulesTitle')}</Label>
          <Body>{t('vbt.repRulesBody')}</Body>
          <View style={styles.chipWrap}>
            {([75, 85, 90, 95] as const).map((pct) => (
              <Chip
                key={pct}
                label={`${pct}%`}
                selected={Math.round(editing.config.minRomRatio * 100) === pct}
                onPress={() => setEditing({ ...editing, config: { ...editing.config, minRomRatio: pct / 100 } })}
              />
            ))}
          </View>

          <View style={styles.numGrid}>
            <View style={styles.numCell}>
              <TextField
                label={t('vbt.configMinRom')}
                keyboardType="numeric"
                value={String(Math.round(editing.config.minRomRatio * 100))}
                onChangeText={(txt) => {
                  const n = Number(txt);
                  if (Number.isFinite(n) && n >= 30 && n <= 100) {
                    setEditing({ ...editing, config: { ...editing.config, minRomRatio: n / 100 } });
                  }
                }}
              />
            </View>
            <View style={styles.numCell}>
              <TextField
                label={t('vbt.configLockoutDeg')}
                keyboardType="numeric"
                value={String(Math.round(editing.config.extensionAngleDeg))}
                onChangeText={(txt) => {
                  const n = Number(txt);
                  if (Number.isFinite(n) && n >= 90 && n <= 180) {
                    setEditing({ ...editing, config: { ...editing.config, extensionAngleDeg: n } });
                  }
                }}
              />
            </View>
            <View style={styles.numCell}>
              <TextField
                label={t('vbt.configLossThreshold')}
                keyboardType="numeric"
                value={String(Math.round(editing.config.velocityLossThresholdPct))}
                onChangeText={(txt) => {
                  const n = Number(txt);
                  if (Number.isFinite(n) && n >= 5 && n <= 60) {
                    setEditing({ ...editing, config: { ...editing.config, velocityLossThresholdPct: n } });
                  }
                }}
              />
            </View>
            <View style={styles.numCell}>
              <TextField
                label={t('vbt.configCutoffHz')}
                keyboardType="numeric"
                value={String(editing.config.cutoffHz)}
                onChangeText={(txt) => {
                  const n = Number(txt);
                  if (Number.isFinite(n) && n >= 2 && n <= 15) {
                    setEditing({ ...editing, config: { ...editing.config, cutoffHz: n } });
                  }
                }}
              />
            </View>
          </View>

          <Body>{`${t('vbt.configSwingRatio')}: ${editing.config.swingThresholdRatio.toFixed(2)}`}</Body>
          <ActionButton label={t('vbt.saveConfig')} onPress={() => void saveEditing()} />
        </Sheet>
      ) : null}
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  cardGap: { gap: 12 },
  searchField: { minHeight: MIN_TOUCH_TARGET },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  numGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  numCell: { flexGrow: 1, flexShrink: 1, flexBasis: 140 },
});
