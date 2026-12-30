import { useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { sizeFromMax } from '../../../domain/maxSizing';
import { RETEST_WEEKS } from '../../../domain/retest';
import { isTimedMetric } from '../../../domain/userProgram';
import { ActionButton, Body, Chip, Label, ListGroup, ListRow, SectionTitle, SegmentedControl, Sheet, Stepper, SwitchRow, Text, TextField } from '../../../shared/components/ui';
import { Unfold } from '../../../shared/components/Unfold';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { spacing } from '../../../shared/theme/tokens';
import { fonts } from '../../../shared/theme/typography';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';
import { formatNumber } from '../../../shared/utils/format';
import { ExercisePicker } from '../../exercises/ExercisePicker';
import type { AfterTest } from './afterTest';
import { AfterTestEditor, AfterTestOutcome, afterText } from './AfterTestEditor';
import {
  afterOfGroup, afterOfSlot, bringsExercise, customFrom, dailyWeeks, effortOfGroup, effortOfSlot, firstTrainingWeek, FIRST_SETS, gripUntouched, groupOfPlace, GROUPS, LETTERS, LEVEL_WEEKS, levelOf, LEVELS, LIMITS, maxAdvice, maxWeeklySets, ownAfterCount, PLACES, planWeeks, reserveWeeks, restOfSlot, setupNote, startingFor, STYLES, testDaysOf, TESTS, testWorkouts,
  VOLUME_GROUPS, volumeAdvice, WEEKLY_RANGE, weekAdvice, weekTotals, writtenNumbers, type Effort, type Group, type KBogesSettings, type Letter, type Reserve, type Slot, type TestTime, type VolumeGroup,
} from './kboges';
import { dailySets, dailySummary, KBogesDailyReps } from './KBogesDailyReps';
import { MaxList, type CalibrateItem } from './MaxList';
import type { PanelProps, SummaryProps } from './panels';
import { WeekValues } from './WeekValues';

type Target = { group: Group; letter: Letter };
/** What the sheet shows. Pages opened from another one go back to it. */
type Page =
  | { page: 'structure' | 'order' | 'testRules' | 'dailyReps' }
  | { page: 'effort'; group: Group; letter?: Letter }
  | { page: 'group'; group: VolumeGroup }
  | { page: 'afterTest'; group?: VolumeGroup; letter?: Letter }
  | ({ page: 'exercise' } & Target);

/** Minutes over which a workout of tests is worth splitting. */
const LONG_WORKOUT = 90;

const signed = (value: number) => (value > 0 ? `+${formatNumber(value)}` : value < 0 ? `−${formatNumber(-value)}` : '0');
const replaced = <T,>(list: readonly T[], index: number, value: T): T[] => list.map((item, position) => (position === index ? value : item));
const RFEM_VALUES = Array.from({ length: LIMITS.custom.max - LIMITS.custom.min + 1 }, (_, index) => LIMITS.custom.min + index);
/** Weeks between tests of the hang when it is switched on. */
const DEFAULT_GRIP_RETEST = 3;
const range = (values: readonly number[]) => { const [low, high] = [Math.min(...values), Math.max(...values)]; return low === high ? String(low) : `${low}–${high}`; };
const differ = (values: readonly unknown[]) => values.some((value) => JSON.stringify(value) !== JSON.stringify(values[0]));
/** "3 3 2 2 1", or "3/4 · 2/4" when a week has more than one value. */
const weeksText = (weeks: readonly number[][]) => weeks.map((turns) => turns.join('/')).join(weeks.some((turns) => turns.length > 1) ? ' · ' : ' ');

/** "3 → 1": where a rotation starts and where it ends. */
const spanText = (weeks: readonly number[][]) => { const [from, to] = [weeks[0].join('/'), weeks[weeks.length - 1].join('/')]; return from === to ? from : `${from} → ${to}`; };

/** What to set, in the order one would decide it: when, what, from which maxes, how hard. */
export const KBOGES_STEPS = ['schedule', 'exercises', 'maxes', 'effort'] as const;

type Library = PanelProps<KBogesSettings>['library'];
const metricFrom = (library: Library, reference: string) => library.get(reference)?.metric ?? bringsExercise(reference)?.metric;

/** The groups that get some sets, and every exercise the block sizes from a max, once. */
function sizedExercises(settings: KBogesSettings): Map<string, { group: VolumeGroup; loadKg: number | null }> {
  const totals = planWeeks(settings).map((week) => weekTotals(week).groups);
  const found = new Map<string, { group: VolumeGroup; loadKg: number | null }>();
  for (const group of VOLUME_GROUPS) {
    if (totals.every((total) => total[group] === 0)) continue;
    for (const item of group === 'grip' ? [{ exercise: settings.grip, loadKg: null }] : settings.exercises[group]) if (!found.has(item.exercise)) found.set(item.exercise, { group, loadKg: item.loadKg });
  }
  return found;
}

/** What was chosen in each step, to check it beside the preview and go back to it. */
export function KBogesSummary({ settings, library, maxes, started, onOpen }: SummaryProps<KBogesSettings>) {
  const { t } = useTranslation();
  const totals = planWeeks(settings).map((week) => weekTotals(week).groups);
  const sized = [...sizedExercises(settings).keys()];
  const missing = sized.filter((reference) => !maxes.has(reference)).length;
  const high = GROUPS.filter((group) => volumeAdvice(settings, group) === 'high');
  const effort = effortSpan(reserveWeeks(settings, settings.weeks), t);
  const tuned = GROUPS.flatMap((group) => settings.exercises[group]).filter((item) => item.sets || item.reserve || item.rest !== null || item.loadKg || item.note !== null || TESTS.some((when) => item.afterTest[when] && (when === 'end' || settings.testWeek))).length;
  const own = GROUPS.filter((group) => settings.groupEffort[group]).length + GROUPS.flatMap((group) => settings.exercises[group]).filter((item) => item.effort).length;
  const daily = dailySummary(settings, library, maxes, t);
  const lines: Record<(typeof KBOGES_STEPS)[number], string> = {
    schedule: t('generator.scheduleSummary', { perWeek: settings.days, weeks: settings.weeks, level: t(`generator.levels.${levelOf(settings.weeks)}.title`) }),
    exercises: [
      t('generator.setsValue', { value: VOLUME_GROUPS.map((group) => t('generator.groupValue', { group: t(`generator.groups.${group}`), value: range(totals.map((total) => total[group])) })).join(' · ') }),
      high.length > 0 ? t('generator.highWarning', { groups: high.map((group) => t(`generator.groups.${group}`)).join(', '), max: WEEKLY_RANGE.max }) : null,
      tuned > 0 ? t('generator.tuned', { count: tuned }) : null,
      daily ? t('dailyReps.summary', { value: daily }) : null,
    ].filter(Boolean).join('\n'),
    maxes: [
      settings.testWeek && !started ? t('generator.maxesTestBody') : missing > 0 ? t('generator.maxesMissing', { done: sized.length - missing, total: sized.length }) : t('generator.maxesDone'),
      ...TESTS.filter((when) => when === 'end' || settings.testWeek).map((when) => t('generator.groupValue', { group: `${t(`generator.testTimes.${when}`)}:`, value: [afterText(settings.afterTest[when], 'reps', t), ownAfterCount(settings, when) > 0 ? t('generator.ownAfterCount', { count: ownAfterCount(settings, when) }) : null].filter(Boolean).join(' · ') })),
    ].join('\n'),
    effort: [`${t(`generator.styles.${settings.style}.title`)} · RFEM ${effort}`, own > 0 ? t('generator.ownRotations', { count: own }) : null].filter(Boolean).join('\n'),
  };
  return (
    <ListGroup>
      {KBOGES_STEPS.map((step, index) => <ListRow key={step} title={t(`generator.steps.${step}.name`)} subtitle={lines[step]} onPress={() => onOpen(index)} />)}
    </ListGroup>
  );
}

/** Start and end of a rotation in words; the second exercises only when they differ. */
const effortSpan = ({ first, second }: { first: number[][]; second: number[][] }, t: TFunction, only?: 'first' | 'second') => {
  const [one, two] = [spanText(first), spanText(second)];
  if (only) return only === 'first' ? one : two;
  return weeksText(first) === weeksText(second) ? one : t('generator.reserveList', { first: one, second: two });
};

/** The settings of a K Boges block, one step at a time. What concerns a group or an exercise opens in a sheet. */
export function KBogesPanel({ settings, onChange, lang, library, maxes, onMax, started, step }: PanelProps<KBogesSettings>) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const [pages, setPages] = useState<Page[]>([]);
  const [picking, setPicking] = useState<Target | 'grip' | null>(null);
  const [pickedWeek, setWeek] = useState(0);
  const [pickedDay, setDay] = useState(0);
  const [unfolded, setUnfolded] = useState<ReadonlySet<VolumeGroup>>(new Set());
  /** Lists shown week by week, or as one value for all the weeks; without a choice, by what they hold. */
  const [weekly, setWeekly] = useState<Readonly<Record<string, boolean>>>({});
  /** What a list held before all its weeks were made the same: going back to different weeks finds it again. */
  const [folded, setFolded] = useState<Readonly<Record<string, { from: unknown[]; to: unknown[] }>>>({});
  /** Rotations taken off a group or an exercise by following the level above. */
  const [dropped, setDropped] = useState<Readonly<Record<string, Reserve>>>({});
  /** The same, for the sets after a max test. */
  const [droppedAfter, setDroppedAfter] = useState<Readonly<Record<string, AfterTest>>>({});
  /** The last copy from one test to the other, to take it back. */
  const [copied, setCopied] = useState<{ key: string; before: AfterTest | null } | null>(null);
  const [pickedTest, setTest] = useState<TestTime>('start');

  const { days, weeks, rotation, exercises, testWeek } = settings;
  const test: TestTime = testWeek ? pickedTest : 'end';
  const firstWeek = firstTrainingWeek(settings);
  const week = Math.min(pickedWeek, weeks - 1);
  const day = Math.min(pickedDay, days - 1);
  const current = pages[pages.length - 1];
  const open = (page: Page) => setPages((before) => [...before, page]);
  const back = () => setPages((before) => before.slice(0, -1));
  const close = () => setPages([]);

  const patch = (change: Partial<KBogesSettings>) => onChange({ ...settings, ...change });
  const setSlot = ({ group, letter }: Target, change: Partial<Slot>) => patch({ exercises: { ...exercises, [group]: replaced(exercises[group], letter, { ...exercises[group][letter], ...change }) as [Slot, Slot, Slot] } });
  const setRest = (key: VolumeGroup | 'test', seconds: number) => patch({ rest: { ...settings.rest, [key]: seconds } });

  const varies = (key: string, ...lists: readonly unknown[][]) => weekly[key] ?? lists.some((list) => differ(list.slice(0, weeks)));
  /** Turns a list from different weeks to all the same (the week on screen) or back; returns what it holds now. */
  const switchWeekly = <T,>(key: string, list: T[], on: boolean): T[] => {
    setWeekly((before) => ({ ...before, [key.split('/')[0]]: on }));
    const was = folded[key];
    if (on) return was && JSON.stringify(was.to) === JSON.stringify(list) ? was.from as T[] : list;
    const same = list.map(() => list[week]);
    setFolded((before) => ({ ...before, [key]: { from: list, to: same } }));
    return same;
  };

  const plan = planWeeks(settings);
  const totals = plan.map((item) => weekTotals(item));
  const groupLabel = (group: VolumeGroup) => t(`generator.groups.${group}`);
  const nameOf = (reference: string) => library.get(reference)?.name ?? bringsExercise(reference)?.name ?? t('userProgram.exerciseMissing');
  const metricOf = (reference: string) => metricFrom(library, reference);
  const unused = t(testWeek ? 'generator.unused' : 'generator.unusedLast');
  const seconds = (value: number | string) => t('generator.seconds', { value });

  /** Which of the two lists of a rotation concerns a group or an exercise: legs come first, and so do some exercises. */
  const placeOf = ({ group, letter }: { group?: Group; letter?: Letter }): 'first' | 'second' | undefined => {
    if (group === 'legs') return 'first';
    if (!group || letter === undefined) return undefined;
    const used = PLACES.filter((place) => groupOfPlace(place) === group && rotation[place].slice(0, days).includes(letter));
    return used.length === 0 ? undefined : used.every((place) => place.endsWith('1')) ? 'first' : used.every((place) => place.endsWith('2')) ? 'second' : undefined;
  };
  const effortText = (effort: Effort, target: { group?: Group; letter?: Letter } = {}) => effortSpan(reserveWeeks(effort, weeks), t, placeOf(target));
  /** The whole rotation, week by week. */
  const effortWeeks = (effort: Effort, target: { group?: Group; letter?: Letter } = {}) => {
    const reserve = reserveWeeks(effort, weeks);
    const cells = (values: number[][]) => values.map((turns, index) => ({ name: t('generator.week', { number: index + firstWeek }), value: turns.join('/') }));
    const only = placeOf(target);
    if (only || weeksText(reserve.first) === weeksText(reserve.second)) return <WeekValues title={t('generator.rfemWeeks')} weeks={cells(reserve[only ?? 'first'])} />;
    return <><WeekValues title={t(target.group ? 'generator.firstHere' : 'generator.first')} weeks={cells(reserve.first)} /><WeekValues title={t(target.group ? 'generator.secondHere' : 'generator.second')} weeks={cells(reserve.second)} /></>;
  };
  const styleTitle = (effort: Effort) => t(`generator.styles.${effort.style}.title`);

  const weekPicker = (
    <SegmentedControl value={String(week)} onChange={(value) => setWeek(Number(value))} options={Array.from({ length: weeks }, (_, index) => ({ value: String(index), label: t('generator.week', { number: index + firstWeek }) }))} />
  );

  const volumeVaries = (group: VolumeGroup) => varies(group, settings.weeklySets[group]);
  const setVolume = (group: VolumeGroup, sets: number, at: number | null) => patch({ weeklySets: { ...settings.weeklySets, [group]: at === null ? settings.weeklySets[group].map(() => sets) : replaced(settings.weeklySets[group], at, sets) } });
  const volumeField = (group: VolumeGroup) => {
    const byWeek = volumeVaries(group);
    const at = byWeek ? week : 0;
    const most = maxWeeklySets(settings, group);
    const sets = Math.min(most, settings.weeklySets[group][at]);
    const real = totals[at].groups[group];
    const advice = group === 'grip' ? null : weekAdvice(real);
    const label = byWeek ? t('generator.setsInWeek', { number: at + firstWeek }) : t('generator.volume');
    return (
      <View style={styles.field}>
        <Stepper layout="row" label={label} spokenLabel={`${groupLabel(group)}, ${label}`} value={sets} min={0} max={most} onChange={(value) => { if (byWeek) setWeekly((before) => ({ ...before, [group]: true })); setVolume(group, value, byWeek ? week : null); }} />
        <Label style={advice === 'high' ? { color: palette.warning } : undefined}>{[advice ? t(`generator.advice.${advice}`, WEEKLY_RANGE) : t('generator.gripBody'), real !== sets ? t('generator.real', { value: real }) : null].filter(Boolean).join(' · ')}</Label>
      </View>
    );
  };
  /** The sets of one group, and whether they change from week to week. */
  const volumePage = (group: VolumeGroup) => {
    const byWeek = volumeVaries(group);
    return (
      <>
        <SwitchRow title={t('generator.vary')} subtitle={t(byWeek ? 'generator.varyBody' : 'generator.varyOff')} value={byWeek} onChange={(on) => patch({ weeklySets: { ...settings.weeklySets, [group]: switchWeekly(group, settings.weeklySets[group], on) } })} />
        {byWeek ? weekPicker : null}
        {volumeField(group)}
      </>
    );
  };

  const effortPage = ({ group, letter }: { group?: Group; letter?: Letter }) => {
    const target = group && letter !== undefined ? { group, letter } : null;
    const own = target ? exercises[target.group][target.letter].effort : group ? settings.groupEffort[group] : settings;
    const inherited = target ? effortOfGroup(settings, target.group) : group ? { style: settings.style, custom: settings.custom } : null;
    const key = `rfem-${group ?? 'block'}-${letter ?? ''}`;
    const save = (effort: Effort | null) => {
      if (target) setSlot(target, { effort });
      else if (group) patch({ groupEffort: { ...settings.groupEffort, [group]: effort } });
      else if (effort) patch({ style: effort.style, custom: effort.custom });
    };
    // Legs come once in a workout, and an exercise with its own numbers follows them wherever it is.
    const oneList = target !== null || group === 'legs';
    const active = own ?? inherited!;
    const choose = (style: Effort['style']) => {
      if (style !== 'custom') { save({ style, custom: active.custom, ...(group && writtenNumbers(own) ? { written: true } : {}) }); return; }
      if (own?.style === 'custom') return;
      // Numbers written before come back; without any, it starts from the rotation in use.
      const written = writtenNumbers(own, !group) ?? dropped[key];
      if (written) { save({ style, custom: written }); return; }
      const { custom } = customFrom(active, weeks);
      const late = target && !rotation[target.group === 'pull' ? 'pull1' : target.group === 'push' ? 'push1' : 'legs'].slice(0, days).includes(target.letter);
      const list = late ? custom.second : custom.first;
      save({ style, custom: oneList ? { first: list, second: list } : custom });
    };
    const byWeek = varies(key, active.custom.first, active.custom.second);
    const parts = oneList ? (['first'] as const) : (['first', 'second'] as const);
    const partLabel = (part: 'first' | 'second') => t(group ? `generator.${part}Here` : `generator.${part}`);
    const setByWeek = (on: boolean) => {
      const first = switchWeekly(`${key}/first`, active.custom.first, on);
      save({ style: 'custom', custom: { first, second: oneList ? first : switchWeekly(`${key}/second`, active.custom.second, on) } });
    };
    const follow = () => {
      const written = writtenNumbers(own);
      if (written) setDropped((before) => ({ ...before, [key]: written }));
      save(null);
    };
    const toggle = (part: 'first' | 'second', value: number) => {
      const turns = active.custom[part][byWeek ? week : 0];
      const next = turns.includes(value) ? turns.filter((item) => item !== value) : [...turns, value].sort((a, b) => a - b);
      if (next.length === 0) return;
      const list = byWeek ? replaced(active.custom[part], week, next) : active.custom[part].map(() => next);
      if (byWeek) setWeekly((before) => ({ ...before, [key]: true }));
      save({ style: 'custom', custom: oneList ? { first: list, second: list } : { ...active.custom, [part]: list } });
    };
    return (
      <>
        {group ? <Body>{t('generator.effortBody')}</Body> : null}
        <ListGroup>
          {inherited ? (
            <ListRow
              title={target ? t('generator.likeGroup', { group: groupLabel(target.group) }) : t('generator.likeBlock')}
              subtitle={`${styleTitle(inherited)} · RFEM ${effortText(inherited, { group, letter })}`}
              selected={own === null}
              onPress={follow}
            />
          ) : null}
          {STYLES.map((style) => (
            <ListRow
              key={style}
              title={t(`generator.styles.${style}.title`)}
              subtitle={style === 'custom' && own?.style !== 'custom' ? t('generator.styles.custom.body') : `${t(`generator.styles.${style}.body`)}\nRFEM ${effortText({ style, custom: active.custom }, { group, letter })}`}
              selected={own?.style === style}
              onPress={() => choose(style)}
            />
          ))}
        </ListGroup>
        {effortWeeks(active, { group, letter })}
        {own?.style === 'custom' ? (
          <>
            <SwitchRow title={t('generator.varyRfem')} subtitle={t(byWeek ? 'generator.varyRfemOn' : 'generator.varyOff')} value={byWeek} onChange={setByWeek} />
            {byWeek ? weekPicker : null}
            {parts.map((part) => (
              <View key={part} style={styles.field}>
                <Label>{oneList ? (byWeek ? t('generator.rfemWeek', { number: week + firstWeek }) : t('generator.rfemAll')) : partLabel(part)}</Label>
                <View style={styles.chips}>
                  {RFEM_VALUES.map((value) => <Chip key={value} label={String(value)} accessibilityLabel={oneList ? t('generator.rfemValue', { value }) : `${partLabel(part)}, ${t('generator.rfemValue', { value })}`} selected={own.custom[part][byWeek ? week : 0].includes(value)} onPress={() => toggle(part, value)} />)}
                </View>
              </View>
            ))}
            <Label>{t('generator.turns')}</Label>
          </>
        ) : null}
        {group && !target ? (
          <>
            <SectionTitle title={t('generator.oneExercise')} />
            <ListGroup>
              {LETTERS.map((_, index) => {
                const one = index as Letter;
                const item = exercises[group][one];
                return <ListRow key={index} title={nameOf(item.exercise)} subtitle={`${item.effort ? styleTitle(item.effort) : t('generator.likeGroup', { group: groupLabel(group) })} · RFEM ${effortText(effortOfSlot(settings, group, one), { group, letter: one })}${item.reserve ? ` (${signed(item.reserve)})` : ''}`} onPress={() => open({ page: 'effort', group, letter: one })} />;
              })}
            </ListGroup>
          </>
        ) : null}
      </>
    );
  };

  /** Everything changed on one exercise, in a line. */
  const changes = ({ group, letter }: Target): string[] => {
    const own = exercises[group][letter];
    return [
      own.sets ? t('generator.tweakSets', { count: Math.abs(own.sets), value: signed(own.sets) }) : null,
      own.effort ? `RFEM ${effortText(own.effort, { group, letter })}` : null,
      own.reserve ? `RFEM ${signed(own.reserve)}` : null,
      own.rest !== null ? t('generator.restValue', { value: own.rest }) : null,
      own.loadKg ? t('userProgram.kgValue', { value: signed(own.loadKg) }) : null,
      TESTS.some((when) => own.afterTest[when] && (when === 'end' || testWeek)) ? t('generator.ownAfter') : null,
    ].filter((item): item is string => item !== null);
  };
  const exerciseLine = ({ group, letter }: Target) => {
    const uses = totals.map((total) => total.slots[group][letter]);
    const max = maxes.get(exercises[group][letter].exercise)?.value;
    const advice = max === undefined ? null : maxAdvice(group, max);
    return [
      uses.some((use) => use.sets > 0) ? t('generator.times', { times: range(uses.map((use) => use.times)), sets: range(uses.map((use) => use.sets)) }) : unused,
      ...changes({ group, letter }),
      advice ? t(advice === 'hard' ? 'generator.tooHard' : 'generator.tooEasy', { max }) : null,
    ].filter(Boolean).join(' · ');
  };

  /** The sets of one exercise week by week, in reps once its max is known. */
  const outcome = ({ group, letter }: Target) => {
    const reference = exercises[group][letter].exercise;
    const metric = metricOf(reference);
    const timed = isTimedMetric(metric);
    const max = maxes.get(reference)?.value;
    const lines = plan.map((item) => item.flatMap(({ places }) => places.filter((place) => groupOfPlace(place.place) === group && place.letter === letter && place.sets > 0)));
    if (lines.every((line) => line.length === 0)) return <Label>{unused}</Label>;
    // With a daily target the sets are the ones that reach it.
    const byTarget = group !== undefined && settings.dailyReps[group].on ? dailyWeeks(settings, group, (item) => maxes.get(item)?.value, metricOf).weeks : null;
    const targetText = (index: number) => byTarget?.[index]?.days.flatMap(({ items }) => items.filter((item) => item.letter === letter).map((item) => dailySets(item.values))).join('\n') || null;
    // "3 × 9/8/9": the reps of each time it comes up, together while the sets are the same.
    const lineText = (line: (typeof lines)[number]) => {
      const runs: { sets: number; reserves: number[] }[] = [];
      for (const { sets, reserve } of line) {
        const last = runs[runs.length - 1];
        if (last?.sets === sets) last.reserves.push(reserve); else runs.push({ sets, reserves: [reserve] });
      }
      return runs.map(({ sets, reserves }) => {
        const list = reserves.map((reserve) => (max !== undefined ? sizeFromMax({ kind: 'short', by: reserve }, max, metric) : timed ? reserve * 10 : reserve)).join('/');
        return `${sets} × ${max !== undefined ? (timed ? seconds(list) : list) : t(timed ? 'cycle.describe.shortHold' : 'cycle.describe.short', { value: list })}`.replace(/ /g, '\u00A0');
      }).join(' · ');
    };
    return (
      <View style={styles.outcome}>
        <Label>{max === undefined ? t('generator.outcome') : t('generator.outcomeMax', { max: timed ? seconds(max) : max })}</Label>
        {lines.map((line, index) => (
          <View key={index} style={styles.outcomeLine}>
            <Text style={[styles.outcomeWeek, { color: palette.textMuted }]}>{t('generator.week', { number: index + firstWeek })}</Text>
            <Text style={[styles.outcomeSets, { color: palette.text }]}>{line.length > 0 ? targetText(index) ?? lineText(line) : '–'}</Text>
          </View>
        ))}
      </View>
    );
  };

  const groupPage = (group: VolumeGroup) => (
    <>
      {volumePage(group)}
      {group === 'grip' ? (
        <>
          {volumeVaries('grip') ? null : weekPicker}
          <View style={styles.field}>
            <Stepper layout="row" label={t('generator.gripPercent', { number: week + firstWeek })} value={settings.gripPercent[week]} display={`${settings.gripPercent[week]} %`} step={5} min={LIMITS.gripPercent.min} max={LIMITS.gripPercent.max} onChange={(value) => patch({ gripPercent: replaced(settings.gripPercent, week, value) })} />
            <Label>{t('generator.gripPercentBody', { list: settings.gripPercent.slice(0, weeks).join(' ') })}</Label>
          </View>
        </>
      ) : null}
      <Stepper layout="row" label={t('generator.rest')} value={settings.rest[group]} step={15} min={LIMITS.rest.min} max={LIMITS.rest.max} editable onChange={(value) => setRest(group, value)} />
    </>
  );

  const exercisePage = (target: Target) => {
    const { group, letter } = target;
    const own = exercises[group][letter];
    const starting = startingFor(settings, group, letter, library.get(own.exercise)?.name);
    const capped = plan.some((item) => item.some(({ places }) => places.some((place) => place.capped && groupOfPlace(place.place) === group && place.letter === letter)));
    const canRaise = capped && settings.maxSets < LIMITS.maxSets.max;
    return (
      <>
        {outcome(target)}
        <ActionButton icon="swap-horizontal" secondary label={t('generator.swap')} onPress={() => setPicking(target)} />
        <View style={styles.field}>
          <Stepper layout="row" label={t('generator.extraSets')} value={own.sets} display={signed(own.sets)} min={LIMITS.sets.min} max={LIMITS.sets.max} onChange={(sets) => setSlot(target, { sets })} />
          <Label style={capped ? { color: palette.warning } : undefined}>{capped ? t('generator.capped', { max: settings.maxSets }) : t('generator.extraSetsBody')}</Label>
          {canRaise ? <ActionButton compact secondary label={t('generator.raise', { max: settings.maxSets + 1 })} onPress={() => patch({ maxSets: settings.maxSets + 1 })} /> : null}
        </View>
        <ListGroup>
          <ListRow title={t('generator.effort')} subtitle={`${own.effort ? styleTitle(own.effort) : t('generator.likeGroup', { group: groupLabel(group) })} · RFEM ${effortText(effortOfSlot(settings, group, letter), target)}`} onPress={() => open({ page: 'effort', group, letter })} />
          <ListRow title={t('generator.afterTest')} subtitle={afterLines(group, letter)} onPress={() => open({ page: 'afterTest', group, letter })} />
        </ListGroup>
        <View style={styles.field}>
          <Stepper layout="row" label={t('generator.reserve')} value={own.reserve} display={signed(own.reserve)} min={LIMITS.reserve.min} max={LIMITS.reserve.max} onChange={(reserve) => setSlot(target, { reserve })} />
          <Label>{t('generator.reserveBody')}</Label>
        </View>
        <View style={styles.field}>
          <Stepper layout="row" label={t('generator.rest')} value={restOfSlot(settings, group, letter)} step={15} min={LIMITS.rest.min} max={LIMITS.rest.max} editable onChange={(rest) => setSlot(target, { rest: rest === settings.rest[group] ? null : rest })} />
          <Label>{own.rest === null ? t('generator.restLike', { group: groupLabel(group) }) : t('generator.onlyHere')}</Label>
        </View>
        <Stepper layout="row" label={t('generator.load')} value={own.loadKg ?? 0} display={formatNumber(own.loadKg ?? 0)} step={2.5} min={LIMITS.loadKg.min} max={LIMITS.loadKg.max} editable onChange={(value) => setSlot(target, { loadKg: value || null })} />
        <TextField label={t('generator.note')} hint={t('generator.loadBody')} value={setupNote(settings, group, letter, lang)} maxLength={300} multiline onChangeText={(note) => setSlot(target, { note })} />
        {starting ? (
          <View style={styles.field}>
            <Label>{t('generator.easier', { value: starting.easier[lang] })}</Label>
            <Label>{t('generator.harder', { value: starting.harder[lang] })}</Label>
          </View>
        ) : null}
        {changes(target).length > 0 || own.note !== null || TESTS.some((when) => own.afterTest[when]) ? <ActionButton variant="ghost" label={t('generator.reset')} onPress={() => setSlot(target, { effort: null, reserve: 0, sets: 0, rest: null, loadKg: null, afterTest: { start: null, end: null }, note: null })} /> : null}
      </>
    );
  };

  const structurePage = (
    <>
      <View style={styles.field}>
        <Stepper layout="row" label={t('generator.maxSets')} value={settings.maxSets} min={LIMITS.maxSets.min} max={LIMITS.maxSets.max} onChange={(maxSets) => patch({ maxSets })} />
        <Label>{t('generator.maxSetsBody')}</Label>
      </View>
      <SwitchRow title={t('generator.pairs')} subtitle={t(settings.pairs ? 'generator.pairsOn' : 'generator.pairsOff')} value={settings.pairs} onChange={(pairs) => patch({ pairs })} />
    </>
  );

  const easyWeek = (
    <>
      <SectionTitle title={t('generator.lastWeek')} />
      <Label>{t('generator.lastWeekBody')}</Label>
      <Stepper layout="row" label={t('generator.easyReserve')} value={settings.easyReserve} min={LIMITS.edge.min} max={LIMITS.edge.max} onChange={(easyReserve) => patch({ easyReserve })} />
    </>
  );

  const tests = testWorkouts(settings, metricOf);
  const tooLong = (when: TestTime) => tests[when].some((workout) => workout.minutes > LONG_WORKOUT);
  /** "3 workouts, 45–50 min". */
  const testsText = (when: TestTime) => (tests[when].length > 0 ? [t('generator.testWorkouts', { count: tests[when].length, minutes: range(tests[when].map((workout) => workout.minutes)) }), tooLong(when) ? t('generator.testsLong') : null].filter(Boolean).join(' · ') : null);
  const afterOf = (when: TestTime, group?: VolumeGroup, letter?: Letter) => (group === undefined ? settings.afterTest[when] : letter === undefined || group === 'grip' ? afterOfGroup(settings, when, group) : afterOfSlot(settings, when, group, letter));
  const ownAfterOf = (when: TestTime, group?: VolumeGroup, letter?: Letter) => (group === undefined ? settings.afterTest[when] : letter === undefined || group === 'grip' ? settings.groupAfterTest[group][when] : exercises[group][letter].afterTest[when]);
  const afterMetric = (group?: VolumeGroup, letter?: Letter) => (group === 'grip' ? metricOf(settings.grip) ?? 'time' : group && letter !== undefined ? metricOf(exercises[group][letter].exercise) : 'reps');
  const saveAfter = (when: TestTime, after: AfterTest | null, group?: VolumeGroup, letter?: Letter) => {
    if (group === undefined) { if (after) patch({ afterTest: { ...settings.afterTest, [when]: after } }); }
    else if (letter === undefined || group === 'grip') patch({ groupAfterTest: { ...settings.groupAfterTest, [group]: { ...settings.groupAfterTest[group], [when]: after } } });
    else setSlot({ group, letter }, { afterTest: { ...exercises[group][letter].afterTest, [when]: after } });
  };
  /** The sets after both tests, a line each; the first week only when there is one. */
  const afterLines = (group?: VolumeGroup, letter?: Letter) => TESTS.filter((when) => when === 'end' || testWeek)
    .map((when) => t('generator.groupValue', { group: `${t(`generator.testTimes.${when}`)}:`, value: afterText(afterOf(when, group, letter), afterMetric(group, letter), t) })).join('\n');

  const afterPage = ({ group, letter }: { group?: VolumeGroup; letter?: Letter }) => {
    const own = ownAfterOf(test, group, letter);
    const after = afterOf(test, group, letter);
    const metric = afterMetric(group, letter);
    const key = `after-${test}-${group ?? 'block'}-${letter ?? ''}`;
    const reference = group === 'grip' ? settings.grip : group && letter !== undefined ? exercises[group][letter].exercise : null;
    const save = (next: AfterTest | null) => saveAfter(test, next, group, letter);
    const above = group === undefined ? null : letter === undefined ? settings.afterTest[test] : afterOfGroup(settings, test, group);
    const other: TestTime = test === 'start' ? 'end' : 'start';
    const there = ownAfterOf(other, group, letter);
    const same = JSON.stringify(there) === JSON.stringify(own);
    const undo = same && copied?.key === key ? copied : null;
    return (
      <>
        {testWeek ? <SegmentedControl value={test} onChange={setTest} options={TESTS.map((when) => ({ value: when, label: t(`generator.testTimes.${when}`) }))} /> : null}
        <Label>{t(test === 'start' ? 'generator.afterStartBody' : 'generator.afterEndBody')}</Label>
        {above ? (
          <ListGroup>
            <ListRow
              title={letter === undefined ? t('generator.likeBlock') : t('generator.likeGroup', { group: groupLabel(group!) })}
              subtitle={afterText(above, metric, t)}
              selected={own === null}
              onPress={() => { if (own) { setDroppedAfter((before) => ({ ...before, [key]: own })); save(null); } }}
            />
            <ListRow title={t('generator.afterOwn')} subtitle={own ? afterText(own, metric, t) : t('generator.afterOwnBody')} selected={own !== null} onPress={() => { if (!own) save(droppedAfter[key] ?? above); }} />
          </ListGroup>
        ) : null}
        {group === undefined && testsText(test) ? (
          <View style={styles.group}>
            <Label style={tooLong(test) ? { color: palette.warning } : undefined}>{testsText(test)}</Label>
            {test === 'end' && tooLong('end') && testDaysOf(settings) < LIMITS.testDays.max ? <ActionButton compact secondary label={t('generator.testsSplit', { days: testDaysOf(settings) + 1 })} onPress={() => patch({ testDays: testDaysOf(settings) + 1 })} /> : null}
          </View>
        ) : null}
        <AfterTestOutcome after={after} metric={metric} max={reference ? maxes.get(reference)?.value ?? null : null} />
        {own ? <AfterTestEditor after={own} onChange={save} testRest={settings.rest.test} metric={metric} /> : null}
        {own && testWeek && !same ? <ActionButton compact secondary label={t('generator.afterCopy', { when: t(`generator.testTimes.${other}`) })} onPress={() => { setCopied({ key, before: there }); saveAfter(other, own, group, letter); }} /> : null}
        {undo ? <ActionButton compact variant="ghost" label={t('generator.afterCopyUndo', { when: t(`generator.testTimes.${other}`) })} onPress={() => { saveAfter(other, undo.before, group, letter); setCopied(null); }} /> : null}
        {group === undefined ? (
          <>
            <SectionTitle title={t('generator.exceptions')} />
            <ListGroup>
              {VOLUME_GROUPS.map((item) => {
                const tuned = item === 'grip' ? [] : exercises[item].filter((slot) => slot.afterTest[test]);
                return <ListRow key={item} title={groupLabel(item)} subtitle={[`${settings.groupAfterTest[item][test] ? (item === 'grip' && gripUntouched(settings, test) ? `${t('generator.afterGripStart')} · ` : `${t('generator.afterOwn')} · `) : `${t('generator.likeBlock')} · `}${afterText(afterOf(test, item), afterMetric(item), t)}`, ...tuned.map((slot) => `${nameOf(slot.exercise)}: ${afterText(slot.afterTest[test]!, metricOf(slot.exercise), t)}`)].join('\n')} onPress={() => open({ page: 'afterTest', group: item })} />;
              })}
            </ListGroup>
          </>
        ) : letter === undefined && group !== 'grip' ? (
          <>
            <SectionTitle title={t('generator.oneExercise')} />
            <ListGroup>
              {LETTERS.map((_, index) => {
                const one = index as Letter;
                const item = exercises[group][one];
                return <ListRow key={index} title={nameOf(item.exercise)} subtitle={`${item.afterTest[test] ? `${t('generator.afterOwn')} · ` : `${t('generator.likeGroup', { group: groupLabel(group) })} · `}${afterText(afterOf(test, group, one), metricOf(item.exercise), t)}`} onPress={() => open({ page: 'afterTest', group, letter: one })} />;
              })}
            </ListGroup>
          </>
        ) : null}
      </>
    );
  };

  const testRulesPage = (
    <>
      <Stepper layout="row" label={t('generator.testRest')} value={settings.rest.test} step={15} min={LIMITS.rest.min} max={LIMITS.rest.max} editable onChange={(value) => setRest('test', value)} />
      {testWeek ? (
        <>
          <SectionTitle title={t('generator.testTimes.start')} />
          <SwitchRow title={t('generator.skipRecent')} subtitle={t(settings.skipRecent ? 'generator.skipRecentOn' : 'generator.skipRecentOff')} value={settings.skipRecent} onChange={(skipRecent) => patch({ skipRecent })} />
          <Text style={[styles.placeName, { color: palette.text }]}>{t('generator.startOthers')}</Text>
          <Label>{t('generator.startOthersBody')}</Label>
          <Stepper layout="row" label={t('generator.startSets')} value={settings.startSets} min={LIMITS.startSets.min} max={LIMITS.startSets.max} onChange={(startSets) => patch({ startSets })} />
          {settings.startSets > 0 ? <Stepper layout="row" label={t('generator.startReserve')} value={settings.startReserve} min={LIMITS.edge.min} max={LIMITS.edge.max} onChange={(startReserve) => patch({ startReserve })} /> : null}
        </>
      ) : null}
      <SectionTitle title={t('generator.testTimes.end')} />
      <Text style={[styles.placeName, { color: palette.text }]}>{t('generator.testDays')}</Text>
      <SegmentedControl value={String(testDaysOf(settings))} onChange={(value) => patch({ testDays: Number(value) })} options={Array.from({ length: LIMITS.testDays.max }, (_, index) => ({ value: String(index + 1), label: String(index + 1) }))} />
      <Label>{[t('generator.lastWeekCount', { easy: tests.easy, tests: tests.end.length, total: tests.easy + tests.end.length }), testsText('end')].filter(Boolean).join('\n')}</Label>
    </>
  );

  const orderPage = (
    <>
      <Body>{t('generator.orderBody')}</Body>
      <SegmentedControl value={String(day)} onChange={(value) => setDay(Number(value))} options={Array.from({ length: days }, (_, index) => ({ value: String(index), label: String(index + 1) }))} />
      <Text style={[styles.dayTitle, { color: palette.text }]}>{t('generator.day', { number: day + 1 })}</Text>
      {PLACES.map((place) => {
        const group = groupOfPlace(place);
        const letter = rotation[place][day];
        const twice = letter !== null && ((place === 'push2' && rotation.push1[day] === letter) || (place === 'pull2' && rotation.pull1[day] === letter));
        return (
          <View key={place} style={styles.field}>
            <Label>{t(`generator.places.${place}`)}</Label>
            <Text style={[styles.placeName, { color: letter === null ? palette.textMuted : palette.text }]}>{letter === null ? t('generator.nothing') : nameOf(exercises[group][letter].exercise)}</Text>
            <SegmentedControl
              value={letter === null ? 'none' : LETTERS[letter]}
              onChange={(value) => patch({ rotation: { ...rotation, [place]: replaced(rotation[place], day, value === 'none' ? null : LETTERS.indexOf(value) as Letter) } })}
              options={[...LETTERS.map((value) => ({ value, label: value })), { value: 'none' as const, label: t('generator.none') }]}
            />
            {twice ? <Label style={{ color: palette.warning }}>{t('generator.twice')}</Label> : null}
          </View>
        );
      })}
    </>
  );

  const titleOf = (page: Page): string => {
    if (page.page === 'group') return groupLabel(page.group);
    if (page.page === 'exercise') return nameOf(exercises[page.group][page.letter].exercise);
    if (page.page === 'dailyReps') return t('dailyReps.title');
    return t(page.page === 'structure' ? 'generator.structureRow' : `generator.${page.page}`);
  };
  /** Whose settings they are, under the title. */
  const ownerOf = (page: Page) => ((page.page !== 'effort' && page.page !== 'afterTest') || page.group === undefined ? undefined : page.letter === undefined || page.group === 'grip' ? groupLabel(page.group) : nameOf(exercises[page.group][page.letter].exercise));
  const contentOf = (page: Page) => {
    switch (page.page) {
      case 'effort': return effortPage(page);
      case 'afterTest': return afterPage(page);
      case 'structure': return structurePage;
      case 'testRules': return testRulesPage;
      case 'order': return orderPage;
      case 'dailyReps': return <KBogesDailyReps settings={settings} onChange={onChange} library={library} maxes={maxes} startWeek={week} />;
      case 'group': return groupPage(page.group);
      case 'exercise': return exercisePage({ group: page.group, letter: page.letter });
    }
  };
  const before = pages[pages.length - 2];

  const maxItems = [...sizedExercises(settings)].map(([reference, { group, loadKg }]): CalibrateItem => ({
    reference, loadKg, name: nameOf(reference), metric: metricOf(reference), section: groupLabel(group),
    warn: (value) => { const advice = group === 'grip' ? null : maxAdvice(group, value); return advice ? t(advice === 'hard' ? 'generator.tooHard' : 'generator.tooEasy', { max: value }) : null; },
  }));
  const missing = maxItems.filter((item) => !maxes.has(item.reference)).length;

  const toggleGroup = (group: VolumeGroup) => setUnfolded((before) => { const next = new Set(before); if (!next.delete(group)) next.add(group); return next; });
  /** A group while it is closed: its sets, its exercises, and what was changed. */
  const groupLine = (group: VolumeGroup) => {
    const sets = totals.map((total) => total.groups[group]);
    const tuned = group === 'grip' ? 0 : exercises[group].filter((_, letter) => changes({ group, letter: letter as Letter }).length > 0).length;
    return [
      t('generator.setsValue', { value: range(sets) }),
      group === 'grip' ? nameOf(settings.grip) : exercises[group].map((item) => nameOf(item.exercise)).join(', '),
      group !== 'grip' && Math.max(...sets) > WEEKLY_RANGE.max ? t('generator.advice.high', WEEKLY_RANGE) : null,
      tuned > 0 ? t('generator.tuned', { count: tuned }) : null,
      group === 'grip' && settings.gripRetestWeeks ? t('retests.gripLine', { count: settings.gripRetestWeeks }) : null,
    ].filter(Boolean).join('\n');
  };
  const suggestFewer = levelOf(weeks) === 'beginner' && (['push', 'pull'] as const).some((group) => Math.max(...settings.weeklySets[group].slice(0, weeks)) > FIRST_SETS + 2);
  const startWithFewer = () => {
    setWeekly((before) => ({ ...before, push: false, pull: false }));
    patch({ weeklySets: { ...settings.weeklySets, push: settings.weeklySets.push.map(() => FIRST_SETS), pull: settings.weeklySets.pull.map(() => FIRST_SETS) } });
  };

  const scheduleStep = (
    <>
      <View style={styles.field}>
        <Label>{t('generator.days')}</Label>
        <SegmentedControl value={String(days)} onChange={(value) => patch({ days: Number(value) })} options={Array.from({ length: LIMITS.days.max - LIMITS.days.min + 1 }, (_, index) => ({ value: String(LIMITS.days.min + index), label: String(LIMITS.days.min + index) }))} />
        <Label>{t('generator.daysBody')}</Label>
      </View>
      <SectionTitle title={t('generator.duration')} />
      <Label>{t('generator.durationBody')}</Label>
      <ListGroup>
        {LEVELS.map((level) => <ListRow key={level} title={t(`generator.levels.${level}.title`)} subtitle={t(`generator.levels.${level}.body`)} selected={levelOf(weeks) === level} onPress={() => { if (levelOf(weeks) !== level) patch({ weeks: LEVEL_WEEKS[level] }); }} />)}
      </ListGroup>
      {suggestFewer ? (
        <View style={styles.group}>
          <Label>{t('generator.fewer', { sets: FIRST_SETS })}</Label>
          <ActionButton compact secondary label={t('generator.fewerDo', { sets: FIRST_SETS })} onPress={startWithFewer} />
        </View>
      ) : null}
      <View style={styles.field}>
        <Stepper layout="row" label={t('generator.weeks')} value={weeks} min={LIMITS.weeks.min} max={LIMITS.weeks.max} onChange={(value) => patch({ weeks: value })} />
        <Label>{t(testWeek ? 'generator.weeksBody' : 'generator.weeksBodyNoTest', { total: weeks + firstWeek })}</Label>
      </View>
    </>
  );

  const exercisesStep = (
    <>
      <Label>{t('generator.volumeBody')}</Label>
      {VOLUME_GROUPS.map((group) => {
        const here = unfolded.has(group);
        return (
          <View key={group} style={styles.group}>
            <ListGroup><ListRow title={groupLabel(group)} subtitle={here ? undefined : groupLine(group)} expanded={here} onPress={() => toggleGroup(group)} /></ListGroup>
            {here ? (
              <Unfold style={styles.group}>
                {volumeVaries(group) ? <Label>{t('generator.variesBody', { value: range(totals.map((total) => total.groups[group])) })}</Label> : volumeField(group)}
                <ListGroup>
                  {group === 'grip'
                    ? <ListRow title={nameOf(settings.grip)} subtitle={t('generator.swap')} onPress={() => setPicking('grip')} />
                    : ([0, 1, 2] as const).map((letter) => <ListRow key={letter} title={`${LETTERS[letter]} · ${nameOf(exercises[group][letter].exercise)}`} subtitle={exerciseLine({ group, letter })} onPress={() => open({ page: 'exercise', group, letter })} />)}
                  <ListRow icon="options-outline" title={t('generator.tuneGroup')} subtitle={[volumeVaries(group) ? t('generator.varies') : t('generator.varyOff'), group === 'grip' ? t('generator.gripRow') : null, t('generator.restValue', { value: settings.rest[group] })].filter(Boolean).join(' · ')} onPress={() => open({ page: 'group', group })} />
                  {group === 'grip' ? <SwitchRow icon="alarm-outline" title={t('retests.grip')} subtitle={t('retests.gripBody')} value={Boolean(settings.gripRetestWeeks)} onChange={(on) => patch({ gripRetestWeeks: on ? DEFAULT_GRIP_RETEST : 0 })} /> : null}
                </ListGroup>
                {group === 'grip' && settings.gripRetestWeeks ? <Stepper layout="row" label={t('retests.weeks')} value={settings.gripRetestWeeks} min={RETEST_WEEKS.min} max={RETEST_WEEKS.max} onChange={(gripRetestWeeks) => patch({ gripRetestWeeks })} /> : null}
              </Unfold>
            ) : null}
          </View>
        );
      })}
      <SectionTitle title={t('generator.structure')} />
      <ListGroup>
        <ListRow icon="flag-outline" title={t('dailyReps.title')} subtitle={dailySummary(settings, library, maxes, t) ?? t('dailyReps.rowOff')} onPress={() => open({ page: 'dailyReps' })} />
        <ListRow icon="list" title={t('generator.orderRow')} subtitle={t('generator.orderValue')} onPress={() => open({ page: 'order' })} />
        <ListRow icon="options-outline" title={t('generator.structureRow')} subtitle={t(settings.pairs ? 'generator.structureValue' : 'generator.structureValueApart', { max: settings.maxSets })} onPress={() => open({ page: 'structure' })} />
      </ListGroup>
    </>
  );

  const maxesStep = (
    <>
      {started ? <Label>{t('generator.maxesStarted')}</Label> : (
        <ListGroup>
          <ListRow title={t('generator.maxesTest')} subtitle={t('generator.maxesTestBody')} selected={testWeek} onPress={() => patch({ testWeek: true })} />
          <ListRow title={t('generator.maxesEnter')} subtitle={t('generator.maxesEnterBody')} selected={!testWeek} onPress={() => patch({ testWeek: false })} />
        </ListGroup>
      )}
      <SectionTitle title={t('generator.afterTest')} />
      <Label>{t('generator.afterBody')}</Label>
      <ListGroup>
        {TESTS.filter((when) => when === 'end' || testWeek).map((when) => {
          const own = ownAfterCount(settings, when);
          return <ListRow key={when} title={t(`generator.testTimes.${when}`)} subtitle={[afterText(settings.afterTest[when], 'reps', t), own > 0 ? t('generator.ownAfterCount', { count: own }) : null, testsText(when)].filter(Boolean).join('\n')} onPress={() => { setTest(when); open({ page: 'afterTest' }); }} />;
        })}
        <ListRow icon="options-outline" title={t('generator.testRules')} subtitle={t('generator.testRulesValue', { rest: settings.rest.test, count: testDaysOf(settings) })} onPress={() => open({ page: 'testRules' })} />
      </ListGroup>
      {started || !testWeek ? (
        <>
          <SectionTitle title={t('generator.maxes')} />
          <Label>{`${t('generator.calibrateBody')} ${t('generator.maxesShared')}`}</Label>
          <Label>{missing > 0 ? t('generator.maxesMissing', { done: maxItems.length - missing, total: maxItems.length }) : t('generator.maxesDone')}</Label>
          <MaxList items={maxItems} maxes={maxes} onChange={onMax} />
        </>
      ) : null}
    </>
  );

  const effortStep = (
    <>
      <Label>{t('generator.effortBody')}</Label>
      {effortPage({})}
      <SectionTitle title={t('generator.exceptions')} />
      <Label>{t('generator.exceptionsBody')}</Label>
      <ListGroup>
        {GROUPS.map((group) => <ListRow key={group} title={groupLabel(group)} subtitle={`${settings.groupEffort[group] ? styleTitle(settings.groupEffort[group]) : t('generator.likeBlock')} · RFEM ${effortText(effortOfGroup(settings, group), { group })}${exercises[group].filter((item) => item.effort).map((item) => `\n${nameOf(item.exercise)}: RFEM ${effortText(item.effort!, { group, letter: exercises[group].indexOf(item) as Letter })}`).join('')}`} onPress={() => open({ page: 'effort', group })} />)}
      </ListGroup>
      {easyWeek}
    </>
  );

  return (
    <>
      {step === 'schedule' ? scheduleStep : step === 'exercises' ? exercisesStep : step === 'maxes' ? maxesStep : step === 'effort' ? effortStep : null}
      <Sheet visible={current !== undefined && picking === null} onClose={close} title={current ? titleOf(current) : ''} subtitle={current ? ownerOf(current) : undefined} contentKey={JSON.stringify(current)}>
        {current ? contentOf(current) : null}
        {before ? <ActionButton label={t('generator.backTo', { name: before.page === current?.page ? ownerOf(before) ?? t('generator.wholeBlock') : titleOf(before) })} onPress={back} /> : null}
      </Sheet>
      <ExercisePicker
        visible={picking !== null}
        title={t('generator.swapTitle')}
        subtitle={picking && picking !== 'grip' ? nameOf(exercises[picking.group][picking.letter].exercise) : undefined}
        initialCategory={picking === 'grip' ? 'pull' : picking?.group ?? null}
        include={(choice) => (picking === 'grip' ? choice.metric === 'time' || choice.metric === 'time_load' : choice.metric !== 'distance')}
        onChoose={(choice) => {
          if (picking === 'grip') patch({ grip: choice.id });
          // Load, note and the small RFEM correction belonged to the exercise that leaves.
          else if (picking) setSlot(picking, { exercise: choice.id, reserve: 0, loadKg: null, note: null });
          setPicking(null);
        }}
        onClose={() => setPicking(null)}
      />
    </>
  );
}

const baseStyles = StyleSheet.create({
  field: { gap: spacing.xs },
  group: { gap: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  outcome: { gap: spacing.xs },
  outcomeLine: { flexDirection: 'row', gap: spacing.md },
  outcomeWeek: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 18 },
  outcomeSets: { flex: 1, fontFamily: fonts.monoSemibold, fontSize: 13, lineHeight: 18 },
  dayTitle: { fontFamily: fonts.display, fontSize: 20, lineHeight: 24, textTransform: 'uppercase' },
  placeName: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 20 },
});
