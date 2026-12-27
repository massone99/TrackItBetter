import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { TextInput } from '../../shared/components/AppTextInput';
import { ALL_EXERCISES_KEY, exerciseGoalMeasure, targetMax, type DailyGoal, type DailyGoalMeasure, type DailyGoalScope, type GoalPeriod } from '../../domain/dailyGoals';
import { goalToChange, relinkTagRows, TAG_ROWS, tagRowsFor, tagRowsToChange, type GoalChange, type GoalDraft, type TagRow, type TagRowKey, type TagRows } from '../../domain/tagGoals';
import { useGoalT } from './period';
import { ActionButton, Body, Chip, Label, SegmentedControl, Sheet, Stepper, SwitchRow } from '../../shared/components/ui';
import { useTheme } from '../../shared/theme/ThemeProvider';
import { useScaledStyles } from '../../shared/theme/useScaledStyles';
import { formatRpe } from '../../domain/rpe';
import { readHardRpe } from '../../shared/settings/preferences';
import { dateKey } from '../../shared/utils/date';
import { MAX_FONT_SCALE } from '../../shared/theme/scale';
import { EXERCISE_CATEGORIES } from '../exercises/categories';
import { ExercisePicker } from '../exercises/ExercisePicker';
import { movementTagLabel } from '../exercises/ClassificationChoices';
import { MOVEMENT_GROUPS, MOVEMENT_TAG_SECTIONS } from '../exercises/movementCatalog';
import { goalAmount, goalAmountUnit, goalKeyLabel } from './labels';
import { GOAL_STEPS } from './DailyGoalViews';
import { radii } from '../../shared/theme/tokens';

export type { GoalDraft } from '../../domain/tagGoals';

const DEFAULTS: Record<GoalPeriod, Record<DailyGoalMeasure, number>> = { day: { minutes: 60, reps: 30, hardSets: 5 }, week: { minutes: 1800, reps: 150, hardSets: 20 } };
const PRESETS: Record<GoalPeriod, Record<DailyGoalMeasure, number[]>> = {
  day: { minutes: [30, 60, 120, 300], reps: [10, 20, 30, 50], hardSets: [3, 5, 10, 15] },
  week: { minutes: [600, 1800, 3600, 7200], reps: [50, 100, 200, 300], hardSets: [10, 20, 40, 60] },
};
const STEPS: Record<DailyGoalMeasure, number> = GOAL_STEPS;
const TAG_RESULTS = 12;
const SCOPES: readonly DailyGoalScope[] = ['category', 'group', 'tag', 'exercise', 'all'];
const MEASURES: readonly DailyGoalMeasure[] = ['minutes', 'reps', 'hardSets'];

/** Daily goals: the same every day, or for today only. */
type Repeat = 'every' | 'today';
const goalsRepeating = (goals: readonly DailyGoal[], repeat: Repeat) => goals.filter((goal) => (goal.onDate === undefined) === (repeat === 'every'));

/**
 * Adds or edits goals: what they count (category, movement group, tag, one exercise or all of them), in minutes,
 * reps (an exercise: whichever it is measured in) or hard sets (all exercises: only those), and the total. A movement tag carries up to three goals at once (total, active, passive mobility), each with
 * its own measure and target. A daily goal counts every day or only today (`Repeat`). The sheet is keyed by the goal it edits, so it starts from that goal each time.
 */
export function DailyGoalSheet({ period = 'day', visible, initial, goals = [], onSave, onRemove, onClose }: {
  period?: GoalPeriod;
  visible: boolean;
  initial: GoalDraft | null;
  /** Every goal of the period (a snapshot's `goals`): a tag's sheet starts from the ones that already count that tag. */
  goals?: readonly DailyGoal[];
  onSave: (change: GoalChange) => void;
  onRemove?: () => void;
  onClose: () => void;
}) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const tg = useGoalT(period);
  const { palette } = useTheme();
  const [scope, setScope] = useState<DailyGoalScope>(initial?.scope ?? 'tag');
  const [key, setKey] = useState<string | null>(initial?.key ?? null);
  const [measure, setMeasure] = useState<DailyGoalMeasure>(initial?.measure ?? 'minutes');
  const [target, setTarget] = useState(initial?.target ?? DEFAULTS[period].minutes);
  const [rows, setRows] = useState<TagRows>(() => tagRowsFor(goalsRepeating(goals, initial?.onDate ? 'today' : 'every'), initial?.scope === 'tag' ? initial.key : '', DEFAULTS[period]));
  const [repeat, setRepeat] = useState<Repeat>(initial?.onDate ? 'today' : 'every');
  // The tag the sheet opened on: choosing another one moves its goals there.
  const [from] = useState(initial?.scope === 'tag' ? initial.key : undefined);
  const [query, setQuery] = useState('');
  const [section, setSection] = useState<string | null>(null);
  // Exercise goals: the chosen exercise's name (a goal being edited carries it) and the picker.
  const [exerciseName, setExerciseName] = useState<string | null>(initial?.scope === 'exercise' ? initial.label ?? null : null);
  // What the chosen exercise is measured in, next to hard sets; null when it can count only those (distance).
  const [ownMeasure, setOwnMeasure] = useState<DailyGoalMeasure | null>(initial?.scope !== 'exercise' ? null : initial.measure === 'hardSets' ? initial.exerciseMeasure ?? null : initial.measure);
  const [picking, setPicking] = useState(false);
  const [hardRpe] = useState(readHardRpe);
  const hardSetsHint = t('dailyGoals.hardSetsHint', { rpe: formatRpe(hardRpe) });

  const changeMeasure = (next: DailyGoalMeasure) => { setMeasure(next); setTarget(DEFAULTS[period][next]); };
  const changeScope = (next: DailyGoalScope) => {
    if (next === scope) return;
    setScope(next);
    setKey(next === 'all' ? ALL_EXERCISES_KEY : null);
    setQuery('');
    setExerciseName(null);
    setOwnMeasure(null);
    if (next === 'all' && measure !== 'hardSets') changeMeasure('hardSets');
    else if (scope === 'all') changeMeasure('minutes');
  };
  const pickTag = (tag: string) => {
    setKey(tag);
    const today = goalsRepeating(goals, 'today');
    const every = tagRowsFor(goalsRepeating(goals, 'every'), tag, DEFAULTS[period]);
    // For today only, a tag starts from today's own goals, else from what its every-day goals ask for.
    setRows(repeat === 'every' ? every
      : today.some((goal) => goal.scope === 'tag' && goal.key === tag) ? tagRowsFor(today, tag, DEFAULTS[period]) : relinkTagRows(every, today, tag, DEFAULTS[period]));
  };
  const changeRepeat = (next: Repeat) => {
    if (next === repeat) return;
    setRepeat(next);
    if (scope === 'tag' && key !== null) setRows((current) => relinkTagRows(current, goalsRepeating(goals, next), key, DEFAULTS[period]));
  };
  const setRow = (name: TagRowKey, next: Partial<TagRow>) => setRows((current) => ({ ...current, [name]: { ...current[name], ...next } }));
  const rowsOn = TAG_ROWS.filter((name) => rows[name].on).length;

  const needle = query.trim().toLocaleLowerCase();
  const allTags = MOVEMENT_TAG_SECTIONS.flatMap((item) => item.tags);
  const matches = needle ? allTags.filter((tag) => movementTagLabel(tag, t).toLocaleLowerCase().includes(needle)).slice(0, TAG_RESULTS) : [];
  const openId = section ?? MOVEMENT_TAG_SECTIONS.find((item) => key !== null && (item.tags as readonly string[]).includes(key))?.id ?? MOVEMENT_TAG_SECTIONS[0].id;
  const open = MOVEMENT_TAG_SECTIONS.find((item) => item.id === openId) ?? MOVEMENT_TAG_SECTIONS[0];

  return (
    <Sheet visible={visible} onClose={onClose} title={t(initial?.id ? 'dailyGoals.editTitle' : 'dailyGoals.newTitle')}>
      <View style={styles.field}>
        <Label>{t('dailyGoals.countBy')}</Label>
        <View style={styles.chips}>
          {SCOPES.map((id) => <Chip key={id} label={t(`dailyGoals.scopeShort.${id}`)} selected={scope === id} onPress={() => changeScope(id)} />)}
        </View>
      </View>
      {scope === 'all' ? <Body>{hardSetsHint}</Body> : <View style={styles.field}>
        <Label>{t(`dailyGoals.scope.${scope}`)}</Label>
        {scope === 'category' ? (
          <View style={styles.chips}>
            {EXERCISE_CATEGORIES.map((id) => <Chip key={id} label={t(`library.category.${id}`)} selected={key === id} onPress={() => setKey(id)} />)}
          </View>
        ) : scope === 'group' ? (
          <View style={styles.chips}>
            {MOVEMENT_GROUPS.map(({ id }) => <Chip key={id} label={t(`movement.groups.${id}`)} selected={key === id} onPress={() => setKey(id)} />)}
          </View>
        ) : scope === 'exercise' ? (
          <>
            {key ? <View style={styles.chips}><Chip label={goalKeyLabel({ scope, key, label: exerciseName ?? undefined }, t)} selected icon="checkmark" /></View> : null}
            <ActionButton icon="search" secondary label={t(key ? 'dailyGoals.changeExercise' : 'dailyGoals.pickExercise')} onPress={() => setPicking(true)} />
            {key === null ? <Body>{t('dailyGoals.exerciseHint')}</Body> : null}
          </>
        ) : (
          <>
            {key ? <View style={styles.chips}><Chip label={movementTagLabel(key, t)} selected icon="checkmark" /></View> : null}
            <TextInput maxFontSizeMultiplier={MAX_FONT_SCALE}
              accessibilityLabel={t('movement.searchTags')}
              value={query}
              onChangeText={setQuery}
              placeholder={t('movement.searchTags')}
              placeholderTextColor={palette.textMuted}
              style={[styles.search, { backgroundColor: palette.surfaceMuted, borderColor: palette.border, color: palette.text }]}
            />
            {needle ? (
              <View style={styles.chips}>
                {matches.map((tag) => <Chip key={tag} label={movementTagLabel(tag, t)} selected={key === tag} onPress={() => pickTag(tag)} />)}
              </View>
            ) : (
              <>
                <View style={styles.chips}>
                  {MOVEMENT_TAG_SECTIONS.map((item) => <Chip key={item.id} label={t(`movement.sections.${item.id}`)} selected={item.id === open.id} onPress={() => setSection(item.id)} />)}
                </View>
                <View style={[styles.tags, { borderColor: palette.border, backgroundColor: palette.surfaceMuted }]}>
                  {open.tags.map((tag) => <Chip key={tag} label={movementTagLabel(tag, t)} selected={key === tag} onPress={() => pickTag(tag)} />)}
                </View>
              </>
            )}
          </>
        )}
      </View>}
      {scope === 'tag' ? (
        <View style={styles.field}>
          <Label>{t('dailyGoals.tagRowsTitle')}</Label>
          <Body>{t('dailyGoals.tagRowsHint')}</Body>
          {TAG_ROWS.map((name) => (
            <TagRowCard key={name} name={name} row={rows[name]} period={period} hardSetsHint={hardSetsHint} onChange={(next) => setRow(name, next)} />
          ))}
        </View>
      ) : (
        <>
          {scope === 'all' || (scope === 'exercise' && key === null) ? null : (
            <View style={styles.field}>
              <Label>{t('dailyGoals.measureTitle')}</Label>
              {scope === 'exercise' && ownMeasure === null ? null : (
                <SegmentedControl
                  value={measure}
                  options={(scope === 'exercise' ? MEASURES.filter((id) => id === ownMeasure || id === 'hardSets') : MEASURES).map((id) => ({ value: id, label: t(`dailyGoals.measure.${id}`) }))}
                  onChange={(next) => { if (next !== measure) changeMeasure(next); }}
                />
              )}
              <Body>{measure === 'hardSets' ? hardSetsHint
                : t(scope === 'exercise' ? (measure === 'minutes' ? 'dailyGoals.exerciseHintTime' : 'dailyGoals.exerciseHintReps') : measure === 'minutes' ? 'dailyGoals.minutesHint' : 'dailyGoals.repsHint')}</Body>
            </View>
          )}
          {scope === 'exercise' && key === null ? null : (
            <Stepper
              label={tg('totalTitle')}
              layout="row"
              value={target}
              display={goalAmount(measure, target)}
              step={STEPS[measure]}
              min={STEPS[measure]}
              max={targetMax(period, measure)}
              editable
              clock={measure === 'minutes'}
              presets={PRESETS[period][measure]}
              presetLabel={(value) => goalAmount(measure, value)}
              onChange={(value) => setTarget(Math.max(1, Math.round(value)))}
            />
          )}
        </>
      )}
      {period === 'day' ? (
        <View style={styles.field}>
          <Label>{t('dailyGoals.repeatTitle')}</Label>
          <SegmentedControl
            value={repeat}
            options={[{ value: 'every', label: t('dailyGoals.repeatEvery') }, { value: 'today', label: t('dailyGoals.onlyToday') }]}
            onChange={changeRepeat}
          />
          {repeat === 'today' ? <Body>{t('dailyGoals.onlyTodayHint')}</Body> : null}
        </View>
      ) : null}
      <ActionButton
        icon="checkmark"
        label={key === null ? t('dailyGoals.pickFirst')
          : scope === 'tag' ? (rowsOn === 0 ? t('dailyGoals.pickRows') : t('dailyGoals.saveTag', { name: goalKeyLabel({ scope, key }, t), count: rowsOn }))
            : t(initial?.id ? 'dailyGoals.saveSummary' : 'dailyGoals.addSummary', { name: goalKeyLabel({ scope, key, label: exerciseName ?? undefined }, t), amount: goalAmountUnit(measure, target, t) })}
        disabled={key === null || (scope === 'tag' && rowsOn === 0)}
        onPress={() => {
          if (key === null) return;
          const onDate = repeat === 'today' ? dateKey(new Date()) : undefined;
          onSave(scope === 'tag'
            ? tagRowsToChange(key, rows, goals, from, { onDate, fromDate: initial?.onDate })
            : goalToChange({ scope, key, measure, target }, onDate, goals, initial));
        }}
      />
      <ExercisePicker
        visible={picking}
        title={t('dailyGoals.exercisePickerTitle')}
        subtitle={t('dailyGoals.exercisePickerBody')}
        onChoose={(choice) => {
          setKey(choice.id);
          setExerciseName(choice.name);
          // The exercise says what is counted, unless hard sets are; the total typed so far stays when that does not change.
          const own = exerciseGoalMeasure(choice.metric);
          setOwnMeasure(own);
          const next = measure === 'hardSets' ? measure : own ?? 'hardSets';
          if (next !== measure) changeMeasure(next);
          setPicking(false);
        }}
        onClose={() => setPicking(false)}
      />
      {onRemove ? <ActionButton icon="trash-outline" variant="danger" label={t('dailyGoals.remove')} onPress={onRemove} /> : null}
    </Sheet>
  );
}

/** One of the goals of a tag: an on/off switch, and when on its measure and target. */
function TagRowCard({ name, row, period, hardSetsHint, onChange }: { name: TagRowKey; row: TagRow; period: GoalPeriod; hardSetsHint: string; onChange: (next: Partial<TagRow>) => void }) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const tg = useGoalT(period);
  const title = name === 'all' ? t('dailyGoals.rowAll') : t(`customExercise.mobilityMode.${name}`);
  const subtitle = row.on ? goalAmountUnit(row.measure, row.target, t) : t(name === 'all' ? 'dailyGoals.rowAllHint' : 'dailyGoals.rowModeHint');
  const changeMeasure = (next: DailyGoalMeasure) => onChange({ measure: next, target: DEFAULTS[period][next] });
  return (
    <View style={[styles.rowCard, { borderColor: row.on ? palette.accentStrong : palette.border, backgroundColor: palette.surface }]}>
      <SwitchRow title={title} subtitle={subtitle} value={row.on} onChange={(on) => onChange({ on })} />
      {row.on ? (
        <View style={styles.rowBody}>
          <SegmentedControl
            value={row.measure}
            options={MEASURES.map((id) => ({ value: id, label: t(`dailyGoals.measure.${id}`) }))}
            onChange={(next) => { if (next !== row.measure) changeMeasure(next); }}
          />
          {row.measure === 'hardSets' ? <Body>{hardSetsHint}</Body> : null}
          <Stepper
            label={tg('totalTitle')}
            layout="row"
            value={row.target}
            display={goalAmount(row.measure, row.target)}
            step={STEPS[row.measure]}
            min={STEPS[row.measure]}
            max={targetMax(period, row.measure)}
            editable
            clock={row.measure === 'minutes'}
            presets={PRESETS[period][row.measure]}
            presetLabel={(value) => goalAmount(row.measure, value)}
            onChange={(value) => onChange({ target: Math.max(1, Math.round(value)) })}
          />
        </View>
      ) : null}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  rowCard: { borderWidth: 1, borderRadius: radii.control, padding: 12, gap: 12 },
  rowBody: { gap: 12 },
  field: { gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, borderWidth: 1, borderRadius: radii.control, padding: 10 },
  search: { minHeight: 48, borderWidth: 1, borderRadius: radii.control, paddingHorizontal: 12, fontSize: 15 },
});
