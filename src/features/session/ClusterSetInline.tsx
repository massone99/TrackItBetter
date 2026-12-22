import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import {
  clusterCompletedCount,
  clusterTargetDurationSec,
  clusterTargetReps,
  clusterTotalDurationSec,
  clusterTotalReps,
  formatClusterNotation,
  isClusterComplete,
  logClusterMiniSet,
  nextPendingMiniSetIndex,
  unlogClusterMiniSet,
  type ClusterSetData,
} from '../../domain/clusterSet';
import { ActionButton, Body, Icon, Sheet, Tag, Text, tapFeedback } from '../../shared/components/ui';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { fonts } from '../../shared/theme/typography';
import { MIN_TOUCH_TARGET, radii } from '../../shared/theme/tokens';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { pressable } from '../../shared/components/pressable';

const currentTimestampMs = () => Date.now();

/**
 * Inline cluster-set logger rendered inside a single set row:
 * interactive mini-set pills + automatic intra-set rest countdown + optional guided stage modal.
 */
export function ClusterSetInline({
  cluster,
  mode = 'reps',
  readOnly = false,
  onChange,
  onCompleteSet,
  onConfigure,
}: {
  cluster: ClusterSetData;
  mode?: 'reps' | 'time';
  readOnly?: boolean;
  onChange: (next: ClusterSetData, completedAll: boolean) => void;
  onCompleteSet?: () => void;
  onConfigure?: () => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();

  const [intraRemaining, setIntraRemaining] = useState<number>(0);
  const [guidedOpen, setGuidedOpen] = useState(false);
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const timerEndRef = useRef<number | null>(null);

  useEffect(() => {
    if (intraRemaining <= 0) return;
    const id = setInterval(() => {
      const end = timerEndRef.current;
      if (!end) {
        setIntraRemaining(0);
        return;
      }
      const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
      setIntraRemaining(left);
      if (left <= 0) {
        timerEndRef.current = null;
        tapFeedback();
      }
    }, 250);
    return () => clearInterval(id);
  }, [intraRemaining]);

  const startIntraTimer = (sec: number) => {
    if (sec <= 0) return;
    timerEndRef.current = currentTimestampMs() + sec * 1000;
    setIntraRemaining(sec);
  };

  const stopIntraTimer = () => {
    timerEndRef.current = null;
    setIntraRemaining(0);
  };

  const handleTapMiniSet = (idx: number) => {
    if (readOnly) return;
    const m = cluster.miniSets[idx];
    const done = m.completedAtMs !== null && m.completedAtMs !== undefined;
    if (done) {
      setEditingIdx(idx);
      return;
    }
    const target = mode === 'time' ? (m.targetDurationSec ?? 10) : (m.targetReps ?? 2);
    const next = logClusterMiniSet(cluster, idx, target, mode, currentTimestampMs());
    const finished = isClusterComplete(next);
    onChange(next, finished);
    if (finished) {
      stopIntraTimer();
      tapFeedback();
      onCompleteSet?.();
    } else {
      tapFeedback();
      startIntraTimer(cluster.intraRestSec);
    }
  };

  const adjustMiniSet = (idx: number, delta: number) => {
    const m = cluster.miniSets[idx];
    const cur = mode === 'time' ? (m.durationSec ?? m.targetDurationSec ?? 0) : (m.reps ?? m.targetReps ?? 0);
    const next = logClusterMiniSet(cluster, idx, Math.max(0, cur + delta), mode, m.completedAtMs ?? Date.now());
    onChange(next, isClusterComplete(next));
  };

  const reopenMiniSet = (idx: number) => {
    const next = unlogClusterMiniSet(cluster, idx);
    setEditingIdx(null);
    onChange(next, false);
  };

  const total = mode === 'time' ? clusterTotalDurationSec(cluster) : clusterTotalReps(cluster);
  const targetTotal = mode === 'time' ? clusterTargetDurationSec(cluster) : clusterTargetReps(cluster);
  const doneCount = clusterCompletedCount(cluster);
  const nextIdx = nextPendingMiniSetIndex(cluster);
  const editingMini = editingIdx !== null ? cluster.miniSets[editingIdx] : null;

  return (
    <View style={[styles.wrap, { borderColor: palette.border, backgroundColor: palette.surfaceMuted }]}>
      <View style={styles.headerRow}>
        <Tag color={palette.accent}>{t('cluster.badge')}</Tag>
        <Text style={[styles.totalText, { color: palette.text }]}>
          {`${total}/${targetTotal}${mode === 'time' ? 's' : ''} · ${cluster.intraRestSec}s`}
        </Text>
        {!readOnly ? (
          <View style={styles.headerActions}>
            <ActionButton compact secondary icon="play-outline" label={t('cluster.guided')} onPress={() => setGuidedOpen(true)} />
            {onConfigure ? (
              <ActionButton compact secondary icon="options-outline" label={t('simple.edit')} onPress={onConfigure} />
            ) : null}
          </View>
        ) : null}
      </View>

      <View style={styles.pillsRow}>
        {cluster.miniSets.map((m, idx) => {
          const done = m.completedAtMs !== null && m.completedAtMs !== undefined;
          const isNext = idx === nextIdx;
          const val = mode === 'time'
            ? `${done ? (m.durationSec ?? 0) : (m.targetDurationSec ?? 0)}s`
            : `${done ? (m.reps ?? 0) : (m.targetReps ?? 0)}`;
          return (
            <View key={idx} style={styles.pillGroup}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('cluster.miniSetLabel', { index: idx + 1, value: val })}
                disabled={readOnly}
                onPress={() => handleTapMiniSet(idx)}
                style={pressable([
                  styles.pill,
                  {
                    backgroundColor: done ? palette.success : isNext ? palette.accent : palette.surface,
                    borderColor: done ? palette.success : isNext ? palette.accentStrong : palette.border,
                  },
                ])}
              >
                <Text
                  style={[
                    styles.pillText,
                    { color: done || isNext ? palette.accentText : palette.text },
                  ]}
                >
                  {val}
                </Text>
              </Pressable>
              {idx < cluster.miniSets.length - 1 ? (
                <Text style={[styles.sep, { color: palette.textMuted }]}>{`${cluster.intraRestSec}s`}</Text>
              ) : null}
            </View>
          );
        })}
      </View>

      {intraRemaining > 0 ? (
        <View style={[styles.timerBar, { backgroundColor: palette.surface, borderColor: palette.accent }]}>
          <Icon name="timer-outline" size={18} color={palette.accentStrong} />
          <Text style={[styles.timerText, { color: palette.text }]}>
            {t('cluster.intraRestCountdown', { seconds: intraRemaining })}
          </Text>
          <ActionButton compact secondary label={t('cluster.skipRest')} onPress={stopIntraTimer} />
        </View>
      ) : null}

      <Sheet
        visible={editingIdx !== null && Boolean(editingMini)}
        onClose={() => setEditingIdx(null)}
        title={t('cluster.editMiniSet', { index: (editingIdx ?? 0) + 1 })}
      >
        {editingIdx !== null && editingMini ? (
          <View style={styles.editCol}>
            <Text style={[styles.bigVal, { color: palette.text }]}>
              {mode === 'time' ? `${editingMini.durationSec ?? 0} s` : `${editingMini.reps ?? 0}`}
            </Text>
            <View style={styles.editRow}>
              <ActionButton secondary label="-1" onPress={() => adjustMiniSet(editingIdx, -1)} />
              <ActionButton label="+1" onPress={() => adjustMiniSet(editingIdx, 1)} />
            </View>
            <ActionButton secondary label={t('cluster.reopenMiniSet')} onPress={() => reopenMiniSet(editingIdx)} />
          </View>
        ) : null}
      </Sheet>

      <Sheet
        visible={guidedOpen}
        onClose={() => setGuidedOpen(false)}
        title={t('cluster.guidedTitle')}
        subtitle={formatClusterNotation(cluster, mode)}
      >
        <View style={styles.guidedWrap}>
          <Text style={[styles.bigVal, { color: intraRemaining > 0 ? palette.accentStrong : palette.text }]}>
            {intraRemaining > 0
              ? `${intraRemaining}s`
              : nextIdx >= 0
                ? t('cluster.miniSetProgress', { done: doneCount + 1, total: cluster.miniSets.length })
                : t('cluster.allDone')}
          </Text>
          <Body>
            {intraRemaining > 0
              ? t('cluster.guidedRestHint')
              : nextIdx >= 0
                ? t('cluster.guidedGoHint', {
                    value:
                      mode === 'time'
                        ? `${cluster.miniSets[nextIdx].targetDurationSec ?? 0}s`
                        : `${cluster.miniSets[nextIdx].targetReps ?? 0}`,
                  })
                : t('cluster.guidedDoneHint', { total })}
          </Body>
          {intraRemaining > 0 ? (
            <ActionButton secondary label={t('cluster.skipRest')} onPress={stopIntraTimer} />
          ) : nextIdx >= 0 ? (
            <ActionButton
              icon="checkmark"
              label={t('cluster.logMiniSetButton', { index: nextIdx + 1 })}
              onPress={() => handleTapMiniSet(nextIdx)}
            />
          ) : (
            <ActionButton label={t('logger.done')} onPress={() => setGuidedOpen(false)} />
          )}
        </View>
      </Sheet>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  wrap: { gap: 8, padding: 10, borderRadius: radii.control, borderWidth: 1 },
  headerRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  headerActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  totalText: { fontFamily: fonts.mono, fontSize: 13, fontWeight: '700' },
  pillsRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  pillGroup: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pill: {
    minWidth: MIN_TOUCH_TARGET,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 12,
    borderRadius: radii.control,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillText: { fontFamily: fonts.mono, fontSize: 16, fontWeight: '700' },
  sep: { fontFamily: fonts.mono, fontSize: 11 },
  timerBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    padding: 8,
    borderRadius: radii.control,
    borderWidth: 1,
  },
  timerText: { fontFamily: fonts.mono, fontSize: 14, fontWeight: '700', flexGrow: 1 },
  editCol: { gap: 12, alignItems: 'center' },
  editRow: { flexDirection: 'row', gap: 12 },
  guidedWrap: { gap: 12, alignItems: 'center', paddingVertical: 8 },
  bigVal: { fontFamily: fonts.display, fontSize: 36, fontVariant: ['tabular-nums'] },
});
