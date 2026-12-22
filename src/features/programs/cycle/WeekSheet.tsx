import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { DEFAULT_SHORT, WEEK_KINDS, WEEKLY_SETS_RANGE, type CycleWeek, type ProgramCycle, type WeekKind } from '../../../domain/programCycle';
import { MAX_SHORT } from '../../../domain/maxSizing';
import { ActionButton, ActionCell, ActionRow, Label, MenuGroup, SegmentedControl, Sheet, Stepper, SwitchRow, Text } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { spacing } from '../../../shared/theme/tokens';
import { fonts } from '../../../shared/theme/typography';
import { weekText } from './weekText';

export interface PreviewLine { key: string; name: string; line: string }

/** One week of the progression: what kind it is, how close to the max, and what only this week changes. */
export function WeekSheet({ cycle, index, isCurrent, usesMax, preview, onChange, onGoTo, onDuplicate, onRemove, onClose }: {
  cycle: ProgramCycle;
  /** Null keeps the sheet closed. */
  index: number | null;
  isCurrent: boolean;
  /** Some exercise takes its reps from the max, so distances from it mean something. */
  usesMax: boolean;
  preview: { title: string; lines: PreviewLine[] } | null;
  onChange: (patch: Partial<CycleWeek>) => void;
  onGoTo: () => void;
  onDuplicate: (() => void) | null;
  onRemove: (() => void) | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { palette } = useTheme();
  const week = index === null ? null : cycle.weeks[index];
  const turns = week?.short?.length ? week.short : [];
  // Zero stands for "as the workouts say".
  const exact = (label: string, value: number | null | undefined, max: number, step: number, set: (value: number | null) => void) => (
    <Stepper layout="row" label={label} value={value ?? 0} display={value == null ? t('cycle.weeklySetsOff') : String(value)} step={step} min={0} max={max} editable onChange={(next) => set(next > 0 ? Math.round(next) : null)} />
  );
  return (
    <Sheet visible={week !== null} onClose={onClose} title={index === null ? '' : t('cycle.weekNumber', { week: index + 1 })} subtitle={index === null ? undefined : weekText(cycle, index, t)}>
      {week && index !== null ? (
        <>
          <MenuGroup title={t('cycle.weekKind')}>
            <SegmentedControl<WeekKind> value={week.kind} onChange={(kind) => onChange({ kind })} options={WEEK_KINDS.map((kind) => ({ value: kind, label: t(`cycle.kind.${kind}`) }))} />
            <Label>{t(`cycle.kindBody.${week.kind}`)}</Label>
          </MenuGroup>
          {week.kind === 'train' && usesMax ? (
            <MenuGroup title={t('cycle.turns')}>
              {(turns.length > 0 ? turns : [DEFAULT_SHORT]).map((value, turn) => (
                <Stepper
                  key={turn}
                  layout="row"
                  label={turns.length > 1 ? t('cycle.turn', { number: turn + 1 }) : t('cycle.shortBy')}
                  value={value}
                  min={0}
                  max={MAX_SHORT}
                  onChange={(next) => onChange({ short: turns.length > 0 ? turns.map((item, position) => (position === turn ? next : item)) : [next] })}
                />
              ))}
              <Label>{t('cycle.turnsBody')}</Label>
              <ActionRow>
                {turns.length < 7 ? <ActionCell icon="add" secondary label={t('cycle.addTurn')} onPress={() => onChange({ short: [...(turns.length > 0 ? turns : [DEFAULT_SHORT]), turns[turns.length - 1] ?? DEFAULT_SHORT] })} /> : null}
                {turns.length > 1 ? <ActionCell icon="remove" secondary label={t('cycle.removeTurn')} onPress={() => onChange({ short: turns.slice(0, -1) })} /> : null}
              </ActionRow>
              <SwitchRow title={t('cycle.retest')} subtitle={t('cycle.retestBody')} value={week.retest === true} onChange={(retest) => onChange({ retest })} />
            </MenuGroup>
          ) : null}
          {week.kind !== 'test' ? (
            <MenuGroup title={t('cycle.onlyThisWeek')}>
              {exact(t('cycle.weeklySets'), week.weeklySets, 60, 1, (weeklySets) => onChange({ weeklySets }))}
              <Label>{t('cycle.weeklySetsHint', WEEKLY_SETS_RANGE)}</Label>
              {week.weeklySets ? null : exact(t('cycle.setsExact'), week.sets, 20, 1, (sets) => onChange({ sets }))}
              {exact(t('cycle.repsExact'), week.target, 600, 1, (target) => onChange({ target }))}
              {exact(t('cycle.totalExact'), week.total, 2000, 5, (total) => onChange({ total }))}
              {exact(t('cycle.restExact'), week.restSec, 600, 5, (restSec) => onChange({ restSec }))}
            </MenuGroup>
          ) : null}
          {preview && preview.lines.length > 0 ? (
            <MenuGroup title={`${t('cycle.preview')} · ${preview.title}`}>
              {preview.lines.map((line) => (
                <View key={line.key} style={styles.line}>
                  <Text style={[styles.name, { color: palette.text }]}>{line.name}</Text>
                  <Text style={[styles.value, { color: palette.textMuted }]}>{line.line}</Text>
                </View>
              ))}
            </MenuGroup>
          ) : null}
          <ActionButton icon={isCurrent ? 'refresh' : 'arrow-forward'} secondary label={t(isCurrent ? 'cycle.repeatWeek' : 'cycle.goToWeek')} onPress={onGoTo} />
          {onDuplicate ? <ActionButton icon="copy-outline" variant="ghost" label={t('cycle.duplicateWeek')} onPress={onDuplicate} /> : null}
          {onRemove ? <ActionButton icon="trash-outline" variant="ghost" label={t('cycle.removeWeek')} onPress={onRemove} /> : null}
          <ActionButton label={t('programBuilder.exerciseDone')} onPress={onClose} />
        </>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  line: { gap: 2, paddingVertical: spacing.xs },
  name: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 20 },
  value: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 18 },
});
