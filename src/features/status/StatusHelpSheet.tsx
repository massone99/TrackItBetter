import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import type { PhysicalStatusConfig, PhysicalStatusFactorId } from '../../domain/physicalStatus';
import { ActionButton, Body, Label, Sheet } from '../../shared/components/ui';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { radii, spacing } from '../../shared/theme/tokens';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';

export type StatusHelpTopic =
  | 'verdict'
  | 'breakdown'
  | 'groups'
  | 'workload'
  | 'mobility'
  | `factor:${PhysicalStatusFactorId}`;

function resolveTopicContent(
  topic: StatusHelpTopic,
  config: PhysicalStatusConfig,
  t: (key: string, params?: Record<string, string | number>) => string,
): { title: string; measures: string; formula: string; takeaway: string } {
  if (topic.startsWith('factor:')) {
    const factorId = topic.slice('factor:'.length) as PhysicalStatusFactorId;
    const weight = config.weights[factorId];
    return {
      title: t(`status.helpFactor_${factorId}_title`),
      measures: t(`status.helpFactor_${factorId}_measures`),
      formula: t(`status.helpFactor_${factorId}_formula`, {
        weight,
        sleepTarget: config.sleepTargetHours,
        baseHours: config.baseRecoveryHours,
        acwrOverload: config.acwrOverloadThreshold,
      }),
      takeaway: t(`status.helpFactor_${factorId}_takeaway`),
    };
  }

  return {
    title: t(`status.help_${topic}_title`),
    measures: t(`status.help_${topic}_measures`),
    formula: t(`status.help_${topic}_formula`, {
      ready: config.readyThreshold,
      caution: config.cautionThreshold,
      baseHours: config.baseRecoveryHours,
      perLoad: config.groupRecoveryPerLoad,
      acwrHigh: config.acwrHighThreshold,
      acwrOverload: config.acwrOverloadThreshold,
    }),
    takeaway: t(`status.help_${topic}_takeaway`),
  };
}

export function StatusHelpSheet({
  topic,
  config,
  onClose,
  onOpenTuning,
}: {
  topic: StatusHelpTopic | null;
  config: PhysicalStatusConfig;
  onClose: () => void;
  onOpenTuning?: () => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();

  if (!topic) return null;
  const content = resolveTopicContent(topic, config, t);

  return (
    <Sheet
      visible
      onClose={onClose}
      title={content.title}
      subtitle={t('status.helpSheetSubtitle')}
    >
      <View style={styles.section}>
        <Label>{t('status.helpWhatItMeasures')}</Label>
        <Body>{content.measures}</Body>
      </View>

      <View
        style={[
          styles.formulaBox,
          { backgroundColor: palette.surfaceMuted, borderColor: palette.border },
        ]}
      >
        <Label>{t('status.helpHowCalculated')}</Label>
        <Body>{content.formula}</Body>
      </View>

      <View style={styles.section}>
        <Label>{t('status.helpHowToUse')}</Label>
        <Body>{content.takeaway}</Body>
      </View>

      {onOpenTuning ? (
        <ActionButton
          label={t('status.tuneMechanics')}
          icon="options-outline"
          secondary
          onPress={() => {
            onClose();
            onOpenTuning();
          }}
        />
      ) : null}
      <ActionButton label={t('common.close')} onPress={onClose} />
    </Sheet>
  );
}

const baseStyles = StyleSheet.create({
  section: {
    gap: spacing.xs,
  },
  formulaBox: {
    padding: spacing.sm,
    borderRadius: radii.control,
    borderWidth: 1,
    gap: spacing.xs,
  },
});
