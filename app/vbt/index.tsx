import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { listExercises } from '../../src/features/exercises/repository';
import { listVbtExerciseConfigs, listVbtSessions, type StoredVbtExerciseConfig, type VbtSessionSummary } from '../../src/features/vbt/repository';
import { ActionButton, Card, EmptyState, Heading, ListGroup, ListRow, PageHeading, Screen, SectionTitle } from '../../src/shared/components/ui';
import { ShowMore, usePaged } from '../../src/shared/components/paging';
import { useTheme } from '../../src/shared/theme/ThemeProvider';
import { useScaledStyles } from '../../src/shared/theme/useScaledStyles';

export default function VbtHubScreen() {
  const styles = useScaledStyles(baseStyles);
  const { t, i18n } = useTranslation();
  const { largeText } = useTheme();
  const [sessions, setSessions] = useState<VbtSessionSummary[] | null>(null);
  const [configs, setConfigs] = useState<{ config: StoredVbtExerciseConfig; name: string }[]>([]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      void Promise.all([listVbtSessions({ limit: 80 }), listVbtExerciseConfigs(), listExercises()]).then(
        ([loadedSessions, loadedConfigs, allExercises]) => {
          if (!active) return;
          const names = new Map(allExercises.map((e) => [e.id, e.name]));
          setSessions(loadedSessions);
          setConfigs(
            loadedConfigs
              .filter((c) => c.enabled && names.has(c.exerciseId))
              .map((c) => ({ config: c, name: names.get(c.exerciseId) ?? c.exerciseId }))
              .sort((a, b) => a.name.localeCompare(b.name)),
          );
        },
      );
      return () => {
        active = false;
      };
    }, []),
  );

  const pagedSessions = usePaged(sessions ?? [], 10);
  const pagedExercises = usePaged(configs, 8);
  const locale = i18n.language === 'it' ? 'it-IT' : 'en-US';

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
        <ListRow
          icon="options-outline"
          title={t('vbt.settingsTitle')}
          subtitle={t('vbt.settingsBody')}
          onPress={() => router.push('/vbt/settings' as never)}
        />
      </Card>

      <SectionTitle title={t('vbt.recentSessions')} />
      {sessions && sessions.length === 0 ? (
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
                  ? `${s.fastestMeanVelocityNorm.toFixed(2)} norm/s`
                  : '—';
            const lossText = s.velocityLossPct !== null ? `${Math.round(s.velocityLossPct)}%` : '0%';
            return (
              <ListRow
                key={s.id}
                icon="speedometer-outline"
                title={s.exerciseName}
                subtitle={`${s.recordedAt.toLocaleDateString(locale, { month: 'short', day: 'numeric' })} · ${totalReps} reps · ${lossText} loss`}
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
          <Heading>{t('vbt.enabledExercises')}</Heading>
          <ListGroup>
            {pagedExercises.shown.map(({ config, name }) => (
              <ListRow
                key={config.exerciseId}
                icon="analytics-outline"
                title={name}
                subtitle={t(`vbt.archetypes.${config.archetype}`)}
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
});
