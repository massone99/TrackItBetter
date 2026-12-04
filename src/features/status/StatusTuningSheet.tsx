import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import {
  DEFAULT_PHYSICAL_STATUS_CONFIG,
  normalizePhysicalStatusConfig,
  PHYSICAL_STATUS_FACTOR_IDS,
  type PhysicalStatusConfig,
  type PhysicalStatusFactorId,
} from '../../domain/physicalStatus';
import { savePhysicalStatusConfig } from './repository';
import { ActionButton, Body, Chip, Label, Sheet, Stepper, SwitchRow } from '../../shared/components/ui';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { radii, spacing } from '../../shared/theme/tokens';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';

const FACTOR_LABEL_KEYS: Record<PhysicalStatusFactorId, string> = {
  hrvMs: 'status.metricHrv',
  restingHr: 'status.metricRhr',
  perfValue: 'status.metricPerf',
  sleepHours: 'status.metricSleepHours',
  sleepQuality: 'status.metricSleepQuality',
  energy: 'status.metricEnergy',
  soreness: 'status.metricSoreness',
  stress: 'status.metricStress',
  regionalSoreness: 'status.metricRegional',
  postWorkoutWindow: 'status.metricRecoveryWindow',
  workload: 'status.metricWorkload',
};

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

const FAST_RECOVERER_PRESET: Partial<PhysicalStatusConfig> = {
  readyThreshold: 70,
  cautionThreshold: 45,
  baseRecoveryHours: 16,
  groupRecoveryPerLoad: 2.0,
  acwrHighThreshold: 1.4,
  acwrOverloadThreshold: 1.6,
};

const CONSERVATIVE_PRESET: Partial<PhysicalStatusConfig> = {
  readyThreshold: 80,
  cautionThreshold: 55,
  baseRecoveryHours: 32,
  groupRecoveryPerLoad: 3.0,
  acwrHighThreshold: 1.2,
  acwrOverloadThreshold: 1.4,
  capOnSevereRegional: true,
};

export function StatusTuningSheet({
  visible,
  initialConfig,
  onSaved,
  onClose,
}: {
  visible: boolean;
  initialConfig: PhysicalStatusConfig;
  onSaved: () => void | Promise<void>;
  onClose: () => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();

  const [draft, setDraft] = useState<PhysicalStatusConfig>(() =>
    normalizePhysicalStatusConfig(initialConfig),
  );
  const [saving, setSaving] = useState(false);

  const updateDraft = (patch: Partial<PhysicalStatusConfig>) => {
    setDraft((prev) => normalizePhysicalStatusConfig({ ...prev, ...patch }));
  };

  const updateWeight = (id: PhysicalStatusFactorId, nextWeight: number) => {
    setDraft((prev) =>
      normalizePhysicalStatusConfig({
        ...prev,
        weights: { ...prev.weights, [id]: nextWeight },
      }),
    );
  };

  const handleReset = () => {
    setDraft(normalizePhysicalStatusConfig(DEFAULT_PHYSICAL_STATUS_CONFIG));
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await savePhysicalStatusConfig(draft);
      await onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const applyPreset = (patch: Partial<PhysicalStatusConfig>) => {
    setDraft(normalizePhysicalStatusConfig({ ...DEFAULT_PHYSICAL_STATUS_CONFIG, ...patch }));
  };

  const isPreset = (patch: Partial<PhysicalStatusConfig>) => {
    const target = normalizePhysicalStatusConfig({ ...DEFAULT_PHYSICAL_STATUS_CONFIG, ...patch });
    return (
      draft.readyThreshold === target.readyThreshold &&
      draft.cautionThreshold === target.cautionThreshold &&
      draft.baseRecoveryHours === target.baseRecoveryHours &&
      draft.groupRecoveryPerLoad === target.groupRecoveryPerLoad &&
      draft.acwrHighThreshold === target.acwrHighThreshold &&
      draft.acwrOverloadThreshold === target.acwrOverloadThreshold &&
      draft.capOnSevereRegional === target.capOnSevereRegional
    );
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('status.tuningTitle')}
      subtitle={t('status.tuningSubtitle')}
      body={t('status.tuningBody')}
    >
      <View
        style={[
          styles.guideBox,
          { backgroundColor: palette.surfaceMuted, borderColor: palette.border },
        ]}
      >
        <Label>{t('status.tuningCalibrationTitle')}</Label>
        <Body>{t('status.tuningCalibrationBody')}</Body>
      </View>

      <View style={styles.section}>
        <Label>{t('status.tuningPresetsLabel')}</Label>
        <View style={styles.presetRow}>
          <Chip
            label={t('status.tuningPresetBalanced')}
            selected={isPreset(DEFAULT_PHYSICAL_STATUS_CONFIG)}
            onPress={() => applyPreset(DEFAULT_PHYSICAL_STATUS_CONFIG)}
          />
          <Chip
            label={t('status.tuningPresetFast')}
            selected={isPreset(FAST_RECOVERER_PRESET)}
            onPress={() => applyPreset(FAST_RECOVERER_PRESET)}
          />
          <Chip
            label={t('status.tuningPresetConservative')}
            selected={isPreset(CONSERVATIVE_PRESET)}
            onPress={() => applyPreset(CONSERVATIVE_PRESET)}
          />
        </View>
      </View>

      <View style={styles.section}>
        <Label>{t('status.tuningSectionVerdict')}</Label>
        <Stepper
          label={t('status.tuningReadyThreshold')}
          value={draft.readyThreshold}
          display={`${draft.readyThreshold}`}
          step={5}
          min={60}
          max={90}
          layout="column"
          onChange={(v) => updateDraft({ readyThreshold: v })}
        />
        <Body style={{ color: palette.textMuted }}>{t('status.tuningReadyHint')}</Body>
        <Stepper
          label={t('status.tuningCautionThreshold')}
          value={draft.cautionThreshold}
          display={`${draft.cautionThreshold}`}
          step={5}
          min={30}
          max={Math.min(70, draft.readyThreshold - 5)}
          layout="column"
          onChange={(v) => updateDraft({ cautionThreshold: v })}
        />
        <Body style={{ color: palette.textMuted }}>{t('status.tuningCautionHint')}</Body>
        <SwitchRow
          title={t('status.tuningCapRegional')}
          subtitle={t('status.tuningCapRegionalHint')}
          value={draft.capOnSevereRegional}
          onChange={(val) => updateDraft({ capOnSevereRegional: val })}
        />
      </View>

      <View style={[styles.section, styles.dividerTop, { borderTopColor: palette.border }]}>
        <Label>{t('status.tuningSectionRecovery')}</Label>
        <Stepper
          label={t('status.tuningSleepTarget')}
          value={Math.round(draft.sleepTargetHours * 10)}
          display={`${draft.sleepTargetHours} h`}
          step={5}
          min={55}
          max={100}
          layout="column"
          onChange={(v) => updateDraft({ sleepTargetHours: round1(v / 10) })}
        />
        <Body style={{ color: palette.textMuted }}>{t('status.tuningSleepHint')}</Body>
        <Stepper
          label={t('status.tuningBaseRecovery')}
          value={draft.baseRecoveryHours}
          display={`${draft.baseRecoveryHours} h`}
          step={4}
          min={12}
          max={48}
          layout="column"
          onChange={(v) => updateDraft({ baseRecoveryHours: v })}
        />
        <Body style={{ color: palette.textMuted }}>{t('status.tuningBaseRecoveryHint')}</Body>
        <Stepper
          label={t('status.tuningGroupPerLoad')}
          value={Math.round(draft.groupRecoveryPerLoad * 10)}
          display={`${draft.groupRecoveryPerLoad} h`}
          step={5}
          min={10}
          max={50}
          layout="column"
          onChange={(v) => updateDraft({ groupRecoveryPerLoad: round1(v / 10) })}
        />
        <Body style={{ color: palette.textMuted }}>{t('status.tuningGroupPerLoadHint')}</Body>
        <Stepper
          label={t('status.tuningAcwrHigh')}
          value={Math.round(draft.acwrHighThreshold * 10)}
          display={`${draft.acwrHighThreshold}×`}
          step={1}
          min={11}
          max={18}
          layout="column"
          onChange={(v) => updateDraft({ acwrHighThreshold: round1(v / 10) })}
        />
        <Stepper
          label={t('status.tuningAcwrOverload')}
          value={Math.round(draft.acwrOverloadThreshold * 10)}
          display={`${draft.acwrOverloadThreshold}×`}
          step={1}
          min={Math.round((draft.acwrHighThreshold + 0.1) * 10)}
          max={22}
          layout="column"
          onChange={(v) => updateDraft({ acwrOverloadThreshold: round1(v / 10) })}
        />
        <Body style={{ color: palette.textMuted }}>{t('status.tuningAcwrHint')}</Body>
      </View>

      <View style={[styles.section, styles.dividerTop, { borderTopColor: palette.border }]}>
        <Label>{t('status.tuningSectionWeights')}</Label>
        <Body>{t('status.tuningWeightsHint')}</Body>
        <View style={[styles.weightBox, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}>
          {PHYSICAL_STATUS_FACTOR_IDS.map((id) => {
            const weight = draft.weights[id];
            return (
              <Stepper
                key={id}
                label={t(FACTOR_LABEL_KEYS[id])}
                value={weight}
                display={weight === 0 ? t('status.tuningOff') : `${weight}`}
                step={2}
                min={0}
                max={40}
                layout="column"
                onChange={(v) => updateWeight(id, v)}
              />
            );
          })}
        </View>
      </View>

      <ActionButton
        label={t('common.save')}
        onPress={() => void handleSave()}
        disabled={saving}
      />
      <ActionButton
        label={t('status.tuningResetDefaults')}
        secondary
        onPress={handleReset}
      />
      <ActionButton label={t('common.cancel')} variant="ghost" onPress={onClose} />
    </Sheet>
  );
}

const baseStyles = StyleSheet.create({
  guideBox: {
    padding: spacing.sm,
    borderRadius: radii.control,
    borderWidth: 1,
    gap: spacing.xs,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  section: {
    gap: spacing.sm,
  },
  dividerTop: {
    borderTopWidth: 1,
    paddingTop: spacing.sm,
  },
  weightBox: {
    padding: spacing.sm,
    borderRadius: radii.control,
    borderWidth: 1,
    gap: spacing.sm,
  },
});
