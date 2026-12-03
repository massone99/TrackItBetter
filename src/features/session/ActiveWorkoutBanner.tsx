import { router, usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Pressable, StyleSheet, View } from 'react-native';
import { completedSetCount, groupSets } from '../../domain/setPairs';
import { Icon, Text, tapFeedback } from '../../shared/components/ui';
import { useInk } from '../../shared/theme/ink';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { MIN_TOUCH_TARGET, radii, spacing } from '../../shared/theme/tokens';
import { fonts } from '../../shared/theme/typography';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { getActiveWorkout } from './repository';
import { displayWorkoutName } from './workoutName';

interface ActiveSummary {
  id: string;
  name: string;
  startedAt: Date;
  done: number;
  total: number;
}

/**
 * Compact floating banner shown above the tab bar (or beside the rail on wide screens) when an
 * active workout is in progress and the user is browsing another tab, so returning takes one tap.
 */
export function ActiveWorkoutBanner({ bottomOffset, leftOffset }: { bottomOffset: number; leftOffset: number }) {
  const pathname = usePathname();
  const { t } = useTranslation();
  const { palette } = useTheme();
  const ink = useInk();
  const styles = useScaledStyles(baseStyles);
  const [active, setActive] = useState<ActiveSummary | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let mounted = true;
    const refresh = () => {
      void getActiveWorkout().then((workout) => {
        if (!mounted) return;
        if (!workout) {
          setActive(null);
          return;
        }
        const total = workout.exercises.reduce((sum, exercise) => sum + groupSets(exercise.sets).length, 0);
        const done = workout.exercises.reduce((sum, exercise) => sum + completedSetCount(exercise.sets), 0);
        setActive({ id: workout.id, name: workout.name, startedAt: workout.startedAt, done, total });
        setNow(Date.now());
      }).catch(() => undefined);
    };
    refresh();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, [pathname]);

  const hasActive = active !== null;
  useEffect(() => {
    if (!hasActive) return;
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [hasActive]);

  if (!active || pathname === '/' || pathname === '/today') return null;

  const title = displayWorkoutName(active.name, t('log.pastName'));
  const minutes = Math.max(0, Math.round((now - active.startedAt.getTime()) / 60_000));
  const metaParts = [t('common.resumeWorkout'), `${minutes} min`];
  if (active.total > 0) metaParts.push(`${active.done}/${active.total}`);
  const meta = metaParts.join(' · ');

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: bottomOffset, left: leftOffset }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('common.resumeWorkout')}: ${title}`}
        onPress={() => {
          tapFeedback();
          router.push({ pathname: '/workout/[id]', params: { id: active.id } });
        }}
        style={({ pressed }) => [
          styles.banner,
          {
            backgroundColor: palette.hero,
            borderColor: ink,
            opacity: pressed ? 0.85 : 1,
          },
        ]}
      >
        <Icon name="play" size={18} color={palette.heroText} />
        <View style={styles.copy}>
          <Text numberOfLines={1} style={[styles.title, { color: palette.heroText }]}>{title}</Text>
          <Text numberOfLines={1} style={[styles.meta, { color: palette.heroTextMuted }]}>{meta}</Text>
        </View>
        <Icon name="chevron-forward" size={18} color={palette.heroText} />
      </Pressable>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    right: 12,
    alignItems: 'center',
  },
  banner: {
    width: '100%',
    maxWidth: 640,
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderWidth: 1,
    borderRadius: radii.control,
  },
  copy: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  title: {
    fontFamily: fonts.semibold,
    fontSize: 14,
    lineHeight: 18,
  },
  meta: {
    fontFamily: fonts.mono,
    fontSize: 12,
    lineHeight: 16,
  },
});
