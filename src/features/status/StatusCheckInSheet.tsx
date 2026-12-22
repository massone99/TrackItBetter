import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import {
  REGION_KEYS,
  type PhysicalStatusEntry,
  type RegionalSoreness,
  type RegionKey,
  type RegionSeverity,
} from '../../domain/physicalStatus';
import { savePerfTestConfig, upsertDailyStatus, type PerfTestConfig } from './repository';
import { ActionButton, Body, Chip, IconButton, Label, Sheet, Text, TextField } from '../../shared/components/ui';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { fonts } from '../../shared/theme/typography';
import { MIN_TOUCH_TARGET, radii, spacing } from '../../shared/theme/tokens';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { pressable } from '../../shared/components/pressable';

function parseOptionalNumber(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  if (!normalized) return null;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

function ScaleSelector({
  label,
  value,
  onChange,
  lowLabel,
  highLabel,
}: {
  label: string;
  value: number | null;
  onChange: (next: number | null) => void;
  lowLabel: string;
  highLabel: string;
}) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  return (
    <View style={styles.fieldGroup}>
      <View style={styles.scaleHeader}>
        <Label>{label}</Label>
        <Text style={[styles.scaleHint, { color: palette.textMuted }]}>
          {`${lowLabel} · ${highLabel}`}
        </Text>
      </View>
      <View style={styles.scaleRow}>
        {[1, 2, 3, 4, 5].map((n) => {
          const selected = value === n;
          return (
            <Pressable
              key={n}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={`${label} ${n}`}
              onPress={() => onChange(selected ? null : n)}
              style={pressable([
                styles.scaleButton,
                {
                  borderColor: selected ? palette.accent : palette.border,
                  backgroundColor: selected ? palette.accentSoft : palette.surfaceMuted,
                },
              ])}
            >
              <Text
                style={[
                  styles.scaleButtonText,
                  { color: selected ? palette.accentStrong : palette.text },
                ]}
              >
                {n}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function StatusCheckInSheet({
  visible,
  dateKey,
  initialEntry,
  perfConfig,
  onSaved,
  onClose,
}: {
  visible: boolean;
  dateKey: string;
  initialEntry: PhysicalStatusEntry | null;
  perfConfig: PerfTestConfig;
  onSaved: () => void | Promise<void>;
  onClose: () => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();

  const [sleepHours, setSleepHours] = useState(
    initialEntry?.sleepHours != null ? String(initialEntry.sleepHours) : '',
  );
  const [sleepQuality, setSleepQuality] = useState<number | null>(initialEntry?.sleepQuality ?? null);
  const [energy, setEnergy] = useState<number | null>(initialEntry?.energy ?? null);
  const [stress, setStress] = useState<number | null>(initialEntry?.stress ?? null);
  const [soreness, setSoreness] = useState<number | null>(initialEntry?.soreness ?? null);
  const [restingHr, setRestingHr] = useState(
    initialEntry?.restingHr != null ? String(initialEntry.restingHr) : '',
  );
  const [hrvMs, setHrvMs] = useState(initialEntry?.hrvMs != null ? String(initialEntry.hrvMs) : '');
  const [perfValue, setPerfValue] = useState(
    initialEntry?.perfValue != null ? String(initialEntry.perfValue) : '',
  );
  const [perfName, setPerfName] = useState(perfConfig.name);
  const [perfUnit, setPerfUnit] = useState(perfConfig.unit);
  const [showPerfConfig, setShowPerfConfig] = useState(false);
  const [showCheckInHelp, setShowCheckInHelp] = useState(false);
  const [regional, setRegional] = useState<RegionalSoreness>(initialEntry?.regionalSoreness ?? {});
  const [note, setNote] = useState(initialEntry?.note ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setRegionSeverity = (region: RegionKey, severity: RegionSeverity) => {
    setRegional((prev) => {
      const next = { ...prev };
      if (prev[region] === severity) {
        delete next[region];
      } else {
        next[region] = severity;
      }
      return next;
    });
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const parsedSleep = parseOptionalNumber(sleepHours);
      if (parsedSleep !== null && (parsedSleep < 0 || parsedSleep > 24)) {
        setError(t('status.invalidSleep'));
        setSaving(false);
        return;
      }
      const parsedRhr = parseOptionalNumber(restingHr);
      if (parsedRhr !== null && (parsedRhr < 25 || parsedRhr > 220)) {
        setError(t('status.invalidRhr'));
        setSaving(false);
        return;
      }
      const parsedHrv = parseOptionalNumber(hrvMs);
      if (parsedHrv !== null && (parsedHrv < 1 || parsedHrv > 400)) {
        setError(t('status.invalidHrv'));
        setSaving(false);
        return;
      }
      const parsedPerf = parseOptionalNumber(perfValue);

      if (perfName.trim() !== perfConfig.name || perfUnit.trim() !== perfConfig.unit) {
        await savePerfTestConfig({ name: perfName, unit: perfUnit });
      }

      await upsertDailyStatus({
        dateKey,
        sleepHours: parsedSleep,
        sleepQuality,
        energy,
        stress,
        soreness,
        restingHr: parsedRhr,
        hrvMs: parsedHrv,
        perfValue: parsedPerf,
        regionalSoreness: regional,
        note,
      });

      await onSaved();
      onClose();
    } catch {
      setError(t('status.saveError'));
    } finally {
      setSaving(false);
    }
  };

  const perfLabel = perfName.trim()
    ? `${perfName.trim()}${perfUnit.trim() ? ` (${perfUnit.trim()})` : ''}`
    : t('status.metricPerf');

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('status.checkInTitle')}
      subtitle={dateKey}
      body={t('status.checkInBody')}
      headerAction={
        <IconButton
          icon="help-circle-outline"
          label={t('status.checkInHelpLabel')}
          tone="plain"
          onPress={() => setShowCheckInHelp((prev) => !prev)}
        />
      }
    >
      {showCheckInHelp ? (
        <View
          style={[
            styles.perfConfigBox,
            { borderColor: palette.border, backgroundColor: palette.surfaceMuted },
          ]}
        >
          <Label>{t('status.checkInHelpTitle')}</Label>
          <Body>{t('status.checkInHelpBody')}</Body>
        </View>
      ) : null}
      <Label>{t('status.sectionSubjective')}</Label>
      <TextField
        label={t('status.metricSleepHours')}
        value={sleepHours}
        onChangeText={setSleepHours}
        keyboardType="decimal-pad"
        placeholder="7.5"
        clearable
      />
      <ScaleSelector
        label={t('status.metricSleepQuality')}
        value={sleepQuality}
        onChange={setSleepQuality}
        lowLabel={t('status.scalePoor')}
        highLabel={t('status.scaleGreat')}
      />
      <ScaleSelector
        label={t('status.metricEnergy')}
        value={energy}
        onChange={setEnergy}
        lowLabel={t('status.scaleLow')}
        highLabel={t('status.scaleHigh')}
      />
      <ScaleSelector
        label={t('status.metricSoreness')}
        value={soreness}
        onChange={setSoreness}
        lowLabel={t('status.scaleNone')}
        highLabel={t('status.scaleSevere')}
      />
      <ScaleSelector
        label={t('status.metricStress')}
        value={stress}
        onChange={setStress}
        lowLabel={t('status.scaleLow')}
        highLabel={t('status.scaleHigh')}
      />

      <Label style={styles.sectionSpacer}>{t('status.sectionBiometrics')}</Label>
      <View style={styles.twoCol}>
        <View style={styles.colItem}>
          <TextField
            label={t('status.metricRhr')}
            value={restingHr}
            onChangeText={setRestingHr}
            keyboardType="decimal-pad"
            placeholder="54"
            clearable
          />
        </View>
        <View style={styles.colItem}>
          <TextField
            label={t('status.metricHrv')}
            value={hrvMs}
            onChangeText={setHrvMs}
            keyboardType="decimal-pad"
            placeholder="68"
            clearable
          />
        </View>
      </View>

      <View style={styles.perfRow}>
        <View style={styles.colItem}>
          <TextField
            label={perfLabel}
            value={perfValue}
            onChangeText={setPerfValue}
            keyboardType="decimal-pad"
            placeholder="—"
            clearable
          />
        </View>
        <Chip
          label={t('status.configurePerf')}
          selected={showPerfConfig}
          onPress={() => setShowPerfConfig((prev) => !prev)}
          icon="options-outline"
        />
      </View>

      {showPerfConfig ? (
        <View style={[styles.perfConfigBox, { borderColor: palette.border, backgroundColor: palette.surfaceMuted }]}>
          <TextField
            label={t('status.perfNameLabel')}
            value={perfName}
            onChangeText={setPerfName}
            placeholder={t('status.perfNamePlaceholder')}
          />
          <TextField
            label={t('status.perfUnitLabel')}
            value={perfUnit}
            onChangeText={setPerfUnit}
            placeholder={t('status.perfUnitPlaceholder')}
          />
        </View>
      ) : null}

      <Label style={styles.sectionSpacer}>{t('status.sectionRegional')}</Label>
      <View style={styles.regionList}>
        {REGION_KEYS.map((region) => {
          const current = regional[region];
          return (
            <View key={region} style={styles.regionRow}>
              <Text style={[styles.regionName, { color: palette.text }]}>
                {t(`status.region_${region}`)}
              </Text>
              <View style={styles.regionChips}>
                {([0, 1, 2, 3] as RegionSeverity[]).map((sev) => (
                  <Chip
                    key={sev}
                    label={t(`status.severity_${sev}`)}
                    selected={current === sev}
                    onPress={() => setRegionSeverity(region, sev)}
                  />
                ))}
              </View>
            </View>
          );
        })}
      </View>

      <TextField
        label={t('status.noteLabel')}
        value={note}
        onChangeText={setNote}
        placeholder={t('status.notePlaceholder')}
        multiline
        maxLength={500}
      />

      {error ? <Body style={{ color: palette.warning }}>{error}</Body> : null}

      <ActionButton
        label={t('common.save')}
        onPress={() => void handleSave()}
        disabled={saving}
      />
      <ActionButton label={t('common.cancel')} secondary onPress={onClose} />
    </Sheet>
  );
}

const baseStyles = StyleSheet.create({
  fieldGroup: {
    gap: spacing.xs,
  },
  scaleHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.xs,
  },
  scaleHint: {
    fontFamily: fonts.mono,
    fontSize: 12,
  },
  scaleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  scaleButton: {
    flex: 1,
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: radii.control,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scaleButtonText: {
    fontFamily: fonts.mono,
    fontSize: 15,
    fontWeight: '700',
  },
  sectionSpacer: {
    marginTop: spacing.xs,
  },
  twoCol: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  colItem: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 140,
  },
  perfRow: {
    gap: spacing.xs,
  },
  perfConfigBox: {
    padding: spacing.sm,
    borderRadius: radii.control,
    borderWidth: 1,
    gap: spacing.sm,
  },
  regionList: {
    gap: spacing.sm,
  },
  regionRow: {
    gap: spacing.xs,
  },
  regionName: {
    fontFamily: fonts.body,
    fontSize: 14,
    fontWeight: '600',
  },
  regionChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
});
