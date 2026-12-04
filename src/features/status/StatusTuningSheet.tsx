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
import { ActionButton, Body, Label, Sheet, Stepper, SwitchRow } from '../../shared/components/ui';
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

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('status.tuningTitle')}
      subtitle={t('status.tuningSubtitle')}
      body={t('status.tuningBody')}
    >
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
