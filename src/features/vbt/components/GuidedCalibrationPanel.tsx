import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import type { CalibrationMode, CalibrationResult } from '../../../domain/vbt';
import {
  ActionButton,
  Body,
  Chip,
  Label,
  SegmentedControl,
  Tag,
  Text,
  TextField,
} from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';

const REFERENCE_QUICK_PICKS: { key: string; mm: string }[] = [
  { key: 'doorFrame', mm: '800' },
  { key: 'pullUpBar', mm: '900' },
  { key: 'rackUpright', mm: '1000' },
];

const PLATE_QUICK_PICKS = ['450', '350', '250'];

/**
 * Guided step-by-step spatial calibration controls shared between offline video analysis
 * and live Android VBT tracking.
 */
export function GuidedCalibrationPanel({
  calibMode,
  onChangeMode,
  knownLengthMm,
  onChangeKnownLengthMm,
  plateDiameterMm,
  onChangePlateDiameterMm,
  athleteHeightCm,
  onChangeAthleteHeightCm,
  anatomicalSegment,
  onChangeAnatomicalSegment,
  cameraTiltText,
  onChangeCameraTiltText,
  calibrationPreview,
  onOpenPresets,
  showAdvancedTilt = false,
  compact = false,
}: {
  calibMode: CalibrationMode;
  onChangeMode: (m: CalibrationMode) => void;
  knownLengthMm: string;
  onChangeKnownLengthMm: (v: string) => void;
  plateDiameterMm: string;
  onChangePlateDiameterMm: (v: string) => void;
  athleteHeightCm: string;
  onChangeAthleteHeightCm: (v: string) => void;
  anatomicalSegment: 'torso' | 'upper_arm' | 'forearm';
  onChangeAnatomicalSegment: (s: 'torso' | 'upper_arm' | 'forearm') => void;
  cameraTiltText?: string;
  onChangeCameraTiltText?: (v: string) => void;
  calibrationPreview: CalibrationResult;
  onOpenPresets?: () => void;
  showAdvancedTilt?: boolean;
  compact?: boolean;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const [tiltExpanded, setTiltExpanded] = useState(Boolean(cameraTiltText && Number(cameraTiltText) > 0));

  const calibBannerColor =
    calibrationPreview.validity === 'valid_metric'
      ? palette.success
      : calibrationPreview.validity === 'invalid'
        ? palette.warning
        : palette.record;

  const calibStatusText =
    calibrationPreview.validity === 'valid_metric'
      ? t('vbt.calibValidMetric', { pxPerM: Math.round(calibrationPreview.pixelsPerMeter ?? 0) })
      : calibrationPreview.validity === 'low_confidence_anatomical'
        ? t('vbt.calibLowConfAnatomical', { pxPerM: Math.round(calibrationPreview.pixelsPerMeter ?? 0) })
        : calibrationPreview.validity === 'uncalibrated'
          ? t('vbt.calibUncalibrated')
          : t('vbt.calibInvalid', { reason: calibrationPreview.invalidReason ?? '' });

  const stepHint =
    calibMode === 'two_point' || calibMode === 'reference_object'
      ? t('vbt.calibGuideTwoPoint')
      : calibMode === 'weight_plate'
        ? t('vbt.calibGuidePlate')
        : calibMode === 'anatomical_fallback'
          ? t('vbt.calibGuideAnatomical')
          : t('vbt.calibGuideNone');

  return (
    <View style={styles.root}>
      <View style={styles.headerRow}>
        <Label>{t('vbt.calibStep1')}</Label>
        {onOpenPresets ? (
          <ActionButton compact secondary label={t('vbt.calibApplyPreset')} onPress={onOpenPresets} />
        ) : null}
      </View>

      <View style={styles.chipWrap}>
        {(['two_point', 'reference_object', 'weight_plate', 'anatomical_fallback', 'none'] as CalibrationMode[]).map((m) => (
          <Chip key={m} label={t(`vbt.calibModes.${m}`)} selected={calibMode === m} onPress={() => onChangeMode(m)} />
        ))}
      </View>

      <Body>{stepHint}</Body>

      {calibMode === 'two_point' || calibMode === 'reference_object' ? (
        <View style={styles.section}>
          <Label>{t('vbt.calibQuickReferences')}</Label>
          <View style={styles.chipWrap}>
            {REFERENCE_QUICK_PICKS.map((item) => (
              <Chip
                key={item.key}
                label={`${t(`vbt.calibRefs.${item.key}`)} (${item.mm} mm)`}
                selected={knownLengthMm === item.mm}
                onPress={() => onChangeKnownLengthMm(item.mm)}
              />
            ))}
          </View>
          <TextField
            label={t('vbt.calibLengthMm')}
            keyboardType="numeric"
            value={knownLengthMm}
            onChangeText={onChangeKnownLengthMm}
          />
        </View>
      ) : null}

      {calibMode === 'weight_plate' ? (
        <View style={styles.section}>
          <View style={styles.chipWrap}>
            {PLATE_QUICK_PICKS.map((mm) => (
              <Chip
                key={mm}
                label={`${mm} mm`}
                selected={plateDiameterMm === mm}
                onPress={() => onChangePlateDiameterMm(mm)}
              />
            ))}
          </View>
          <TextField
            label={t('vbt.calibPlateMm')}
            keyboardType="numeric"
            value={plateDiameterMm}
            onChangeText={onChangePlateDiameterMm}
          />
        </View>
      ) : null}

      {calibMode === 'anatomical_fallback' ? (
        <View style={styles.section}>
          <TextField
            label={t('vbt.calibHeightCm')}
            keyboardType="numeric"
            value={athleteHeightCm}
            onChangeText={onChangeAthleteHeightCm}
          />
          {!compact ? (
            <SegmentedControl<'torso' | 'upper_arm' | 'forearm'>
              value={anatomicalSegment}
              onChange={onChangeAnatomicalSegment}
              options={[
                { value: 'torso', label: t('vbt.calibSegments.torso') },
                { value: 'upper_arm', label: t('vbt.calibSegments.upper_arm') },
                { value: 'forearm', label: t('vbt.calibSegments.forearm') },
              ]}
            />
          ) : null}
        </View>
      ) : null}

      {showAdvancedTilt && calibMode !== 'none' && cameraTiltText !== undefined && onChangeCameraTiltText ? (
        <View style={styles.section}>
          <View style={styles.headerRow}>
            <Label>{t('vbt.calibCameraTilt')}</Label>
            <ActionButton
              compact
              secondary
              label={tiltExpanded ? t('vbt.hideAdvanced') : t('vbt.showAdvanced')}
              onPress={() => setTiltExpanded((v) => !v)}
            />
          </View>
          {tiltExpanded ? (
            <TextField
              label={t('vbt.calibCameraTilt')}
              keyboardType="numeric"
              value={cameraTiltText}
              onChangeText={onChangeCameraTiltText}
            />
          ) : null}
        </View>
      ) : null}

      <View style={styles.statusRow}>
        <Tag color={calibBannerColor}>{calibStatusText}</Tag>
      </View>

      {calibrationPreview.warnings.length > 0 && calibMode !== 'none' ? (
        <View style={styles.warningsList}>
          {calibrationPreview.warnings.map((w) => (
            <Text key={w} style={[styles.warningText, { color: palette.warning }]}>
              {`• ${t(`vbt.calibWarnings.${w}`)}`}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  root: { gap: 10 },
  headerRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  section: { gap: 8 },
  statusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  warningsList: { gap: 4 },
  warningText: { fontSize: 12 },
});
