import { completedSetCount } from '../../../src/domain/setPairs';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, StyleSheet, View } from 'react-native';
import { Text } from '../../../src/shared/components/Text';
import { captureRef } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import { getCompletedWorkout } from '../../../src/features/session/repository';
import type { CompletedWorkout } from '../../../src/features/session/repository';
import { ActionButton, Label, PageHeading, Screen, SkeletonCard } from '../../../src/shared/components/ui';
import { useTheme } from '../../../src/shared/theme/ThemeProvider';
import { useScaledStyles } from '../../../src/shared/theme/useScaledStyles';
import { goBack } from '../../../src/shared/navigation/goBack';
import { radii } from '../../../src/shared/theme/tokens';

export default function ShareWorkoutScreen() {
  const styles = useScaledStyles(baseStyles);
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const { palette } = useTheme();
  const cardRef = useRef<View>(null);
  const [workout, setWorkout] = useState<CompletedWorkout | null>(null);
  const [loading, setLoading] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getCompletedWorkout(id).then((value) => {
      if (active) setWorkout(value);
    }).catch(() => {
      if (active) setWorkout(null);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [id]);

  const share = useCallback(async () => {
    if (!workout || Platform.OS === 'web') {
      setError(t('shareCard.unavailable'));
      return;
    }
    setSharing(true);
    setError(null);
    try {
      if (!(await Sharing.isAvailableAsync())) throw new Error('sharing unavailable');
      const uri = await captureRef(cardRef, { format: 'png', quality: 1, result: 'tmpfile' });
      await Sharing.shareAsync(uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: t('shareCard.title') });
    } catch {
      setError(t('shareCard.error'));
    } finally {
      setSharing(false);
    }
  }, [workout, t]);

  const locale = i18n.language.startsWith('it') ? 'it-IT' : 'en-US';
  if (loading) return <Screen backdrop={null}><PageHeading title={t('shareCard.title')} subtitle={t('shareCard.loading')} /><SkeletonCard lines={4} /></Screen>;
  if (!workout) return <Screen backdrop={null}><PageHeading title={t('shareCard.title')} subtitle={t('shareCard.unavailable')} /><ActionButton label={t('history.back')} onPress={() => goBack('/(tabs)/log')} /></Screen>;

  const duration = Math.max(0, Math.round((workout.endedAt.getTime() - workout.startedAt.getTime()) / 60_000));
  const completedSets = workout.exercises.flatMap((exercise) => exercise.sets).filter((set) => set.completedAt).length;
  const movements = workout.exercises.filter((exercise) => exercise.sets.some((set) => set.completedAt));
  return (
    <Screen backdrop={null}>
      <PageHeading title={t('shareCard.title')} subtitle={t('shareCard.help')} />
      <View ref={cardRef} collapsable={false} style={[styles.shareCanvas, { backgroundColor: palette.surface, borderColor: palette.border }]}>
        <View style={[styles.brandMark, { backgroundColor: palette.accent }]}><Text {...CARD_TEXT} style={[styles.brandText, { color: palette.accentText }]}>TRACKITBETTER</Text></View>
        <Text {...CARD_TEXT} style={[styles.cardTitle, { color: palette.text }]}>{workout.name}</Text>
        <Text {...CARD_TEXT} style={[styles.cardDate, { color: palette.textMuted }]}>{workout.startedAt.toLocaleDateString(locale, { dateStyle: 'long' })}</Text>
        <View style={[styles.stats, { borderColor: palette.text }]}>
          <Stat value={`${completedSets}`} label={t('shareCard.sets')} palette={palette} />
          <Stat value={`${movements.length}`} label={t('shareCard.movements')} palette={palette} />
          <Stat value={`${duration} ${t('history.minutes')}`} label={t('shareCard.duration')} palette={palette} />
        </View>
        <View style={styles.movements}>
          {movements.slice(0, 5).map((exercise, index) => {
            const count = completedSetCount(exercise.sets);
            return (
              <View key={exercise.entryId} style={[styles.movementRow, index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: palette.border }]}>
                <Text {...CARD_TEXT} numberOfLines={1} style={[styles.movementName, { color: palette.text }]}>{exercise.name}</Text>
                <Text {...CARD_TEXT} style={[styles.movementCount, { color: palette.accentStrong }]}>{count} {t('shareCard.sets')}</Text>
              </View>
            );
          })}
        </View>
        {movements.length > 5 ? <Text {...CARD_TEXT} style={[styles.more, { color: palette.textMuted }]}>{t('shareCard.more', { count: movements.length - 5 })}</Text> : null}
        <Text {...CARD_TEXT} style={[styles.footer, { color: palette.textMuted }]}>{t('shareCard.footer')}</Text>
      </View>
      {error ? <Text accessibilityRole="alert" style={{ color: palette.warning }}>{error}</Text> : null}
      <ActionButton icon="share-outline" label={t(sharing ? 'shareCard.sharing' : 'shareCard.action')} disabled={sharing} onPress={() => { if (!sharing) void share(); }} />
      <ActionButton label={t('history.back')} secondary onPress={() => goBack('/(tabs)/log')} />
    </Screen>
  );
}

function Stat({ value, label, palette }: { value: string; label: string; palette: ReturnType<typeof useTheme>['palette'] }) {
  const styles = useScaledStyles(baseStyles);
  return <View style={styles.stat}><Text {...CARD_TEXT} style={[styles.statValue, { color: palette.accentStrong }]}>{value}</Text><Label {...CARD_TEXT} style={styles.statLabel}>{label}</Label></View>;
}

/** The card is an image for other people: its text keeps the same size whatever this phone's font size is. */
const CARD_TEXT = { maxFontSizeMultiplier: 1 };

const baseStyles = StyleSheet.create({
  shareCanvas: { width: '100%', padding: 24, borderRadius: radii.control, borderWidth: 1, gap: 14 },
  brandMark: { alignSelf: 'flex-start', paddingHorizontal: 11, paddingVertical: 7, borderRadius: radii.control },
  brandText: { fontSize: 12, fontWeight: '900', letterSpacing: 1.2 },
  cardTitle: { fontSize: 28, lineHeight: 34, fontWeight: '900', marginTop: 4 },
  cardDate: { fontSize: 14 },
  stats: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 4, paddingVertical: 10, borderTopWidth: 1, borderBottomWidth: 1 },
  stat: { gap: 3, flex: 1 },
  statValue: { fontSize: 20, fontWeight: '900', fontVariant: ['tabular-nums'] },
  statLabel: { fontSize: 12 },
  movements: { marginTop: 2 },
  movementRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, alignItems: 'center', paddingVertical: 8 },
  movementName: { flex: 1, fontSize: 14, fontWeight: '700' },
  movementCount: { fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  more: { fontSize: 12 },
  footer: { marginTop: 8, fontSize: 12 },
});
