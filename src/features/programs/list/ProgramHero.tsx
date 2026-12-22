import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { estimateSessionSeconds, sessionSetCount, type UserProgram, type UserProgramSession } from '../../../domain/userProgram';
import { WeekStrip } from '../cycle/WeekStrip';
import { weekText } from '../cycle/weekText';
import { dueSession, dueState, type DueContext } from '../dueNow';
import { readDefaultRest } from '../../session/restDefaults';
import { AnimatedProgressFill, StaggerReveal } from '../../../shared/components/Motion';
import { ActionButton, Icon, Text, tapFeedback } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { fonts } from '../../../shared/theme/typography';
import { radii, spacing } from '../../../shared/theme/tokens';
import { formatMinutes } from '../../../shared/utils/format';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';
import { pressable } from '../../../shared/components/pressable';

const NO_METRICS: ReadonlyMap<string, string> = new Map();

/** Up next: the next workout of the program in hand, its size, and one tap to start it. */
export function ProgramHero({ program, next, due, starting, onOpen, onStart }: {
  program: UserProgram;
  next: UserProgramSession;
  recentNames: readonly string[];
  /** This week's numbers, once loaded. */
  due?: DueContext | null;
  starting: boolean;
  onOpen: () => void;
  onStart: () => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const position = program.sessions.findIndex((session) => session.id === next.id) + 1;
  const today = due ? dueSession(program, next, due) : next;
  const state = due ? dueState(program, due) : null;
  const seconds = estimateSessionSeconds(today, NO_METRICS, readDefaultRest('working'));
  const cycleProgress = program.sessions.length > 0 ? Math.max(1, position) / program.sessions.length : 0;
  return (
    <StaggerReveal delay={0}>
      <View style={[styles.hero, { backgroundColor: palette.hero }]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${program.name}, ${t('programsList.openProgram')}`} onPress={() => { tapFeedback(); onOpen(); }} style={pressable(styles.top)}>
          <View style={[styles.eyebrowPill, { backgroundColor: palette.heroOverlay }]}>
            <Text style={[styles.eyebrow, { color: palette.heroText }]}>{t('simple.upNextProgram', { program: program.name, current: Math.max(1, position), total: program.sessions.length })}</Text>
            <Icon name="chevron-forward" size={14} color={palette.heroTextMuted} />
          </View>
          <Text style={[styles.name, { color: palette.heroText }]}>{next.name}</Text>
          <Text style={[styles.meta, { color: palette.heroTextMuted }]}>{t('home.sessionMeta', { count: next.exercises.length, sets: sessionSetCount(today), minutes: formatMinutes(seconds) })}</Text>
        </Pressable>
        {/* A weekly progression says more about where you are than the place in the rotation. */}
        {program.cycle && state ? (
          <View style={styles.week}>
            <WeekStrip onHero weeks={program.cycle.weeks} current={state.week} />
            <Text style={[styles.meta, { color: palette.heroTextMuted }]}>{`${t('cycle.weekOf', { week: state.week + 1, total: program.cycle.weeks.length })} · ${weekText(program.cycle, state.week, t)}`}</Text>
          </View>
        ) : <AnimatedProgressFill progress={cycleProgress} color={palette.heroText} trackColor={palette.heroOverlay} height={4} delay={100} />}
        <ActionButton variant="inverse" icon="play" label={starting ? t('programBuilder.starting') : t('userProgram.start')} disabled={starting} onPress={onStart} />
      </View>
    </StaggerReveal>
  );
}

const baseStyles = StyleSheet.create({
  hero: { borderRadius: radii.surface, padding: spacing.lg, gap: spacing.md },
  week: { gap: 6 },
  top: { gap: 4, minHeight: 48 },
  eyebrowPill: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 4, borderRadius: radii.pill },
  eyebrow: { fontFamily: fonts.monoSemibold, fontSize: 12, lineHeight: 16, letterSpacing: 0.7, textTransform: 'uppercase' },
  name: { fontFamily: fonts.display, fontSize: 30, lineHeight: 34, textTransform: 'uppercase' },
  meta: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22 },
});
