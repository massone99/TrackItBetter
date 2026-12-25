import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import type { ManualRepBoundary, VbtRep, VbtRepClassification } from '../../../domain/vbt';
import { ActionButton, Body, Label, SegmentedControl, Sheet, SwitchRow, Tag, Text } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { fonts } from '../../../shared/theme/typography';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';

const STEP_MS = 50;

function RepBoundarySheetInner({
  rep,
  minMs,
  maxMs,
  onClose,
  onSave,
}: {
  rep: VbtRep;
  minMs: number;
  maxMs: number;
  onClose: () => void;
  onSave: (boundary: ManualRepBoundary) => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const [conStart, setConStart] = useState(rep.concentricStartMs);
  const [conEnd, setConEnd] = useState(rep.concentricEndMs);
  const [eccStart, setEccStart] = useState(rep.eccentricStartMs);
  const [eccEnd, setEccEnd] = useState(rep.eccentricEndMs);
  const [classification, setClassification] = useState<VbtRepClassification>(rep.classification);
  const [excluded, setExcluded] = useState(Boolean(rep.excluded));

  const clampMs = (v: number) => Math.max(minMs, Math.min(maxMs, Math.round(v)));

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
    <Sheet visible onClose={onClose} title={t('vbt.editBoundaries')} subtitle={t('vbt.repNumber', { index: rep.repIndex })}>
      <View style={styles.metaRow}>
        {rep.romPctOfReference !== undefined ? (
          <Tag>{`ROM ${rep.romPctOfReference}%`}</Tag>
        ) : null}
        {rep.jointMetrics.maxElbowDeg !== undefined ? (
          <Tag>{t('vbt.elbowAngleTag', { deg: Math.round(rep.jointMetrics.maxElbowDeg) })}</Tag>
        ) : null}
        {rep.jointMetrics.maxKneeDeg !== undefined ? (
          <Tag>{t('vbt.kneeAngleTag', { deg: Math.round(rep.jointMetrics.maxKneeDeg) })}</Tag>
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

      <SwitchRow
        title={t('vbt.excludeRepToggle')}
        subtitle={t('vbt.excludeRepHint')}
        value={excluded}
        onChange={setExcluded}
      />

      <ActionButton
        label={t('vbt.recompute')}
        onPress={() => {
          const boundariesOrClassChanged =
            conStart !== rep.concentricStartMs ||
            conEnd !== rep.concentricEndMs ||
            eccStart !== rep.eccentricStartMs ||
            eccEnd !== rep.eccentricEndMs ||
            classification !== rep.classification;
          const nextManualEdited = rep.manualEdited || boundariesOrClassChanged;
          onSave({
            repIndex: rep.repIndex,
            concentricStartMs: conStart,
            concentricEndMs: conEnd,
            eccentricStartMs: eccStart,
            eccentricEndMs: eccEnd,
            classification: nextManualEdited || classification === 'failed' ? classification : undefined,
            manualEdited: nextManualEdited,
            excluded,
          });
        }}
      />
      <ActionButton secondary label={t('common.cancel')} onPress={onClose} />
    </Sheet>
  );
}

/**
 * Allows manual adjustment of repetition phase boundaries (concentric/eccentric start/end)
 * and classification override, remounting state cleanly whenever a different rep is opened.
 */
export function RepBoundarySheet({
  rep,
  durationMs,
  minMs = 0,
  maxMs,
  onClose,
  onSave,
}: {
  rep: VbtRep | null;
  durationMs: number;
  minMs?: number;
  maxMs?: number;
  onClose: () => void;
  onSave: (boundary: ManualRepBoundary) => void;
}) {
  if (!rep) return null;
  const boundMin = Math.max(0, Math.round(minMs));
  const boundMax = Math.max(boundMin, Math.round(maxMs ?? durationMs));
  return (
    <RepBoundarySheetInner
      key={`${rep.repIndex}-${rep.concentricStartMs}-${rep.eccentricEndMs}-${rep.classification}-${rep.excluded ? '1' : '0'}`}
      rep={rep}
      minMs={boundMin}
      maxMs={boundMax}
      onClose={onClose}
      onSave={onSave}
    />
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
