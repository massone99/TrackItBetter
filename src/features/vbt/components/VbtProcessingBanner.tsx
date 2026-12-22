import { router, usePathname } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import {
  cancelVbtJob,
  dismissVbtJob,
  isVbtJobActive,
  retryVbtJob,
  useVbtBackgroundQueue,
} from '../backgroundQueue';
import { ActionButton, Icon, IconButton, Text } from '../../../shared/components/ui';
import { useAppInsets } from '../../../shared/layout/useAppInsets';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { fonts } from '../../../shared/theme/typography';
import { radii } from '../../../shared/theme/tokens';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';
import { pressable } from '../../../shared/components/pressable';

/**
 * Global floating status banner for background VBT video processing.
 * Visible across all tabs/screens (including active workouts) while a video is queued,
 * processing, or ready to open — automatically hidden on `/vbt/analyze` while watching inline.
 */
export function VbtProcessingBanner() {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const insets = useAppInsets();
  const pathname = usePathname();
  const jobs = useVbtBackgroundQueue();

  if (jobs.length === 0) return null;
  // On /vbt/analyze, inline progress is already shown prominently.
  if (pathname === '/vbt/analyze') return null;

  const activeJobs = jobs.filter(isVbtJobActive);
  const running = activeJobs.find((j) => j.status !== 'queued') ?? activeJobs[0] ?? null;
  const queuedCount = activeJobs.filter((j) => j.status === 'queued').length;
  const latestDone = [...jobs].reverse().find((j) => j.status === 'done') ?? null;
  const latestError = [...jobs].reverse().find((j) => j.status === 'error') ?? null;

  const focusJob = running ?? latestDone ?? latestError;
  if (!focusJob) return null;

  const progressPct =
    focusJob.status === 'saving'
      ? 95
      : focusJob.estimatedTotalFrames > 0
        ? Math.min(92, Math.max(6, Math.round((focusJob.doneFrames / focusJob.estimatedTotalFrames) * 100)))
        : focusJob.status === 'decoding'
          ? 12
          : 0;

  const borderColor =
    focusJob.status === 'done'
      ? palette.success
      : focusJob.status === 'error'
        ? palette.warning
        : palette.accent;

  return (
    <View
      pointerEvents="box-none"
      style={[styles.overlayWrap, { top: insets.top + 8 }]}
    >
      <View
        style={[
          styles.banner,
          { backgroundColor: palette.surface, borderColor },
        ]}
      >
        <View style={styles.row}>
          <View style={styles.iconWrap}>
            {isVbtJobActive(focusJob) ? (
              <ActivityIndicator size="small" color={palette.accentStrong} />
            ) : focusJob.status === 'done' ? (
              <Icon name="checkmark-circle" size={20} color={palette.success} />
            ) : (
              <Icon name="alert-circle-outline" size={20} color={palette.warning} />
            )}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={focusJob.exerciseName}
            onPress={() => {
              if (focusJob.status === 'done' && focusJob.sessionId) {
                const sid = focusJob.sessionId;
                dismissVbtJob(focusJob.id);
                router.push({ pathname: '/vbt/session/[id]', params: { id: sid } } as never);
              } else {
                router.push('/vbt' as never);
              }
            }}
            style={pressable(styles.textCol)}
          >
            <Text style={[styles.title, { color: palette.text }]} numberOfLines={1}>
              {focusJob.status === 'done'
                ? t('vbt.bgReadyTitle', { name: focusJob.exerciseName })
                : focusJob.status === 'error'
                  ? t('vbt.bgErrorTitle', { name: focusJob.exerciseName })
                  : t('vbt.bgProcessingTitle', { name: focusJob.exerciseName })}
            </Text>
            <Text style={[styles.sub, { color: palette.textMuted }]} numberOfLines={1}>
              {focusJob.status === 'done'
                ? t('vbt.bgTapToOpen')
                : focusJob.status === 'error'
                  ? focusJob.errorMessage ?? t('vbt.bgFailedGeneric')
                  : focusJob.status === 'saving'
                    ? t('vbt.bgSavingStage')
                    : focusJob.status === 'analyzing'
                      ? `${t('vbt.analyzingStage', {
                          done: focusJob.doneFrames,
                          total: focusJob.estimatedTotalFrames || '?',
                        })}${queuedCount > 0 ? ` · +${queuedCount}` : ''}`
                      : `${t('vbt.decodingStage')}${queuedCount > 0 ? ` · +${queuedCount}` : ''}`}
            </Text>
          </Pressable>

          <View style={styles.actions}>
            {focusJob.status === 'done' && focusJob.sessionId ? (
              <ActionButton
                compact
                label={t('vbt.bgOpenAction')}
                onPress={() => {
                  const sid = focusJob.sessionId!;
                  dismissVbtJob(focusJob.id);
                  router.push({ pathname: '/vbt/session/[id]', params: { id: sid } } as never);
                }}
              />
            ) : null}
            {focusJob.status === 'error' ? (
              <ActionButton compact secondary label={t('vbt.bgRetryAction')} onPress={() => retryVbtJob(focusJob.id)} />
            ) : null}
            {isVbtJobActive(focusJob) ? (
              <IconButton
                icon="close"
                tone="plain"
                label={t('vbt.cancel')}
                onPress={() => cancelVbtJob(focusJob.id)}
              />
            ) : (
              <IconButton
                icon="close"
                tone="plain"
                label={t('vbt.bgDismissAction')}
                onPress={() => dismissVbtJob(focusJob.id)}
              />
            )}
          </View>
        </View>

        {isVbtJobActive(focusJob) ? (
          <View style={[styles.progressTrack, { backgroundColor: palette.surfaceMuted }]}>
            <View
              style={[
                styles.progressFill,
                { width: `${progressPct}%`, backgroundColor: palette.accent },
              ]}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  overlayWrap: {
    position: 'absolute',
    left: 12,
    right: 12,
    zIndex: 50,
    elevation: 6,
  },
  banner: {
    borderRadius: radii.control,
    borderWidth: 1.5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconWrap: {
    width: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontFamily: fonts.semibold,
    fontSize: 13,
  },
  sub: {
    fontFamily: fonts.mono,
    fontSize: 12,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  progressTrack: {
    width: '100%',
    height: 4,
    borderRadius: radii.small,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
  },
});
