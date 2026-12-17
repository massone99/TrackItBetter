import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { fitLoadVelocityProfile, type LoadVelocityPoint } from '../../../src/domain/vbt';
import { getExerciseById } from '../../../src/features/exercises/repository';
import { LoadVelocityChart } from '../../../src/features/vbt/components/VbtCharts';
import {
  getVbtLoadVelocityPoints,
  listVbtSessions,
  type VbtSessionSummary,
} from '../../../src/features/vbt/repository';
import { ShowMore, usePaged } from '../../../src/shared/components/paging';
import {
  ActionButton,
  Body,
  Card,
  Chip,
  EmptyState,
  IconButton,
  ListGroup,
  ListRow,
  Metric,
  PageHeading,
  Screen,
  SectionTitle,
  SkeletonCard,
  SkeletonList,
} from '../../../src/shared/components/ui';
import { LIST_COMPRESSED_KEY } from '../../../src/shared/settings/preferences';
import { useBooleanPreference } from '../../../src/shared/settings/useBooleanPreference';
import { useTheme } from '../../../src/shared/theme/ThemeProvider';
import { useScaledStyles } from '../../../src/shared/theme/useScaledStyles';

export default function VbtExerciseHistoryScreen() {
  const styles = useScaledStyles(baseStyles);
  const { exerciseId } = useLocalSearchParams<{ exerciseId: string }>();
  const { t, i18n } = useTranslation();
  const { largeText } = useTheme();
  const [barebone, toggleBarebone] = useBooleanPreference(LIST_COMPRESSED_KEY, true);

  const [exerciseName, setExerciseName] = useState('');
  const [sessions, setSessions] = useState<VbtSessionSummary[] | null>(null);
  const [lvPoints, setLvPoints] = useState<LoadVelocityPoint[]>([]);
  const [selectedApparatus, setSelectedApparatus] = useState<string | null | 'all'>('all');

  useFocusEffect(
    useCallback(() => {
      if (!exerciseId) return;
      let active = true;
      void Promise.all([
        getExerciseById(exerciseId),
        listVbtSessions({ exerciseId, limit: 200 }),
        getVbtLoadVelocityPoints(exerciseId, selectedApparatus === 'all' ? undefined : selectedApparatus),
      ]).then(([ex, loadedSessions, points]) => {
        if (!active) return;
        setExerciseName(ex?.name ?? exerciseId);
        setSessions(loadedSessions);
        setLvPoints(points);
      });
      return () => {
        active = false;
      };
    }, [exerciseId, selectedApparatus]),
  );

  const distinctApparatus = useMemo(() => {
    const ids = new Set<string>();
    for (const s of sessions ?? []) {
      if (s.apparatusId) ids.add(s.apparatusId);
    }
    return [...ids];
  }, [sessions]);

  const regression = useMemo(() => fitLoadVelocityProfile(lvPoints), [lvPoints]);
  const fastestSession = useMemo(() => {
    const calibrated = (sessions ?? []).filter((s) => s.fastestMeanVelocityMs !== null);
    if (calibrated.length === 0) return null;
    return calibrated.reduce((best, cur) =>
      (cur.fastestMeanVelocityMs ?? 0) > (best.fastestMeanVelocityMs ?? 0) ? cur : best,
    );
  }, [sessions]);

  const paged = usePaged(sessions ?? [], 15);
  const locale = i18n.language === 'it' ? 'it-IT' : 'en-US';

  return (
    <Screen>
      <PageHeading
        title={exerciseName || t('vbt.historyTitle')}
        subtitle={t('vbt.historyTitle')}
        action={
          <IconButton
            icon="options-outline"
            label={t('vbt.settingsTitle')}
            onPress={() => router.push('/vbt/settings' as never)}
          />
        }
      />

      <Card style={styles.cardGap}>
        <View style={[styles.metricRow, largeText && styles.metricStacked]}>
          <Metric label={t('progress.sessions')} value={sessions?.length ?? 0} />
          <Metric
            label={t('vbt.fastestMcv')}
            value={fastestSession?.fastestMeanVelocityMs != null ? `${fastestSession.fastestMeanVelocityMs.toFixed(2)} m/s` : '—'}
          />
        </View>
        <View style={styles.btnRow}>
          <ActionButton
            icon="videocam-outline"
            label={t('vbt.analyzeVideo')}
            onPress={() => router.push({ pathname: '/vbt/analyze', params: { exerciseId } } as never)}
          />
          <ActionButton
            icon="radio"
            secondary
            label={t('vbt.liveCamera')}
            onPress={() => router.push({ pathname: '/vbt/live', params: { exerciseId } } as never)}
          />
        </View>
      </Card>

      <Card style={styles.cardGap}>
        <SectionTitle title={t('vbt.loadVelocityTitle')} />
        <Body>{t('vbt.loadVelocityHint')}</Body>
        {distinctApparatus.length > 1 ? (
          <View style={styles.chipWrap}>
            <Chip label={t('vbt.filterAll')} selected={selectedApparatus === 'all'} onPress={() => setSelectedApparatus('all')} />
            {distinctApparatus.map((appId) => (
              <Chip
                key={appId}
                label={appId}
                selected={selectedApparatus === appId}
                onPress={() => setSelectedApparatus(appId)}
              />
            ))}
          </View>
        ) : null}
        <LoadVelocityChart
          regression={regression}
          onSelectSession={(sessionId) =>
            router.push({ pathname: '/vbt/session/[id]', params: { id: sessionId } } as never)
          }
        />
      </Card>

      <View style={styles.sectionRow}>
        <SectionTitle title={t('vbt.recentSessions')} />
        <Chip icon="list-outline" label={t('programsList.barebone')} selected={barebone} onPress={() => toggleBarebone()} />
      </View>

      {sessions === null ? (
        <>
          <SkeletonCard lines={3} />
          <SkeletonList rows={3} />
        </>
      ) : sessions.length === 0 ? (
        <EmptyState
          icon="speedometer-outline"
          title={t('vbt.emptySessions')}
          body={t('vbt.emptySessionsBody')}
          action={
            <ActionButton
              icon="videocam-outline"
              label={t('vbt.analyzeVideo')}
              onPress={() => router.push({ pathname: '/vbt/analyze', params: { exerciseId } } as never)}
            />
          }
        />
      ) : (
        <ListGroup>
          {paged.shown.map((s) => {
            const reps = s.strictRepCount + s.partialRepCount + s.failedRepCount + s.uncertainRepCount;
            const loadText = s.netLoadKg !== null ? `${s.netLoadKg.toFixed(1)} kg` : `+${s.externalLoadKg} kg`;
            const vel =
              s.fastestMeanVelocityMs !== null
                ? `${s.fastestMeanVelocityMs.toFixed(2)} m/s`
                : s.fastestMeanVelocityNorm !== null
                  ? `${s.fastestMeanVelocityNorm.toFixed(2)} /s`
                  : '—';
            const subtitle = barebone
              ? undefined
              : [
                  t('vbt.repsSummaryShort', { count: reps }),
                  s.velocityLossPct !== null ? t('vbt.lossShort', { pct: Math.round(s.velocityLossPct) }) : null,
                ]
                  .filter(Boolean)
                  .join(' · ');
            return (
              <ListRow
                key={s.id}
                icon={barebone ? undefined : 'speedometer-outline'}
                title={`${s.recordedAt.toLocaleDateString(locale, { month: 'short', day: 'numeric' })} · ${loadText}`}
                subtitle={subtitle}
                value={vel}
                onPress={() => router.push({ pathname: '/vbt/session/[id]', params: { id: s.id } } as never)}
              />
            );
          })}
          <ShowMore remaining={paged.remaining} onPress={paged.more} />
        </ListGroup>
      )}
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  metricRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  metricStacked: { flexDirection: 'column' },
  btnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  sectionRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  cardGap: { gap: 12 },
});
