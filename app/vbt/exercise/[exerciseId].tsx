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
import { ActionButton, Body, Card, Heading, ListGroup, ListRow, Metric, PageHeading, Screen, SectionTitle } from '../../../src/shared/components/ui';
import { useTheme } from '../../../src/shared/theme/ThemeProvider';
import { useScaledStyles } from '../../../src/shared/theme/useScaledStyles';

export default function VbtExerciseHistoryScreen() {
  const styles = useScaledStyles(baseStyles);
  const { exerciseId } = useLocalSearchParams<{ exerciseId: string }>();
  const { t, i18n } = useTranslation();
  const { largeText } = useTheme();
  const [exerciseName, setExerciseName] = useState('');
  const [sessions, setSessions] = useState<VbtSessionSummary[]>([]);
  const [lvPoints, setLvPoints] = useState<LoadVelocityPoint[]>([]);

  useFocusEffect(
    useCallback(() => {
      if (!exerciseId) return;
      let active = true;
      void Promise.all([
        getExerciseById(exerciseId),
        listVbtSessions({ exerciseId, limit: 50 }),
        getVbtLoadVelocityPoints(exerciseId),
      ]).then(([ex, loadedSessions, points]) => {
        if (!active) return;
        setExerciseName(ex?.name ?? exerciseId);
        setSessions(loadedSessions);
        setLvPoints(points);
      });
      return () => {
        active = false;
      };
    }, [exerciseId]),
  );

  const regression = useMemo(() => fitLoadVelocityProfile(lvPoints), [lvPoints]);
  const fastestSession = useMemo(() => {
    const calibrated = sessions.filter((s) => s.fastestMeanVelocityMs !== null);
    if (calibrated.length === 0) return null;
    return calibrated.reduce((best, cur) =>
      (cur.fastestMeanVelocityMs ?? 0) > (best.fastestMeanVelocityMs ?? 0) ? cur : best,
    );
  }, [sessions]);

  const locale = i18n.language === 'it' ? 'it-IT' : 'en-US';

  return (
    <Screen>
      <PageHeading title={exerciseName || t('vbt.historyTitle')} subtitle={t('vbt.historyTitle')} />

      <Card>
        <View style={[styles.metricRow, largeText && styles.metricStacked]}>
          <Metric label={t('progress.sessions')} value={sessions.length} />
          <Metric
            label={t('vbt.fastestMcv')}
            value={fastestSession?.fastestMeanVelocityMs != null ? `${fastestSession.fastestMeanVelocityMs.toFixed(2)} m/s` : '—'}
          />
        </View>
        <ActionButton
          icon="videocam-outline"
          label={t('vbt.analyzeVideo')}
          onPress={() => router.push({ pathname: '/vbt/analyze', params: { exerciseId } } as never)}
        />
      </Card>

      <Card style={styles.cardGap}>
        <SectionTitle title={t('vbt.loadVelocityTitle')} />
        <Body>{t('vbt.loadVelocityHint')}</Body>
        <LoadVelocityChart regression={regression} />
      </Card>

      <Heading>{t('vbt.recentSessions')}</Heading>
      <ListGroup>
        {sessions.map((s) => {
          const reps = s.strictRepCount + s.partialRepCount + s.failedRepCount + s.uncertainRepCount;
          const loadText = s.netLoadKg !== null ? `${s.netLoadKg.toFixed(1)} kg` : `+${s.externalLoadKg} kg`;
          const vel =
            s.fastestMeanVelocityMs !== null
              ? `${s.fastestMeanVelocityMs.toFixed(2)} m/s`
              : s.fastestMeanVelocityNorm !== null
                ? `${s.fastestMeanVelocityNorm.toFixed(2)} /s`
                : '—';
          return (
            <ListRow
              key={s.id}
              icon="speedometer-outline"
              title={`${s.recordedAt.toLocaleDateString(locale, { month: 'short', day: 'numeric' })} · ${loadText}`}
              subtitle={`${reps} reps · ${s.velocityLossPct !== null ? `${Math.round(s.velocityLossPct)}% loss` : ''}`}
              value={vel}
              onPress={() => router.push({ pathname: '/vbt/session/[id]', params: { id: s.id } } as never)}
            />
          );
        })}
      </ListGroup>
    </Screen>
  );
}

const baseStyles = StyleSheet.create({
  metricRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginBottom: 12 },
  metricStacked: { flexDirection: 'column' },
  cardGap: { gap: 12 },
});
