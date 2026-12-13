import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import {
  buildClusterSet,
  CLUSTER_PRESETS,
  clusterMiniSetValues,
  formatClusterNotation,
  type ClusterSetData,
} from '../../domain/clusterSet';
import { ActionButton, Body, Chip, Label, Sheet, TextField } from '../../shared/components/ui';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { radii, spacing } from '../../shared/theme/tokens';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';

export interface ClusterSuggestionOption {
  label: string;
  cluster: ClusterSetData;
}

/**
 * Sheet for creating, editing, or removing a cluster set structure on a single training set.
 * Preserves asymmetric mini-sets (e.g. 3+2+2) and surfaces an optional auto-progression suggestion.
 */
export function ClusterSetupSheet({
  visible,
  initial,
  mode = 'reps',
  suggestion = null,
  onClose,
  onSave,
}: {
  visible: boolean;
  initial: ClusterSetData | null;
  mode?: 'reps' | 'time';
  suggestion?: ClusterSuggestionOption | null;
  onClose: () => void;
  onSave: (cluster: ClusterSetData | null) => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();

  const initialMiniSets = initial ? clusterMiniSetValues(initial, mode, 'target').map((v) => Math.max(1, v)) : null;
  const [customMiniSets, setCustomMiniSets] = useState<number[] | null>(() => {
    if (!initialMiniSets || initialMiniSets.length === 0) return null;
    const allEqual = initialMiniSets.every((v) => v === initialMiniSets[0]);
    return allEqual ? null : initialMiniSets;
  });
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
    customMiniSets
      ? {
          miniSets: customMiniSets,
          intraRestSec: Number(intraRestText) || 10,
        }
      : {
          count: Number(countText) || 3,
          reps: mode === 'reps' ? Number(perSetText) || 2 : undefined,
          seconds: mode === 'time' ? Number(perSetText) || 10 : undefined,
          intraRestSec: Number(intraRestText) || 10,
        },
    mode,
  );

  const applyPattern = (miniSets: number[], intraRestSec: number) => {
    const allEqual = miniSets.every((v) => v === miniSets[0]);
    setCustomMiniSets(allEqual ? null : [...miniSets]);
    setCountText(String(miniSets.length));
    setPerSetText(String(miniSets[0] ?? (mode === 'time' ? 10 : 2)));
    setIntraRestText(String(intraRestSec));
  };

  const applyPreset = (preset: { miniSets: number[]; intraRestSec: number }) => {
    applyPattern(preset.miniSets, preset.intraRestSec);
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('cluster.setupTitle')}
      body={t('cluster.setupBody')}
    >
      {suggestion ? (
        <View style={[styles.suggestionBox, { backgroundColor: palette.accentSoft, borderColor: palette.accent }]}>
          <Body style={{ color: palette.accentStrong }}>{suggestion.label}</Body>
          <ActionButton
            compact
            icon="sparkles-outline"
            label={t('cluster.useSuggestion', { cluster: formatClusterNotation(suggestion.cluster, mode) })}
            onPress={() => {
              const vals = clusterMiniSetValues(suggestion.cluster, mode, 'target').map((v) => Math.max(1, v));
              applyPattern(vals, suggestion.cluster.intraRestSec);
            }}
          />
        </View>
      ) : null}

      <Label>{t('cluster.presets')}</Label>
      <View style={styles.chipWrap}>
        {CLUSTER_PRESETS.map((p) => (
          <Chip
            key={p.label}
            label={p.label}
            selected={
              !customMiniSets &&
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
            onChangeText={(txt) => {
              setCustomMiniSets(null);
              setCountText(txt);
            }}
          />
        </View>
        <View style={styles.field}>
          <TextField
            label={mode === 'time' ? t('cluster.secondsPerMiniSet') : t('cluster.repsPerMiniSet')}
            keyboardType="numeric"
            value={perSetText}
            onChangeText={(txt) => {
              setCustomMiniSets(null);
              setPerSetText(txt);
            }}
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
  suggestionBox: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.control,
    borderWidth: 1,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  field: { flexGrow: 1, flexShrink: 1, flexBasis: 120 },
});
