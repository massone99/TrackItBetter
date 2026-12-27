import { FORM_VALUES } from '../../domain/formRating';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import type { LastTimeComparison, Pairing } from '../../domain/lastTime';
import type { ExerciseRuleSuggestion } from '../../domain/progressionMethods';
import { extractActionableClusterPlan, type ActionableClusterPlan } from '../../domain/clusterProgression';
import { formatRuleSuggestion } from '../progressions/ruleText';
import { ActionButton, Icon, Label, tapFeedback, Text } from '../../shared/components/ui';
import { readBooleanPreference, writePreference } from '../../shared/settings/preferences';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { fonts } from '../../shared/theme/typography';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { formatNumber } from '../../shared/utils/format';
import { radii } from '../../shared/theme/tokens';
import { pressable } from '../../shared/components/pressable';
import { Chevron, Unfold } from '../../shared/components/Unfold';

/**
 * This session against the last one: a title line ("Vs last time · Sat 3 Oct", with a button that shows
 * last time's sets) and one cell per measure, each reading "8 today" over "last time 26". A beaten
 * value turns green with ↑ and the gain; a lower average form turns red with ↓. A lower average RPE
 * for the same work is a mini PR too.
 */
const LAST_TIME_OPEN_KEY = 'workout.lastTime.open';

export function LastTimeStrip({ comparison, metric, date, detail, nextStep, onApplyClusterSuggestion, onApplyTempo, live = false, finished = false }: {
  comparison: LastTimeComparison;
  /** The exercise's metric, which names the total (reps, time or metres). */
  metric: string;
  /** Day of last time's session, already formatted. */
  date: string;
  /** Last time's sets, shown on demand. */
  detail: string;
  /** Optional next-session progression cue derived from the exercise's rule and last time's sets. */
  nextStep?: ExerciseRuleSuggestion | null;
  /** Applies an actionable cluster progression suggestion to open working sets. */
  onApplyClusterSuggestion?: (plan: ActionableClusterPlan) => void;
  /** Puts the suggested tempo on the sets still to do; missing when they have it already. */
  onApplyTempo?: (tempo: string) => void;
  /** Under an exercise that already shows last time's day and sets at its top: only the comparison. */
  live?: boolean;
  /** Every set is done: the comparison opens by itself. */
  finished?: boolean;
}) {
  const { t } = useTranslation();
  const { palette } = useTheme();
  const styles = useScaledStyles(baseStyles);
  // The comparison folds away (closed by default; the choice is kept); the sets of last time open inside it.
  const [open, setOpen] = useState(false);
  const [kept, setBody] = useState(() => readBooleanPreference(LAST_TIME_OPEN_KEY, false));
  const [chosen, setChosen] = useState(false);
  const body = kept || (finished && !chosen);
  const title = live ? t('simple.compareLast') : t('lastTime.title', { date });
  const toggleBody = (value: boolean) => { setChosen(true); setBody(value); writePreference(LAST_TIME_OPEN_KEY, String(value)); };
  const formattedStep = formatRuleSuggestion(nextStep, t);
  const actionableCluster = extractActionableClusterPlan(nextStep);
  const { total, rest, form, rom, rpe, tempo, assist, assistUnknown, assistOrder, improved, worse } = comparison;
  const totalLabel = metric === 'time' || metric === 'time_load' ? t('lastTime.totalTime') : metric === 'distance' ? t('lastTime.totalMeters') : t('lastTime.totalReps');
  const cells: { key: string; label: string; pairing: Pairing; trend: 'up' | 'down' | null; delta: string | null; format: (value: number) => string }[] = [];
  const signed = (value: number) => `${value > 0 ? '+' : '−'}${formatNumber(Math.abs(Math.round(value * 10) / 10))}`;
  if (total) cells.push({ key: 'total', label: totalLabel, pairing: total, trend: improved.total ? 'up' : null, delta: improved.total && total.now !== null ? signed(total.now - total.last) : null, format: (value) => formatNumber(value) });
  if (rest) cells.push({ key: 'rest', label: t('lastTime.restAverage'), pairing: rest, trend: improved.rest ? 'up' : null, delta: improved.rest && rest.now !== null ? `${signed(rest.now - rest.last)} s` : null, format: (value) => `${value} s` });
  // Average RPE shows only when last time had one; lower is a mini PR only for the same work.
  if (rpe) cells.push({ key: 'rpe', label: t('lastTime.rpeAverage'), pairing: rpe, trend: improved.rpe ? 'up' : null, delta: improved.rpe && rpe.now !== null ? signed(rpe.now - rpe.last) : null, format: (value) => formatNumber(value) });
  // Slower is progress only for the same work; the tempo itself is on the sets.
  if (tempo) cells.push({ key: 'tempo', label: t('tempo.average'), pairing: tempo, trend: improved.tempo ? 'up' : null, delta: improved.tempo && tempo.now !== null ? `${signed(tempo.now - tempo.last)} s` : null, format: (value) => t('userProgram.secondsValue', { value: formatNumber(value) }) });
  if (assist) cells.push({ key: 'assist', label: t('lastTime.assistAverage'), pairing: assist, trend: improved.assist ? 'up' : null, delta: improved.assist && assist.now !== null ? `${signed(assist.now - assist.last)} kg` : null, format: (value) => `${formatNumber(value)} kg` });
  if (form) cells.push({ key: 'form', label: t('lastTime.formAverage', { value: '' }).trim(), pairing: form, trend: improved.form ? 'up' : worse.form ? 'down' : null, delta: form.now !== null && form.now !== form.last ? signed(form.now - form.last) : null, format: (value) => formatNumber(value) });
  if (rom) cells.push({ key: 'rom', label: t('lastTime.romAverage'), pairing: rom, trend: improved.rom ? 'up' : worse.rom ? 'down' : null, delta: rom.now !== null && rom.now !== rom.last ? signed(rom.now - rom.last) : null, format: (value) => formatNumber(value) });
  return (
    <View style={styles.wrap}>
      <View style={styles.titleRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: body }}
          accessibilityLabel={title}
          accessibilityHint={t(body ? 'lastTime.hideDetails' : 'lastTime.showDetails')}
          hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
          onPress={() => { tapFeedback(); toggleBody(!body); }}
          style={({ pressed }) => [styles.titleToggle, { opacity: pressed ? 0.7 : 1 }]}
        >
          <Text style={[styles.title, styles.titleText, { color: palette.textMuted }]}>{title}</Text>
          <Chevron open={body} size={18} color={palette.textMuted} />
        </Pressable>
        {live ? null : <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
          // The sets live inside the folding part: showing them opens it.
          onPress={() => { tapFeedback(); if (open) setOpen(false); else { setOpen(true); toggleBody(true); } }}
          style={({ pressed }) => [styles.toggle, { opacity: pressed ? 0.6 : 1 }]}
        >
          <Text style={[styles.toggleText, { color: palette.accentStrong }]}>{open ? t('lastTime.hideSets') : t('lastTime.showSets')}</Text>
          <Chevron open={open} size={16} color={palette.accentStrong} />
        </Pressable>}
      </View>
      {body ? (
        <Unfold style={styles.unfold}>
      <View style={styles.cells}>
        {cells.map((cell) => {
          const tone = cell.trend === 'up' ? palette.success : cell.trend === 'down' ? palette.warning : null;
          const now = cell.pairing.now === null ? '–' : cell.format(cell.pairing.now);
          const spoken = `${cell.label}: ${t('lastTime.todaySpoken', { value: now })}, ${t('lastTime.lastSpoken', { value: cell.format(cell.pairing.last) })}`
            + (cell.trend === 'up' ? `, ${t('lastTime.better')}` : cell.trend === 'down' ? `, ${t('lastTime.worse')}` : '');
          return (
            <View
              key={cell.key}
              accessible
              accessibilityLabel={spoken}
              style={[styles.cell, { borderColor: tone ?? palette.border }]}
            >
              <Text style={[styles.cellLabel, { color: palette.textMuted }]}>{cell.label}</Text>
              <View style={styles.values}>
                <Text style={[styles.now, { color: tone ?? palette.text }]}>{now}</Text>
                <Text style={[styles.today, { color: palette.textMuted }]}>{t('lastTime.today')}</Text>
                {cell.trend ? <Icon name={cell.trend === 'up' ? 'arrow-up' : 'arrow-down'} size={14} color={tone!} /> : null}
                {cell.trend && cell.delta ? <Text style={[styles.delta, { color: tone! }]}>{cell.delta}</Text> : null}
              </View>
              <Text style={[styles.last, { color: palette.textMuted }]}>{t('lastTime.lastValue', { value: cell.format(cell.pairing.last) })}</Text>
            </View>
          );
        })}
      </View>
      {assistOrder ? (
        // Without kg, the bands' strength order still says whether the help went down.
        <Label style={[styles.detail, assistOrder === 'less' ? { color: palette.success } : null]}>
          {`${t(`lastTime.assistOrder.${assistOrder}`)}${assistOrder === 'less' ? ' ↑' : ''}`}
        </Label>
      ) : null}
      {assistUnknown ? <Label style={styles.detail}>{t('lastTime.assistUnknown')}</Label> : null}
      {open ? <Unfold><Label style={styles.detail}>{detail}</Label></Unfold> : null}
      {formattedStep ? (
        <View style={styles.stepRow}>
          <Label style={[styles.detail, styles.stepLabel, { color: formattedStep.tone === 'warning' ? palette.warning : palette.accentStrong }]}>
            {formattedStep.text}
          </Label>
          {actionableCluster && onApplyClusterSuggestion ? (
            <ActionButton
              compact
              secondary
              icon="sparkles-outline"
              label={t('cluster.applySuggestion')}
              onPress={() => onApplyClusterSuggestion(actionableCluster)}
            />
          ) : nextStep?.kind === 'slow_tempo' && onApplyTempo ? (
            <ActionButton compact secondary icon="sparkles-outline" label={t('tempo.use', { value: nextStep.nextTempo })} onPress={() => onApplyTempo(nextStep.nextTempo)} />
          ) : null}
        </View>
      ) : null}
        </Unfold>
      ) : null}
    </View>
  );
}

/** The "how clean was it" rating, 1–5 in half steps, in the same chip style as the RPE row; tap the chosen one again to clear. */
export function FormRating({ value, onChange, sideLabel = '', scroll = false, rom = false }: { value: number | null; onChange: (value: number | null) => void; sideLabel?: string; /** One line that scrolls sideways (like the RPE row) instead of wrapping. */ scroll?: boolean; /** The same chips for the range of motion instead of the form. */ rom?: boolean }) {
  const { t } = useTranslation();
  const { palette } = useTheme();
  const styles = useScaledStyles(baseStyles);
  const strip = useRef<ScrollView>(null);
  const chips = FORM_VALUES.map((rating) => {
    const selected = value === rating;
    return (
      <Pressable
        key={rating}
        accessibilityRole="button"
        accessibilityLabel={`${sideLabel} ${t(rom ? 'lastTime.romRating' : 'lastTime.formRating', { value: formatNumber(rating) })}`.trim()}
        accessibilityState={{ selected }}
        hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
        onPress={() => { tapFeedback(); onChange(selected ? null : rating); }}
        style={pressable([styles.chip, { backgroundColor: selected ? palette.accent : 'transparent', borderColor: selected ? palette.accent : palette.border }])}
      >
        <Text style={[styles.chipText, { color: selected ? palette.accentText : palette.text }]}>{formatNumber(rating)}</Text>
      </Pressable>
    );
  });
  // Opens on the chosen value, or around 3,5 where most ratings land.
  const focus = Math.max(0, (value === null ? FORM_VALUES.indexOf(3.5) : FORM_VALUES.indexOf(value as (typeof FORM_VALUES)[number])) - 1);
  return (
    <View style={styles.formRow}>
      <View style={styles.formLabel}><Text style={[styles.formLabelText, { color: palette.textMuted }]}>{t(rom ? 'lastTime.rom' : 'lastTime.form')}</Text></View>
      {scroll ? (
        <ScrollView
          ref={strip}
          horizontal
          style={styles.formStrip}
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.formScroll}
          onLayout={() => strip.current?.scrollTo({ x: focus * FORM_STEP, animated: false })}
        >
          {chips}
        </ScrollView>
      ) : <View style={styles.formChips}>{chips}</View>}
    </View>
  );
}

/** Width of one chip plus the gap after it, so the strip can scroll to a value. */
const FORM_STEP = 40 + 8;

const baseStyles = StyleSheet.create({
  unfold: { gap: 4 },
  wrap: { gap: 4 },
  flex: { flex: 1, gap: 2 },
  compact: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, borderWidth: 1, borderRadius: radii.control, paddingHorizontal: 10, paddingVertical: 8, minHeight: 48 },
  compactLine: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18, fontVariant: ['tabular-nums'] },
  titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  titleToggle: { flexGrow: 1, flexShrink: 1, flexBasis: 160, minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: 8 },
  titleText: { flexShrink: 1 },
  title: { flexShrink: 1, fontFamily: fonts.semibold, fontSize: 13 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 32 },
  toggleText: { fontFamily: fonts.semibold, fontSize: 13 },
  // Cells wrap onto a second line at large font sizes instead of squeezing.
  cells: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  cell: { flexGrow: 1, flexBasis: 96, borderWidth: 1, borderRadius: radii.control, paddingHorizontal: 10, paddingVertical: 8, gap: 2 },
  cellLabel: { fontFamily: fonts.medium, fontSize: 12 },
  values: { flexDirection: 'row', alignItems: 'baseline', gap: 4, flexWrap: 'wrap' },
  now: { fontFamily: fonts.display, fontSize: 20, lineHeight: 24, fontVariant: ['tabular-nums'] },
  today: { fontFamily: fonts.medium, fontSize: 12 },
  delta: { fontFamily: fonts.semibold, fontSize: 12, fontVariant: ['tabular-nums'] },
  last: { fontFamily: fonts.medium, fontSize: 12, fontVariant: ['tabular-nums'] },
  detail: { marginTop: 2 },
  stepRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 4 },
  stepLabel: { flexGrow: 1, flexShrink: 1, flexBasis: 160 },
  formRow: { flexDirection: 'row', alignItems: 'flex-start' },
  formLabel: { minWidth: 40, minHeight: 36, paddingRight: 4, alignItems: 'center', justifyContent: 'center' },
  formLabelText: { fontFamily: fonts.semibold, fontSize: 12 },
  // Nine values (1 to 5 in half steps) wrap onto a second line on narrow screens.
  formStrip: { flex: 1, marginRight: 76 },
  formScroll: { gap: 8, paddingRight: 8 },
  formChips: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minWidth: 40, paddingHorizontal: 4, minHeight: 36, borderRadius: radii.control, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  chipText: { fontFamily: fonts.semibold, fontSize: 14, fontVariant: ['tabular-nums'] },
});
