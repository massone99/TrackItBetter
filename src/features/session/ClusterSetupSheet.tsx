import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import {
  buildClusterSet,
  CLUSTER_PRESETS,
  formatClusterNotation,
  type ClusterSetData,
} from '../../domain/clusterSet';
import { ActionButton, Body, Chip, Label, Sheet, TextField } from '../../shared/components/ui';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';

/**
 * Sheet for creating, editing, or removing a cluster set structure on a single training set.
 */
export function ClusterSetupSheet({
  visible,
  initial,
  mode = 'reps',
  onClose,
  onSave,
}: {
  visible: boolean;
  initial: ClusterSetData | null;
  mode?: 'reps' | 'time';
  onClose: () => void;
  onSave: (cluster: ClusterSetData | null) => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();

  const [countText, setCountText] = useState(String(initial?.miniSets.length ?? 3));
  const [perSetText, setPerSetText] = useState(
    String(
      mode === 'time'
        ? (initial?.miniSets[0]?.targetDurationSec ?? 10)
        : (initial?.miniSets[0]?.targetReps ?? 2),
    ),
  );
  const [intraRestText, setIntraRestText] = useState(String(initial?.intraRestSec ?? 10));

  const preview = buildClusterSet(
    {
      count: Number(countText) || 3,
      reps: mode === 'reps' ? Number(perSetText) || 2 : undefined,
      seconds: mode === 'time' ? Number(perSetText) || 10 : undefined,
      intraRestSec: Number(intraRestText) || 10,
    },
    mode,
  );

  const applyPreset = (preset: { miniSets: number[]; intraRestSec: number }) => {
    setCountText(String(preset.miniSets.length));
    setPerSetText(String(preset.miniSets[0] ?? 2));
    setIntraRestText(String(preset.intraRestSec));
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('cluster.setupTitle')}
      body={t('cluster.setupBody')}
    >
      <Label>{t('cluster.presets')}</Label>
      <View style={styles.chipWrap}>
        {CLUSTER_PRESETS.map((p) => (
          <Chip
            key={p.label}
            label={p.label}
            selected={
              Number(countText) === p.miniSets.length &&
              Number(perSetText) === p.miniSets[0] &&
              Number(intraRestText) === p.intraRestSec
            }
            onPress={() => applyPreset(p)}
          />
        ))}
      </View>

      <View style={styles.row}>
        <View style={styles.field}>
          <TextField
            label={t('cluster.miniSetCount')}
            keyboardType="numeric"
            value={countText}
            onChangeText={setCountText}
          />
        </View>
        <View style={styles.field}>
          <TextField
            label={mode === 'time' ? t('cluster.secondsPerMiniSet') : t('cluster.repsPerMiniSet')}
            keyboardType="numeric"
            value={perSetText}
            onChangeText={setPerSetText}
          />
        </View>
      </View>

      <TextField
        label={t('cluster.intraRestSec')}
        keyboardType="numeric"
        value={intraRestText}
        onChangeText={setIntraRestText}
      />

      <Body>{`${t('cluster.preview')}: ${formatClusterNotation(preview, mode)}`}</Body>

      <ActionButton label={t('cluster.save')} onPress={() => onSave(preview)} />
      {initial ? (
        <ActionButton secondary label={t('cluster.convertToStraight')} onPress={() => onSave(null)} />
      ) : null}
      <ActionButton secondary label={t('common.cancel')} onPress={onClose} />
    </Sheet>
  );
}

const baseStyles = StyleSheet.create({
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  field: { flexGrow: 1, flexShrink: 1, flexBasis: 120 },
});
