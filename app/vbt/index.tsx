import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { listExercises } from '../../src/features/exercises/repository';
import {
  cancelVbtJob,
  clearFinishedVbtJobs,
  dismissVbtJob,
  isVbtJobActive,
  retryVbtJob,
  useVbtBackgroundQueue,
} from '../../src/features/vbt/backgroundQueue';
import {
  getVbtStorageOverview,
  listVbtExerciseConfigs,
  listVbtSessions,
  type StoredVbtExerciseConfig,
  type VbtSessionSummary,
} from '../../src/features/vbt/repository';
import { formatStorageBytes, vbtVideoExists, type VbtStorageSummary } from '../../src/features/vbt/storage';
import { ShowMore, usePaged } from '../../src/shared/components/paging';
import {
  ActionButton,
  Card,
  Chip,
  EmptyState,
  IconButton,
  ListGroup,
  ListRow,
  PageHeading,
  Screen,
  SectionTitle,
  Tag,
} from '../../src/shared/components/ui';
import { LIST_COMPRESSED_KEY } from '../../src/shared/settings/preferences';
import { useBooleanPreference } from '../../src/shared/settings/useBooleanPreference';
import { useTheme } from '../../src/shared/theme/ThemeProvider';
import { useScaledStyles } from '../../src/shared/theme/useScaledStyles';

export default function VbtHubScreen() {
  const styles = useScaledStyles(baseStyles);
  const { t, i18n } = useTranslation();
  const { palette, largeText } = useTheme();
  const [barebone, toggleBarebone] = useBooleanPreference(LIST_COMPRESSED_KEY, true);
  const [sessions, setSessions] = useState<VbtSessionSummary[] | null>(null);
  const [configs, setConfigs] = useState<{ config: StoredVbtExerciseConfig; name: string }[]>([]);
  const [storage, setStorage] = useState<VbtStorageSummary | null>(null);
  const bgJobs = useVbtBackgroundQueue();

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void Promise.all([
        listVbtSessions({ limit: 200 }),
        listVbtExerciseConfigs(),
        listExercises(),
        getVbtStorageOverview(),
      ]).then(([loadedSessions, loadedConfigs, allExercises, storageOverview]) => {
        if (!active) return;
        const names = new Map(allExercises.map((e) => [e.id, e.name]));
        setSessions(loadedSessions);
        setStorage(storageOverview);
        setConfigs(
          loadedConfigs
            .filter((c) => c.enabled && names.has(c.exerciseId))
            .map((c) => ({ config: c, name: names.get(c.exerciseId) ?? c.exerciseId }))
            .sort((a, b) => a.name.localeCompare(b.name)),
        );
      });
      return () => {
        active = false;
      };
    }, []),
  );

  const pagedSessions = usePaged(sessions ?? [], 10);
  const pagedExercises = usePaged(configs, 8);
  const locale = i18n.language === 'it' ? 'it-IT' : 'en-US';

  const videosSubtitle = storage
    ? t('vbt.videosHubSummary', {
        count: storage.videoCount,
        size: formatStorageBytes(storage.videoBytes + storage.trackBytes),
      })
    : t('vbt.videosSubtitle');

  return (
    <Screen>
      <PageHeading title={t('vbt.title')} subtitle={t('vbt.subtitle')} />

      <Card style={styles.actionsCard}>
        <View style={[styles.actionsRow, largeText && styles.actionsStacked]}>
          <ActionButton
            icon="videocam-outline"
            label={t('vbt.analyzeVideo')}
            onPress={() => router.push('/vbt/analyze' as never)}
          />
          <ActionButton
            icon="radio"
            secondary
            label={t('vbt.liveCamera')}
            onPress={() => router.push('/vbt/live' as never)}
          />
        </View>
        <ListGroup>
          <ListRow
            icon="film-outline"
            title={t('vbt.videosTitle')}
            subtitle={videosSubtitle}
            value={storage && storage.videoCount > 0 ? String(storage.videoCount) : undefined}
            onPress={() => router.push('/vbt/videos' as never)}
          />
          <ListRow
            icon="options-outline"
            title={t('vbt.settingsTitle')}
            subtitle={t('vbt.settingsBody')}
            onPress={() => router.push('/vbt/settings' as never)}
          />
        </ListGroup>
      </Card>

      {bgJobs.length > 0 ? (
        <Card style={styles.actionsCard}>
          <View style={styles.sectionRow}>
            <SectionTitle title={t('vbt.bgQueueTitle')} />
            {bgJobs.some((j) => !isVbtJobActive(j)) ? (
              <ActionButton compact secondary label={t('vbt.bgClearFinished')} onPress={clearFinishedVbtJobs} />
            ) : null}
          </View>
          <ListGroup>
            {bgJobs.map((job) => {
              const statusText =
                job.status === 'done'
                  ? t('vbt.bgTapToOpen')
                  : job.status === 'error'
                    ? job.errorMessage ?? t('vbt.bgFailedGeneric')
                    : job.status === 'queued'
                      ? t('vbt.bgQueuedStage')
                      : job.status === 'saving'
                        ? t('vbt.bgSavingStage')
                        : job.status === 'analyzing'
                          ? t('vbt.analyzingStage', {
                              done: job.doneFrames,
                              total: job.estimatedTotalFrames || '?',
                            })
                          : t('vbt.decodingStage');
              return (
                <ListRow
                  key={job.id}
                  icon={
                    job.status === 'done'
                      ? 'checkmark-circle'
                      : job.status === 'error'
                        ? 'alert-circle-outline'
                        : 'hourglass-outline'
                  }
                  title={job.exerciseName}
                  subtitle={statusText}
                  onPress={
                    job.status === 'done' && job.sessionId
                      ? () => {
                          const sid = job.sessionId!;
                          dismissVbtJob(job.id);
                          router.push({ pathname: '/vbt/session/[id]', params: { id: sid } } as never);
                        }
                      : undefined
                  }
                  trailing={
                    job.status === 'error' ? (
                      <ActionButton compact secondary label={t('vbt.bgRetryAction')} onPress={() => retryVbtJob(job.id)} />
                    ) : isVbtJobActive(job) ? (
                      <IconButton icon="close" tone="plain" label={t('vbt.cancel')} onPress={() => cancelVbtJob(job.id)} />
                    ) : (
                      <IconButton icon="close" tone="plain" label={t('vbt.bgDismissAction')} onPress={() => dismissVbtJob(job.id)} />
                    )
                  }
                />
              );
            })}
          </ListGroup>
          {bgJobs.some(isVbtJobActive) ? (
            <View style={styles.actionsRow}>
              <Tag color={palette.accent}>{t('vbt.bgSafeToLeaveHint')}</Tag>
            </View>
          ) : null}
        </Card>
      ) : null}

      <View style={styles.sectionRow}>
        <SectionTitle title={t('vbt.recentSessions')} />
        <Chip icon="list-outline" label={t('programsList.barebone')} selected={barebone} onPress={() => toggleBarebone()} />
      </View>

      {sessions === null ? (
        <ActivityIndicator color={palette.accentStrong} />
      ) : sessions.length === 0 ? (
        <EmptyState
          icon="speedometer-outline"
          title={t('vbt.emptySessions')}
          body={t('vbt.emptySessionsBody')}
          action={<ActionButton icon="videocam-outline" label={t('vbt.analyzeVideo')} onPress={() => router.push('/vbt/analyze' as never)} />}
        />
      ) : (
        <ListGroup>
          {pagedSessions.shown.map((s) => {
            const totalReps = s.strictRepCount + s.partialRepCount + s.failedRepCount + s.uncertainRepCount;
            const velLabel =
              s.fastestMeanVelocityMs !== null
                ? `${s.fastestMeanVelocityMs.toFixed(2)} m/s`
                : s.fastestMeanVelocityNorm !== null
                  ? `${s.fastestMeanVelocityNorm.toFixed(2)} /s`
                  : '—';
            const hasVideo = vbtVideoExists(s.videoFileName);
            const parts = [
              s.recordedAt.toLocaleDateString(locale, { month: 'short', day: 'numeric' }),
              t('vbt.repsSummaryShort', { count: totalReps }),
              s.velocityLossPct !== null ? t('vbt.lossShort', { pct: Math.round(s.velocityLossPct) }) : null,
              hasVideo ? t('vbt.videoAttached') : null,
            ].filter(Boolean);
            return (
              <ListRow
                key={s.id}
                icon={barebone ? undefined : hasVideo ? 'videocam-outline' : 'speedometer-outline'}
                title={s.exerciseName}
                subtitle={barebone ? undefined : parts.join(' · ')}
                value={velLabel}
                onPress={() => router.push({ pathname: '/vbt/session/[id]', params: { id: s.id } } as never)}
              />
            );
          })}
          <ShowMore remaining={pagedSessions.remaining} onPress={pagedSessions.more} />
        </ListGroup>
      )}

      {configs.length > 0 ? (
        <>
          <SectionTitle title={t('vbt.enabledExercises')} />
          <ListGroup>
            {pagedExercises.shown.map(({ config, name }) => (
              <ListRow
                key={config.exerciseId}
                icon={barebone ? undefined : 'analytics-outline'}
                title={name}
                subtitle={barebone ? undefined : t(`vbt.archetypes.${config.archetype}`)}
                onPress={() => router.push({ pathname: '/vbt/exercise/[exerciseId]', params: { exerciseId: config.exerciseId } } as never)}
              />
            ))}
            <ShowMore remaining={pagedExercises.remaining} onPress={pagedExercises.more} />
          </ListGroup>
        </>
      ) : null}
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  actionsCard: { gap: 12 },
  actionsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actionsStacked: { flexDirection: 'column' },
  sectionRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
});
