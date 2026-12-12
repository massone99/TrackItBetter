import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import type { ManualRepBoundary, VbtRep, VbtRepClassification } from '../../../domain/vbt';
import { ActionButton, Body, Label, SegmentedControl, Sheet, Tag, Text } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { fonts } from '../../../shared/theme/typography';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';

const STEP_MS = 50;

/**
 * Allows manual adjustment of repetition phase boundaries (concentric/eccentric start/end)
 * and classification override, triggering deterministic recomputation of all rep kinematics.
 */
export function RepBoundarySheet({
  rep,
  durationMs,
  onClose,
  onSave,
}: {
  rep: VbtRep | null;
  durationMs: number;
  onClose: () => void;
  onSave: (boundary: ManualRepBoundary) => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const [conStart, setConStart] = useState(rep?.concentricStartMs ?? 0);
  const [conEnd, setConEnd] = useState(rep?.concentricEndMs ?? 0);
  const [eccStart, setEccStart] = useState(rep?.eccentricStartMs ?? 0);
  const [eccEnd, setEccEnd] = useState(rep?.eccentricEndMs ?? 0);
  const [classification, setClassification] = useState<VbtRepClassification>(rep?.classification ?? 'strict_full_rom');

  if (!rep) return null;

  const clampMs = (v: number) => Math.max(0, Math.min(durationMs, Math.round(v)));

  const renderNudgeRow = (label: string, val: number, onChange: (next: number) => void) => (
    <View style={styles.nudgeRow}>
      <View style={styles.nudgeLabelCol}>
        <Label>{label}</Label>
        <Text style={[styles.monoVal, { color: palette.text }]}>{`${(val / 1000).toFixed(2)} s`}</Text>
      </View>
      <View style={styles.nudgeButtons}>
        <ActionButton compact secondary label={`-${STEP_MS}ms`} onPress={() => onChange(clampMs(val - STEP_MS))} />
        <ActionButton compact secondary label={`+${STEP_MS}ms`} onPress={() => onChange(clampMs(val + STEP_MS))} />
      </View>
    </View>
  );

  return (
    <Sheet visible onClose={onClose} title={t('vbt.editBoundaries')} subtitle={`Rep #${rep.repIndex}`}>
      <View style={styles.metaRow}>
        {rep.romPctOfReference !== undefined ? (
          <Tag>{`ROM ${rep.romPctOfReference}%`}</Tag>
        ) : null}
        {rep.jointMetrics.maxElbowDeg !== undefined ? (
          <Tag>{`Elbow ${Math.round(rep.jointMetrics.maxElbowDeg)}°`}</Tag>
        ) : null}
        {rep.jointMetrics.maxKneeDeg !== undefined ? (
          <Tag>{`Knee ${Math.round(rep.jointMetrics.maxKneeDeg)}°`}</Tag>
        ) : null}
      </View>
      {rep.partialReasons && rep.partialReasons.length > 0 ? (
        <Body>{rep.partialReasons.map((r) => t(`vbt.partialReasons.${r}`)).join(' · ')}</Body>
      ) : null}
      {renderNudgeRow(t('vbt.concentricStart'), conStart, (v) => setConStart(Math.min(v, conEnd)))}
      {renderNudgeRow(t('vbt.concentricEnd'), conEnd, (v) => setConEnd(Math.max(v, conStart)))}
      {renderNudgeRow(t('vbt.eccentricStart'), eccStart, (v) => setEccStart(Math.min(v, eccEnd)))}
      {renderNudgeRow(t('vbt.eccentricEnd'), eccEnd, (v) => setEccEnd(Math.max(v, eccStart)))}

      <View style={styles.classWrap}>
        <SegmentedControl<VbtRepClassification>
          value={classification}
          onChange={setClassification}
          options={[
            { value: 'strict_full_rom', label: t('vbt.classifications.strict_full_rom') },
            { value: 'partial_rom', label: t('vbt.classifications.partial_rom') },
            { value: 'failed', label: t('vbt.classifications.failed') },
            { value: 'uncertain', label: t('vbt.classifications.uncertain') },
          ]}
        />
      </View>

      <ActionButton
        label={t('vbt.recompute')}
        onPress={() =>
          onSave({
            repIndex: rep.repIndex,
            concentricStartMs: conStart,
            concentricEndMs: conEnd,
            eccentricStartMs: eccStart,
            eccentricEndMs: eccEnd,
            classification,
          })
        }
      />
      <ActionButton secondary label={t('common.cancel')} onPress={onClose} />
    </Sheet>
  );
}

const baseStyles = StyleSheet.create({
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  nudgeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  nudgeLabelCol: { flexGrow: 1, flexShrink: 1, flexBasis: 140, gap: 2 },
  nudgeButtons: { flexDirection: 'row', gap: 8 },
  monoVal: { fontFamily: fonts.mono, fontSize: 14 },
  classWrap: { marginVertical: 4 },
});
