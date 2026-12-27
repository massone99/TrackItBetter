import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { formatTempo, parseTempo, phaseSeconds, repSeconds, TEMPO_MAX_SEC, TEMPO_PHASES, TEMPO_PRESETS, type Tempo } from '../../domain/tempo';
import { pressable } from '../../shared/components/pressable';
import { ActionButton, Label, Stepper, tapFeedback, Text } from '../../shared/components/ui';
import { useMotion } from '../../shared/components/useMotion';
import { useInk } from '../../shared/theme/ink';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { MIN_TOUCH_TARGET, radii, spacing } from '../../shared/theme/tokens';
import { fonts } from '../../shared/theme/typography';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { tempoSentence } from './tempoText';

/**
 * How a rep is done: ready-made tempos, one rep drawn to scale (and played at its real speed), what it means in
 * words, and the seconds of each part. `reps` adds how long the set lasts.
 */
export function TempoEditor({ value, reps = null, asBefore, onChange }: {
  value: string | null;
  reps?: number | null;
  /** Adds the choice of saying nothing, so a workout starts with last time's tempo or the exercise's usual one. */
  asBefore?: { selected: boolean; onPress: () => void };
  onChange: (tempo: string | null) => void;
}) {
  const { t } = useTranslation();
  const { palette } = useTheme();
  const styles = useScaledStyles(baseStyles);
  const tempo = parseTempo(value);
  const seconds = repSeconds(value);
  return (
    <View style={styles.wrap}>
      <View style={styles.choices}>
        {asBefore ? <TempoChoice name={t('tempo.asBefore')} selected={asBefore.selected} onPress={asBefore.onPress} /> : null}
        <TempoChoice name={t('tempo.none')} wide={!asBefore} selected={tempo === null && !asBefore?.selected} onPress={() => onChange(null)} />
        {TEMPO_PRESETS.map((preset) => (
          <TempoChoice key={preset.id} name={t(`tempo.presets.${preset.id}`)} tempo={preset.tempo} selected={value === preset.tempo} onPress={() => onChange(preset.tempo)} />
        ))}
      </View>
      {tempo && seconds !== null ? (
        <>
          <OneRep key={value} tempo={tempo} />
          <View>
            <Text style={[styles.sentence, { color: palette.text }]}>{tempoSentence(tempo, t)}</Text>
            <Label>{[t('tempo.perRep', { value: seconds }), reps ? t('tempo.perSet', { count: reps, value: seconds * reps }) : null].filter(Boolean).join(' · ')}</Label>
          </View>
          <View>
            {TEMPO_PHASES.map((phase) => (
              <Stepper
                key={phase}
                layout="row"
                label={t(`tempo.phase.${phase}`)}
                value={tempo[phase]}
                display={phase === 'up' && tempo.up === 0 ? 'X' : t('userProgram.secondsValue', { value: tempo[phase] })}
                max={TEMPO_MAX_SEC}
                onChange={(next) => onChange(formatTempo({ ...tempo, [phase]: next }))}
              />
            ))}
          </View>
          <Label>{t('tempo.legend')}</Label>
        </>
      ) : <Label>{t(asBefore?.selected ? 'tempo.asBeforeBody' : 'tempo.noneBody')}</Label>}
    </View>
  );
}

/** A ready-made tempo: its name over its four numbers. */
function TempoChoice({ name, tempo, wide = false, selected, onPress }: { name: string; tempo?: string; wide?: boolean; selected: boolean; onPress: () => void }) {
  const { palette } = useTheme();
  const ink = useInk();
  const styles = useScaledStyles(baseStyles);
  const color = selected ? palette.accentStrong : palette.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tempo ? `${name} · ${tempo}` : name}
      accessibilityState={{ selected }}
      onPress={() => { tapFeedback('selection'); onPress(); }}
      style={pressable([styles.choice, wide && styles.wide, { backgroundColor: selected ? palette.accentSoft : palette.surface, borderColor: selected ? palette.accentStrong : ink }])}
    >
      <Text style={[styles.choiceName, { color }]}>{name}</Text>
      {tempo ? <Text style={[styles.choiceTempo, { color: selected ? palette.accentStrong : palette.textMuted }]}>{tempo}</Text> : null}
    </Pressable>
  );
}

/** One rep to scale: lowering in the accent colour, lifting in ink, pauses open. Playing it moves a marker in real time. */
function OneRep({ tempo }: { tempo: Tempo }) {
  const { t } = useTranslation();
  const { palette } = useTheme();
  const ink = useInk();
  const styles = useScaledStyles(baseStyles);
  const { calm } = useMotion();
  const at = useSharedValue(0);
  const [width, setWidth] = useState(0);
  // The part being done while it plays.
  const [playing, setPlaying] = useState<number | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const parts = TEMPO_PHASES.map((phase) => ({ phase, seconds: phaseSeconds(tempo, phase) })).filter((part) => part.seconds > 0);
  const total = parts.reduce((sum, part) => sum + part.seconds, 0);
  const stop = () => { timers.current.forEach(clearTimeout); timers.current = []; cancelAnimation(at); at.value = 0; setPlaying(null); };
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const play = () => {
    stop();
    let start = 0;
    setPlaying(0);
    parts.forEach((part, index) => {
      if (index > 0) timers.current.push(setTimeout(() => { tapFeedback('light'); setPlaying(index); }, start * 1000));
      start += part.seconds;
    });
    timers.current.push(setTimeout(() => { tapFeedback('medium'); stop(); }, total * 1000));
    // The marker is the information here, so it keeps real time at any animation speed.
    if (!calm) at.value = withTiming(1, { duration: total * 1000, easing: Easing.linear });
  };
  const marker = useAnimatedStyle(() => ({ transform: [{ translateX: at.value * width }] }));
  const now = playing === null ? null : parts[playing];
  return (
    <View style={styles.rep}>
      <View style={styles.track} onLayout={(event) => setWidth(event.nativeEvent.layout.width)} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {parts.map((part, index) => (
          <View
            key={part.phase}
            style={[
              styles.part,
              { flexGrow: part.seconds, borderColor: part.phase === 'down' ? palette.accent : ink, opacity: playing === null || playing === index ? 1 : 0.45 },
              part.phase === 'down' ? { backgroundColor: palette.accent } : part.phase === 'up' ? { backgroundColor: ink } : null,
            ]}
          />
        ))}
        {playing !== null && !calm ? <Animated.View testID="decor-tempo-marker" style={[styles.marker, { backgroundColor: palette.record }, marker]} /> : null}
      </View>
      <View style={styles.playRow}>
        <Text accessibilityLiveRegion="polite" style={[styles.now, { color: now ? palette.accentStrong : palette.textMuted }]}>{now ? t(`tempo.phase.${now.phase}`) : t('tempo.oneRep')}</Text>
        <ActionButton compact secondary icon={now ? 'stop' : 'play'} label={t(now ? 'tempo.stop' : 'tempo.play')} onPress={now ? stop : play} />
      </View>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  wrap: { gap: spacing.md },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  choice: { flexGrow: 1, flexBasis: '40%', minWidth: 120, minHeight: MIN_TOUCH_TARGET, justifyContent: 'center', paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderWidth: 1, borderRadius: radii.small },
  wide: { flexBasis: '100%' },
  choiceName: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 20 },
  choiceTempo: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 20 },
  sentence: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 22 },
  rep: { gap: spacing.sm },
  track: { flexDirection: 'row', gap: 2 },
  part: { flexBasis: 0, minHeight: 20, borderWidth: 1, borderRadius: radii.small },
  marker: { position: 'absolute', left: -1, top: -4, bottom: -4, width: 3, borderRadius: radii.small },
  playRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  now: { flexGrow: 1, flexShrink: 1, flexBasis: 140, fontFamily: fonts.semibold, fontSize: 14 },
});
