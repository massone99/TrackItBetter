import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { isVbtJobActive, useVbtBackgroundQueue } from '../vbt/backgroundQueue';
import { getVbtBadgesForSetIds, type SetVbtBadge } from '../vbt/repository';
import { ActionButton, Body, Sheet, Tag } from '../../shared/components/ui';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { radii, spacing } from '../../shared/theme/tokens';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import type { SessionExercise, SessionSet } from './repository';

/**
 * 1-tap VBT launcher directly inside a live workout:
 * - Video analysis queues in background by default and returns straight to the workout,
 *   continuing seamlessly while the athlete switches exercises or screens.
 * - Live camera VBT streams reps in real time and saves the original MP4 video.
 */
export function WorkoutVbtSheet({
  visible,
  workoutId,
  exercise,
  set,
  onClose,
}: {
  visible: boolean;
  workoutId: string;
  exercise: SessionExercise | null;
  set: SessionSet | null;
  onClose: () => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const jobs = useVbtBackgroundQueue();
  const [loadedBadge, setLoadedBadge] = useState<{ setId: string; badge: SetVbtBadge | null } | null>(null);

  const setId = set?.id ?? null;
  const exerciseId = exercise?.exerciseId ?? null;
  const badge = visible && setId && loadedBadge?.setId === setId ? loadedBadge.badge : null;

  useEffect(() => {
    if (!visible || !setId) return;
    let alive = true;
    void getVbtBadgesForSetIds([setId])
      .then((map) => {
        if (alive) setLoadedBadge({ setId, badge: map.get(setId) ?? null });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [visible, setId]);

  if (!exercise) return null;

  const activeJob = jobs.find((j) => isVbtJobActive(j) && j.exerciseId === exerciseId) ?? null;
  const doneJob = !badge
    ? [...jobs].reverse().find((j) => j.status === 'done' && j.exerciseId === exerciseId && j.sessionId) ?? null
    : null;
  const existingSessionId = badge?.sessionId ?? doneJob?.sessionId ?? null;

  const openAnalyze = () => {
    onClose();
    router.push({
      pathname: '/vbt/analyze',
      params: {
        exerciseId: exercise.exerciseId,
        ...(set ? { setId: set.id } : {}),
        workoutId,
      },
    } as never);
  };

  const openLive = () => {
    onClose();
    router.push({
      pathname: '/vbt/live',
      params: {
        exerciseId: exercise.exerciseId,
        ...(set ? { setId: set.id } : {}),
        workoutId,
      },
    } as never);
  };

  const openResult = () => {
    if (!existingSessionId) return;
    onClose();
    router.push({ pathname: '/vbt/session/[id]', params: { id: existingSessionId } } as never);
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={t('vbt.workoutQuickTitle')}
      subtitle={set ? `${exercise.name} · ${t('simple.setNumber', { number: set.index })}` : exercise.name}
      body={t('vbt.workoutQuickBody')}
    >
      {activeJob ? (
        <View style={[styles.statusBox, { backgroundColor: palette.accentSoft, borderColor: palette.accent }]}>
          <Tag color={palette.accent}>{t('vbt.bgProcessingTitle', { name: activeJob.exerciseName })}</Tag>
          <Body>
            {t('vbt.workoutBgRunning', {
              done: activeJob.doneFrames,
              total: activeJob.estimatedTotalFrames || '?',
            })}
          </Body>
        </View>
      ) : null}

      {existingSessionId ? (
        <ActionButton
          icon="analytics-outline"
          label={
            badge
              ? badge.totalReps === 0
                ? t('vbt.bgOpenAction')
                : badge.fastestMeanVelocityMs !== null
                  ? t('vbt.workoutViewResult', {
                      mcv: badge.fastestMeanVelocityMs.toFixed(2),
                      loss: Math.round(badge.velocityLossPct ?? 0),
                    })
                  : t('vbt.workoutViewNorm', {
                      count: badge.totalReps,
                      loss: Math.round(badge.velocityLossPct ?? 0),
                    })
              : t('vbt.bgOpenAction')
          }
          onPress={openResult}
        />
      ) : null}

      <ActionButton
        icon="videocam-outline"
        label={t('vbt.analyzeVideo')}
        onPress={openAnalyze}
      />
      <ActionButton
        secondary
        icon="camera-outline"
        label={t('vbt.liveTitle')}
        onPress={openLive}
      />
      <ActionButton
        variant="ghost"
        label={t('common.cancel')}
        onPress={onClose}
      />
    </Sheet>
  );
}

const baseStyles = StyleSheet.create({
  statusBox: {
    borderRadius: radii.control,
    borderWidth: 1,
    padding: spacing.md,
    gap: spacing.xs,
  },
});
