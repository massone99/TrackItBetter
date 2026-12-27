import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';
import { fonts } from '../theme/typography';
import { useScaledStyles } from '../theme/useScaledStyles';
import { ActionButton, Chip, Icon, IconButton, NumberEdit, Sheet, Text, tapFeedback } from './ui';
import { Wheel } from './Wheel';
import { formatClock } from '../utils/format';
import { radii, spacing } from '../theme/tokens';
import { pressable } from './pressable';

const dayStart = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** A tappable row (label left, value right) that unfolds its picker underneath. */
export function FieldRow({ label, value, icon, open, disabled = false, onToggle }: { label: string; value: string; icon: 'calendar-outline' | 'time-outline' | 'timer-outline'; open: boolean; disabled?: boolean; onToggle: () => void }) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      accessibilityState={{ expanded: open, disabled }}
      disabled={disabled}
      onPress={() => { tapFeedback(); onToggle(); }}
      style={pressable(styles.row)}
    >
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={[styles.rowValue, { backgroundColor: open ? palette.accentSoft : palette.surfaceMuted }]}>
        <Icon name={icon} size={16} color={open ? palette.accentStrong : palette.textMuted} />
        <Text style={[styles.rowValueText, { color: open ? palette.accentStrong : palette.text }]}>{value}</Text>
      </View>
    </Pressable>
  );
}

/** Day picker: a month grid that keeps the time of day of `value`. Days before `minDate` and after `maxDate` are disabled. */
export function DateField({ label, value, locale, minDate, maxDate, defaultOpen = false, onChange }: {
  label: string;
  value: Date;
  locale: string;
  minDate?: Date;
  maxDate?: Date;
  defaultOpen?: boolean;
  onChange: (next: Date) => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const { t } = useTranslation();
  const [open, setOpen] = useState(defaultOpen);
  const [month, setMonth] = useState(() => new Date(value.getFullYear(), value.getMonth(), 1));
  const today = new Date();
  const first = minDate ? dayStart(minDate) : null;
  const limit = dayStart(maxDate ?? new Date(8640000000000000));

  const days = useMemo(() => {
    const offset = (month.getDay() + 6) % 7;
    return Array.from({ length: 42 }, (_, index) => new Date(month.getFullYear(), month.getMonth(), index - offset + 1));
  }, [month]);
  const weekdays = useMemo(() => Array.from({ length: 7 }, (_, index) => new Date(2024, 0, 1 + index).toLocaleDateString(locale, { weekday: 'narrow' })), [locale]);

  const pick = (day: Date) => {
    tapFeedback();
    onChange(new Date(day.getFullYear(), day.getMonth(), day.getDate(), value.getHours(), value.getMinutes()));
    setOpen(false);
  };
  const shift = (delta: number) => setMonth((current) => new Date(current.getFullYear(), current.getMonth() + delta, 1));
  const canGoBack = first === null || month > first;
  const canGoForward = new Date(month.getFullYear(), month.getMonth() + 1, 1) <= limit;

  return (
    <View>
      <FieldRow
        label={label}
        icon="calendar-outline"
        open={open}
        value={value.toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short', year: value.getFullYear() === today.getFullYear() ? undefined : 'numeric' })}
        onToggle={() => { setMonth(new Date(value.getFullYear(), value.getMonth(), 1)); setOpen((current) => !current); }}
      />
      {open ? (
        <View style={[styles.panel, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          <View style={styles.monthHeader}>
            <IconButton icon="chevron-back" label={t('log.previousMonth')} tone="plain" size={40} disabled={!canGoBack} onPress={() => shift(-1)} />
            <Text style={styles.monthTitle}>{month.toLocaleDateString(locale, { month: 'long', year: 'numeric' })}</Text>
            <IconButton icon="chevron-forward" label={t('log.nextMonth')} tone="plain" size={40} disabled={!canGoForward} onPress={() => shift(1)} />
          </View>
          <View style={styles.grid}>
            {weekdays.map((weekday, index) => <Text key={index} style={[styles.weekday, { color: palette.textMuted }]}>{weekday}</Text>)}
            {days.map((day) => {
              const inMonth = day.getMonth() === month.getMonth();
              const selected = sameDay(day, value);
              const disabled = day > limit || (first !== null && day < first);
              return (
                <Pressable
                  key={day.getTime()}
                  accessibilityRole="button"
                  accessibilityLabel={day.toLocaleDateString(locale, { dateStyle: 'full' })}
                  accessibilityState={{ selected, disabled }}
                  disabled={disabled}
                  onPress={() => pick(day)}
                  style={pressable([styles.cell, selected && { backgroundColor: palette.accent }, !selected && sameDay(day, today) && { borderWidth: 1, borderColor: palette.accentStrong }])}
                >
                  <Text style={[styles.cellText, { color: selected ? palette.accentText : palette.text, opacity: disabled ? 0.3 : inMonth ? 1 : 0.4 }]}>{day.getDate()}</Text>
                </Pressable>
              );
            })}
          </View>
          {limit >= dayStart(today) ? (
            <View style={styles.shortcuts}>
              <Chip label={t('picker.today')} selected={sameDay(value, today)} onPress={() => pick(today)} />
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** Time picker: tap the hour, then the minute, from two grids instead of stepping through them. */
export function TimeField({ label, hour, minute, locale, minuteStep = 5, defaultOpen = false, onChange }: {
  label: string;
  hour: number;
  minute: number;
  locale: string;
  minuteStep?: number;
  defaultOpen?: boolean;
  onChange: (hour: number, minute: number) => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { palette } = useTheme();
  const { t } = useTranslation();
  const [open, setOpen] = useState(defaultOpen);
  const minutes = Array.from({ length: Math.ceil(60 / minuteStep) }, (_, index) => index * minuteStep);
  const text = new Date(2000, 0, 1, hour, minute).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const two = (value: number) => String(value).padStart(2, '0');

  return (
    <View>
      <FieldRow label={label} icon="time-outline" open={open} value={text} onToggle={() => setOpen((current) => !current)} />
      {open ? (
        <View style={[styles.panel, styles.wheels, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          <Wheel label={t('picker.hour')} items={Array.from({ length: 24 }, (_, value) => ({ value, label: two(value) }))} value={hour} onChange={(next) => onChange(next, minute)} />
          <Text style={[styles.colon, { color: palette.textMuted }]}>:</Text>
          <Wheel label={t('picker.minute')} items={minutes.map((value) => ({ value, label: two(value) }))} value={minute} onChange={(next) => onChange(hour, next)} />
        </View>
      ) : null}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  // The value wraps under the label when both do not fit on one line (long Italian labels, large text).
  row: { minHeight: 48, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  rowLabel: { flexGrow: 1, flexShrink: 1, flexBasis: 160, fontFamily: fonts.medium, fontSize: 15 },
  rowValue: { flexDirection: 'row', alignItems: 'center', flexShrink: 0, gap: 8, paddingHorizontal: 12, paddingVertical: 8, minHeight: 48, borderRadius: radii.control },
  rowValueText: { fontFamily: fonts.semibold, fontSize: 16, fontVariant: ['tabular-nums'] },
  panel: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.control, padding: 12, gap: 8, marginBottom: 6 },
  monthHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  monthTitle: { fontFamily: fonts.display, fontSize: 20, textTransform: 'capitalize' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  weekday: { width: `${100 / 7}%`, textAlign: 'center', fontFamily: fonts.medium, fontSize: 12, paddingBottom: 4 },
  cell: { width: `${100 / 7}%`, aspectRatio: 1, maxHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill },
  cellText: { fontFamily: fonts.semibold, fontSize: 15, fontVariant: ['tabular-nums'] },
  shortcuts: { flexDirection: 'row', gap: 8 },
  wheels: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4 },
  presets: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingBottom: 8 },
  // Quick values in an even grid, four to a row, instead of a ragged line.
  // Each preset is as wide as its label ("Spenta", "30 s") and the row wraps; never squeezed below its text.
  presetCell: { flexGrow: 1 },
  // Five presets: three and two, so the last one is not a full-width bar.
  presetCellThird: { flexBasis: '30%' },
  presetCellLarge: { flexBasis: '40%' },
  colon: { fontFamily: fonts.display, fontSize: 26 },
  durationInputs: { flexDirection: 'row', gap: 12 },
  durationInput: { flex: 1 },
  durationHeroCard: {
    borderWidth: 1,
    borderRadius: radii.control,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    gap: spacing.sm,
  },
  durationAdjust: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  durationValue: { fontFamily: fonts.display, fontSize: 46, lineHeight: 52, minWidth: 130, textAlign: 'center', fontVariant: ['tabular-nums'] },
  durationHint: { fontFamily: fonts.medium, fontSize: 12, textAlign: 'center' },
  deltaRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.sm, width: '100%' },
  deltaBtn: {
    minWidth: 56,
    minHeight: 48,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.control,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexGrow: 1,
    flexBasis: 64,
  },
  deltaText: { fontFamily: fonts.mono, fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  wheelsCard: {
    borderWidth: 1,
    borderRadius: radii.control,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
  },
  durationField: { gap: spacing.sm },
  inlinePresets: { paddingBottom: 0 },
  compactDurationWrapper: { flex: 1, minWidth: 64, alignItems: 'center', justifyContent: 'center' },
  compactDuration: { minWidth: 64, minHeight: 48, paddingHorizontal: 8, paddingVertical: 8, borderRadius: radii.control, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  compactDurationFlat: { borderWidth: 0, backgroundColor: 'transparent', paddingHorizontal: 4, paddingVertical: 0, minWidth: 64, width: '100%' },
  compactDurationText: { fontFamily: fonts.display, fontSize: 24, lineHeight: 30, fontVariant: ['tabular-nums'], textAlign: 'center' },
});

/**
 * Edit an exact duration in minutes and seconds. The draft is applied only on Save;
 * opening or cancelling never writes a value. Existing row presets remain one-tap shortcuts.
 */
export function DurationField({ label, value, min = 0, max = 600, step = 5, quickDeltas, presets, format, compact = false, flat = false, disabled = false, onChange }: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  quickDeltas?: readonly number[];
  presets?: number[];
  format: (seconds: number) => string;
  compact?: boolean;
  /** Compact value without its tile, for a value that sits in a row of plain values. */
  flat?: boolean;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { palette, largeText } = useTheme();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [draft, setDraftState] = useState(0);
  // Imported or measured durations above a configured limit can still be retained and edited.
  const upperBound = Math.max(max, Math.round(value));
  const clamp = (next: number) => Math.min(upperBound, Math.max(min, Math.round(next)));
  const setDraft = (next: number) => setDraftState(clamp(next));
  const updateDraft = (updater: (current: number) => number) => setDraftState((current) => clamp(updater(current)));
  const deltas = quickDeltas ?? (step >= 15 ? [-30, -15, 15, 30] : [-15, -5, 5, 15]);
  // Minutes follow the range, but a hold of an hour or more never needs a longer drum than the value itself.
  const minuteItems = useMemo(() => {
    const top = Math.min(Math.floor(upperBound / 60), Math.max(30, Math.floor(value / 60)));
    return Array.from({ length: top + 1 }, (_, minute) => ({ value: minute, label: String(minute) }));
  }, [upperBound, value]);
  const secondItems = useMemo(() => Array.from({ length: 60 }, (_, second) => ({ value: second, label: String(second).padStart(2, '0') })), []);
  const show = () => {
    // Seed the exact current value, including seconds that are not multiples of the quick step.
    setDraftState(clamp(Math.max(0, Math.round(value))));
    setOpen(true);
  };
  const choose = (preset: number) => { tapFeedback(); onChange(clamp(preset)); setOpen(false); };
  return (
    <View style={compact ? styles.compactDurationWrapper : styles.durationField}>
      {compact ? <Pressable
        accessibilityRole="button" accessibilityLabel={`${label}: ${format(value)}`}
        accessibilityHint={t('durationPicker.hint')} accessibilityState={{ expanded: open, disabled }} disabled={disabled}
        onPress={() => { tapFeedback(); show(); }}
        style={({ pressed }) => [styles.compactDuration, flat ? styles.compactDurationFlat : { backgroundColor: palette.surfaceMuted, borderColor: open ? palette.accentStrong : palette.border }, { opacity: disabled ? 0.45 : pressed ? 0.75 : 1 }]}
      >
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.compactDurationText, { color: palette.text }]}>{format(value)}</Text>
      </Pressable> : <FieldRow label={label} icon="timer-outline" open={open} disabled={disabled} value={format(value)} onToggle={show} />}
      {!compact && !disabled && presets && presets.length > 0 ? (
        <View style={[styles.presets, styles.inlinePresets]}>
          {presets.map((preset) => <View key={preset} style={[styles.presetCell, presets.length === 5 && styles.presetCellThird, largeText && styles.presetCellLarge]}><Chip label={format(preset)} selected={value === preset} onPress={() => onChange(Math.min(upperBound, Math.max(min, preset)))} /></View>)}
        </View>
      ) : null}
      {open ? <Sheet visible onClose={() => setOpen(false)} title={label}>
        <View style={[styles.durationHeroCard, { backgroundColor: palette.surfaceMuted, borderColor: palette.border }]}>
          <View style={styles.durationAdjust}>
            <IconButton icon="remove" label={t('durationPicker.decrease')} disabled={draft <= min} onPress={() => { tapFeedback(); setDraft(draft - step); }} />
            {/* Tap the time to type it: seconds ("75") or minutes and seconds ("1:15"). */}
            <NumberEdit value={draft} display={formatClock(draft)} label={`${label} · ${t('durationPicker.typeHint')}`} clock onCommit={setDraft} style={[styles.durationValue, { color: palette.text }]} />
            <IconButton icon="add" label={t('durationPicker.increase')} disabled={draft >= upperBound} onPress={() => { tapFeedback(); setDraft(draft + step); }} />
          </View>
          <Text style={[styles.durationHint, { color: palette.textMuted }]}>{t('durationPicker.typeHint')}</Text>
          <View style={styles.deltaRow}>
            {deltas.map((delta) => {
              const target = clamp(draft + delta);
              const atLimit = target === draft;
              const sign = delta > 0 ? `+${delta}s` : `−${Math.abs(delta)}s`;
              return (
                <Pressable
                  key={delta}
                  accessibilityRole="button"
                  accessibilityLabel={sign}
                  disabled={atLimit}
                  onPress={() => { tapFeedback(); setDraft(target); }}
                  style={({ pressed }) => [
                    styles.deltaBtn,
                    {
                      backgroundColor: palette.surface,
                      borderColor: delta > 0 ? palette.accent : palette.border,
                      opacity: atLimit ? 0.35 : pressed ? 0.72 : 1,
                    },
                  ]}
                >
                  <Text style={[styles.deltaText, { color: delta > 0 ? palette.accentStrong : palette.text }]}>{sign}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        {presets?.length ? <View style={styles.presets}>{presets.filter((preset) => preset >= min && preset <= upperBound).map((preset) => <View key={preset} style={[styles.presetCell, largeText && styles.presetCellLarge]}><Chip label={format(preset)} selected={draft === preset} onPress={() => choose(preset)} /></View>)}</View> : null}
        <View style={[styles.wheels, styles.wheelsCard, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          <Wheel label={t('picker.minutes')} items={minuteItems} value={Math.floor(draft / 60)} width={96} onChange={(minute) => updateDraft((current) => minute * 60 + (current % 60))} />
          <Text style={[styles.colon, { color: palette.textMuted }]}>:</Text>
          <Wheel label={t('picker.seconds')} items={secondItems} value={draft % 60} width={96} onChange={(second) => updateDraft((current) => Math.floor(current / 60) * 60 + second)} />
        </View>
        <ActionButton label={t('common.save')} disabled={disabled} onPress={() => { onChange(draft); setOpen(false); }} />
        <ActionButton label={t('common.cancel')} variant="ghost" onPress={() => setOpen(false)} />
      </Sheet> : null}
    </View>
  );
}

/** Shared hold editor for targets and measured sets; precision is one second, with fast deltas and quick presets. */
export function HoldDurationField({ min = 0, max = Number.MAX_SAFE_INTEGER, ...props }: {
  label: string;
  value: number;
  onChange: (seconds: number) => void;
  compact?: boolean;
  flat?: boolean;
  disabled?: boolean;
  min?: number;
  max?: number;
}) {
  return <DurationField {...props} min={min} max={max} step={5} quickDeltas={[-10, -1, 1, 10]} presets={[10, 15, 20, 30, 45, 60, 90, 120]} format={formatClock} />;
}
