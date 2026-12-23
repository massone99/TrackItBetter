import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { sizeFromMax } from '../../../domain/maxSizing';
import { isTimedMetric } from '../../../domain/userProgram';
import { ActionButton, Body, Chip, Label, ListGroup, ListRow, SectionTitle, SegmentedControl, Sheet, Stepper, SwitchRow, Text, TextField } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { spacing } from '../../../shared/theme/tokens';
import { fonts } from '../../../shared/theme/typography';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';
import { formatNumber } from '../../../shared/utils/format';
import { ExercisePicker } from '../../exercises/ExercisePicker';
import {
  bringsExercise, customFrom, effortOfGroup, effortOfSlot, firstTrainingWeek, groupOfPlace, GROUPS, LETTERS, LEVEL_WEEKS, levelOf, LEVELS, LIMITS, maxAdvice, maxWeeklySets, PLACES, planWeeks, reserveWeeks, restOfSlot, setupNote, startingFor, STYLES,
  VOLUME_GROUPS, volumeAdvice, WEEKLY_RANGE, weekTotals, type Effort, type Group, type KBogesSettings, type Letter, type Slot, type VolumeGroup,
} from './kboges';
import { CalibrateSheet, type CalibrateItem } from './CalibrateSheet';
import type { PanelProps } from './panels';

type Target = { group: Group; letter: Letter };
/** What the sheet shows. Pages opened from another one go back to it. */
type Page =
  | { page: 'volume' | 'duration' | 'structure' | 'order' }
  | { page: 'effort'; group?: Group; letter?: Letter }
  | { page: 'group'; group: VolumeGroup }
  | ({ page: 'exercise' } & Target);

const signed = (value: number) => (value > 0 ? `+${formatNumber(value)}` : value < 0 ? `−${formatNumber(-value)}` : '0');
const replaced = <T,>(list: readonly T[], index: number, value: T): T[] => list.map((item, position) => (position === index ? value : item));
const RFEM_VALUES = Array.from({ length: LIMITS.custom.max - LIMITS.custom.min + 1 }, (_, index) => LIMITS.custom.min + index);
const range = (values: readonly number[]) => { const [low, high] = [Math.min(...values), Math.max(...values)]; return low === high ? String(low) : `${low}–${high}`; };
/** "3 3 2 2 1", or "3/4 · 2/4" when a week has more than one value. */
const weeksText = (weeks: readonly number[][]) => weeks.map((turns) => turns.join('/')).join(weeks.some((turns) => turns.length > 1) ? ' · ' : ' ');

/** The settings of a K Boges block, from general to specific: the whole block, each muscle group, each exercise. */
export function KBogesPanel({ settings, onChange, lang, library, maxes, onMaxes, started }: PanelProps<KBogesSettings>) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const [pages, setPages] = useState<Page[]>([]);
  const [calibrating, setCalibrating] = useState(false);
  const [picking, setPicking] = useState<Target | 'grip' | null>(null);
  const [pickedWeek, setWeek] = useState(0);
  const [pickedDay, setDay] = useState(0);
  const [varying, setVarying] = useState<ReadonlySet<VolumeGroup>>(() => new Set(VOLUME_GROUPS.filter((group) => settings.weeklySets[group].slice(0, settings.weeks).some((sets, _, all) => sets !== all[0]))));

  const { days, weeks, rotation, exercises, testWeek } = settings;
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

  const plan = planWeeks(settings);
  const totals = plan.map((item) => weekTotals(item));
  const groupLabel = (group: VolumeGroup) => t(`generator.groups.${group}`);
  const nameOf = (reference: string) => library.get(reference)?.name ?? bringsExercise(reference)?.name ?? t('userProgram.exerciseMissing');
  const metricOf = (reference: string) => library.get(reference)?.metric ?? bringsExercise(reference)?.metric;
  const unused = t(testWeek ? 'generator.unused' : 'generator.unusedLast');
  const seconds = (value: number | string) => t('generator.seconds', { value });

  /** RFEM in numbers; legs and exercises that only come first have nothing to say about the second place. */
  const effortText = (effort: Effort, { group, letter }: { group?: Group; letter?: Letter } = {}) => {
    const { first, second } = reserveWeeks(effort, weeks);
    const [one, two] = [weeksText(first), weeksText(second)];
    const used = group && letter !== undefined ? PLACES.filter((place) => groupOfPlace(place) === group && rotation[place].slice(0, days).includes(letter)) : null;
    if (one === two || group === 'legs' || (used && used.length > 0 && used.every((place) => place.endsWith('1')))) return one;
    return used && used.length > 0 && used.every((place) => place.endsWith('2')) ? two : t('generator.reserveList', { first: one, second: two });
  };
  const styleTitle = (effort: Effort) => t(`generator.styles.${effort.style}.title`);

  const weekPicker = (
    <SegmentedControl value={String(week)} onChange={(value) => setWeek(Number(value))} options={Array.from({ length: weeks }, (_, index) => ({ value: String(index), label: t('generator.week', { number: index + firstWeek }) }))} />
  );

  const volumeFields = (groups: readonly VolumeGroup[]) => {
    const varies = groups.some((group) => varying.has(group));
    const setVolume = (group: VolumeGroup, sets: number) => patch({ weeklySets: { ...settings.weeklySets, [group]: varies ? replaced(settings.weeklySets[group], week, sets) : settings.weeklySets[group].map(() => sets) } });
    const setVaries = (value: boolean) => {
      setVarying((before) => { const next = new Set(before); groups.forEach((group) => (value ? next.add(group) : next.delete(group))); return next; });
      if (!value) patch({ weeklySets: { ...settings.weeklySets, ...Object.fromEntries(groups.map((group) => [group, settings.weeklySets[group].map(() => settings.weeklySets[group][0])])) } });
    };
    return (
      <>
        {groups.map((group) => {
          const at = varies ? week : 0;
          const most = maxWeeklySets(settings, group);
          const sets = Math.min(most, settings.weeklySets[group][at]);
          const real = totals[at].groups[group];
          const advice = group === 'grip' ? null : volumeAdvice(settings, group);
          return (
            <View key={group} style={styles.field}>
              <Stepper layout="row" label={groups.length === 1 ? t('generator.volume') : groupLabel(group)} value={sets} min={0} max={most} onChange={(value) => setVolume(group, value)} />
              <Label style={advice === 'high' ? { color: palette.warning } : undefined}>{[advice ? t(`generator.advice.${advice}`, WEEKLY_RANGE) : t('generator.gripBody'), real !== sets ? t('generator.real', { value: real }) : null].filter(Boolean).join(' · ')}</Label>
            </View>
          );
        })}
        <SwitchRow title={t('generator.vary')} subtitle={varies ? t('generator.varyBody') : undefined} value={varies} onChange={setVaries} />
        {varies ? weekPicker : null}
      </>
    );
  };

  const effortPage = ({ group, letter }: { group?: Group; letter?: Letter }) => {
    const target = group && letter !== undefined ? { group, letter } : null;
    const own = target ? exercises[target.group][target.letter].effort : group ? settings.groupEffort[group] : settings;
    const inherited = target ? effortOfGroup(settings, target.group) : group ? { style: settings.style, custom: settings.custom } : null;
    const save = (effort: Effort | null) => {
      if (target) setSlot(target, { effort });
      else if (group) patch({ groupEffort: { ...settings.groupEffort, [group]: effort } });
      else if (effort) patch({ style: effort.style, custom: effort.custom });
    };
    // Legs come once in a workout, and an exercise with its own numbers follows them wherever it is.
    const oneList = target !== null || group === 'legs';
    const active = own ?? inherited!;
    const choose = (style: Effort['style']) => {
      if (style !== 'custom') { save({ style, custom: active.custom }); return; }
      if (active.style === 'custom') { save({ ...active }); return; }
      // The whole block keeps the numbers written before; a level below starts from what it was following.
      if (!group) { save({ style, custom: settings.custom }); return; }
      const { custom } = customFrom(active, weeks);
      const late = target && !rotation[target.group === 'pull' ? 'pull1' : target.group === 'push' ? 'push1' : 'legs'].slice(0, days).includes(target.letter);
      const list = late ? custom.second : custom.first;
      save({ style, custom: oneList ? { first: list, second: list } : custom });
    };
    const toggle = (part: 'first' | 'second', value: number) => {
      const turns = active.custom[part][week];
      const next = turns.includes(value) ? turns.filter((item) => item !== value) : [...turns, value].sort((a, b) => a - b);
      if (next.length === 0) return;
      const list = replaced(active.custom[part], week, next);
      save({ style: 'custom', custom: oneList ? { first: list, second: list } : { ...active.custom, [part]: list } });
    };
    return (
      <>
        <Body>{t('generator.effortBody')}</Body>
        <ListGroup>
          {inherited ? (
            <ListRow
              title={target ? t('generator.likeGroup', { group: groupLabel(target.group) }) : t('generator.likeBlock')}
              subtitle={`${styleTitle(inherited)}\n${effortText(inherited, { group, letter })}`}
              selected={own === null}
              onPress={() => save(null)}
            />
          ) : null}
          {STYLES.map((style) => (
            <ListRow
              key={style}
              title={t(`generator.styles.${style}.title`)}
              subtitle={style === 'custom' && own?.style !== 'custom' ? t('generator.styles.custom.body') : `${t(`generator.styles.${style}.body`)}\n${effortText({ style, custom: active.custom }, { group, letter })}`}
              selected={own?.style === style}
              onPress={() => choose(style)}
            />
          ))}
        </ListGroup>
        {own?.style === 'custom' ? (
          <>
            <Body>{t('generator.turns')}</Body>
            {weekPicker}
            {(oneList ? (['first'] as const) : (['first', 'second'] as const)).map((part) => (
              <View key={part} style={styles.field}>
                <Label>{oneList ? t('generator.rfemWeek', { number: week + firstWeek }) : t(group ? `generator.${part}Here` : `generator.${part}`)}</Label>
                <View style={styles.chips}>
                  {RFEM_VALUES.map((value) => <Chip key={value} label={String(value)} accessibilityLabel={t('generator.rfemValue', { value })} selected={own.custom[part][week].includes(value)} onPress={() => toggle(part, value)} />)}
                </View>
              </View>
            ))}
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
    // "3 × 9/8/9": the reps of each time it comes up, together while the sets are the same.
    const lineText = (line: (typeof lines)[number]) => {
      const runs: { sets: number; reserves: number[] }[] = [];
      for (const { sets, reserve } of line) {
        const last = runs[runs.length - 1];
        if (last?.sets === sets) last.reserves.push(reserve); else runs.push({ sets, reserves: [reserve] });
      }
      return runs.map(({ sets, reserves }) => {
        const list = reserves.map((reserve) => (max !== undefined ? sizeFromMax({ kind: 'short', by: reserve }, max, metric) : timed ? reserve * 10 : reserve)).join('/');
        return `${sets} × ${max !== undefined ? (timed ? seconds(list) : list) : t(timed ? 'cycle.describe.shortHold' : 'cycle.describe.short', { value: list })}`;
      }).join(' · ');
    };
    return (
      <View style={styles.outcome}>
        <Label>{max === undefined ? t('generator.outcome') : t('generator.outcomeMax', { max: timed ? seconds(max) : max })}</Label>
        {lines.map((line, index) => (
          <View key={index} style={styles.outcomeLine}>
            <Text style={[styles.outcomeWeek, { color: palette.textMuted }]}>{t('generator.week', { number: index + firstWeek })}</Text>
            <Text style={[styles.outcomeSets, { color: palette.text }]}>{line.length > 0 ? lineText(line) : '–'}</Text>
          </View>
        ))}
      </View>
    );
  };

  const groupPage = (group: VolumeGroup) => (
    <>
      {volumeFields([group])}
      {group === 'grip' ? (
        <>
          {varying.has('grip') ? null : weekPicker}
          <View style={styles.field}>
            <Stepper layout="row" label={t('generator.gripPercent', { number: week + firstWeek })} value={settings.gripPercent[week]} display={`${settings.gripPercent[week]} %`} step={5} min={LIMITS.gripPercent.min} max={LIMITS.gripPercent.max} onChange={(value) => patch({ gripPercent: replaced(settings.gripPercent, week, value) })} />
            <Label>{t('generator.gripPercentBody', { list: settings.gripPercent.slice(0, weeks).join(' ') })}</Label>
          </View>
        </>
      ) : (
        <ListGroup>
          <ListRow title={t('generator.effort')} subtitle={`${settings.groupEffort[group] ? styleTitle(settings.groupEffort[group]) : t('generator.likeBlock')} · ${effortText(effortOfGroup(settings, group), { group })}`} onPress={() => open({ page: 'effort', group })} />
        </ListGroup>
      )}
      <Stepper layout="row" label={t('generator.rest')} value={settings.rest[group]} step={15} min={LIMITS.rest.min} max={LIMITS.rest.max} editable onChange={(value) => setRest(group, value)} />
      <SectionTitle title={t(group === 'grip' ? 'generator.exercise' : 'generator.exercises')} />
      <ListGroup>
        {group === 'grip'
          ? <ListRow title={nameOf(settings.grip)} subtitle={t('generator.swap')} onPress={() => setPicking('grip')} />
          : ([0, 1, 2] as const).map((letter) => <ListRow key={letter} title={`${LETTERS[letter]} · ${nameOf(exercises[group][letter].exercise)}`} subtitle={exerciseLine({ group, letter })} onPress={() => open({ page: 'exercise', group, letter })} />)}
      </ListGroup>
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
        <View style={styles.field}>
          <Stepper layout="row" label={t('generator.extraSets')} value={own.sets} display={signed(own.sets)} min={LIMITS.sets.min} max={LIMITS.sets.max} onChange={(sets) => setSlot(target, { sets })} />
          <Label style={capped ? { color: palette.warning } : undefined}>{capped ? t('generator.capped', { max: settings.maxSets }) : t('generator.extraSetsBody')}</Label>
          {canRaise ? <ActionButton compact secondary label={t('generator.raise', { max: settings.maxSets + 1 })} onPress={() => patch({ maxSets: settings.maxSets + 1 })} /> : null}
        </View>
        <ListGroup>
          <ListRow title={t('generator.effort')} subtitle={`${own.effort ? styleTitle(own.effort) : t('generator.likeGroup', { group: groupLabel(group) })} · ${effortText(effortOfSlot(settings, group, letter), target)}`} onPress={() => open({ page: 'effort', group, letter })} />
        </ListGroup>
        <View style={styles.field}>
          <Stepper layout="row" label={t('generator.reserve')} value={own.reserve} display={signed(own.reserve)} min={LIMITS.reserve.min} max={LIMITS.reserve.max} onChange={(reserve) => setSlot(target, { reserve })} />
          <Label>{t('generator.reserveBody')}</Label>
        </View>
        <View style={styles.field}>
          <Stepper layout="row" label={t('generator.rest')} value={restOfSlot(settings, group, letter)} step={15} min={LIMITS.rest.min} max={LIMITS.rest.max} editable onChange={(rest) => setSlot(target, { rest: rest === settings.rest[group] ? null : rest })} />
          <Label>{own.rest === null ? t('generator.likeGroup', { group: groupLabel(group) }) : t('generator.onlyHere')}</Label>
        </View>
        <Stepper layout="row" label={t('generator.load')} value={own.loadKg ?? 0} display={formatNumber(own.loadKg ?? 0)} step={2.5} min={LIMITS.loadKg.min} max={LIMITS.loadKg.max} editable onChange={(value) => setSlot(target, { loadKg: value || null })} />
        <TextField label={t('generator.note')} hint={t('generator.loadBody')} value={setupNote(settings, group, letter, lang)} maxLength={300} multiline onChangeText={(note) => setSlot(target, { note })} />
        {starting ? (
          <View style={styles.field}>
            <Label>{t('generator.easier', { value: starting.easier[lang] })}</Label>
            <Label>{t('generator.harder', { value: starting.harder[lang] })}</Label>
          </View>
        ) : null}
        <ActionButton icon="swap-horizontal" secondary label={t('generator.swap')} onPress={() => setPicking(target)} />
        {changes(target).length > 0 || own.note !== null ? <ActionButton variant="ghost" label={t('generator.reset')} onPress={() => setSlot(target, { effort: null, reserve: 0, sets: 0, rest: null, loadKg: null, note: null })} /> : null}
      </>
    );
  };

  const durationPage = (
    <>
      <Body>{t('generator.durationBody')}</Body>
      <ListGroup>
        {LEVELS.map((level) => <ListRow key={level} title={t(`generator.levels.${level}.title`)} subtitle={t(`generator.levels.${level}.body`)} selected={levelOf(weeks) === level} onPress={() => { if (levelOf(weeks) !== level) patch({ weeks: LEVEL_WEEKS[level] }); }} />)}
      </ListGroup>
      <View style={styles.field}>
        <Stepper layout="row" label={t('generator.weeks')} value={weeks} min={LIMITS.weeks.min} max={LIMITS.weeks.max} onChange={(value) => patch({ weeks: value })} />
        <Label>{t(testWeek ? 'generator.weeksBody' : 'generator.weeksBodyNoTest', { total: weeks + firstWeek })}</Label>
      </View>
      <Label>{t('generator.durationRfem', { list: effortText(settings) })}</Label>
    </>
  );

  const structurePage = (
    <>
      <View style={styles.field}>
        <Stepper layout="row" label={t('generator.maxSets')} value={settings.maxSets} min={LIMITS.maxSets.min} max={LIMITS.maxSets.max} onChange={(maxSets) => patch({ maxSets })} />
        <Label>{t('generator.maxSetsBody')}</Label>
      </View>
      <SwitchRow title={t('generator.pairs')} subtitle={t(settings.pairs ? 'generator.pairsOn' : 'generator.pairsOff')} value={settings.pairs} onChange={(pairs) => patch({ pairs })} />
      <SectionTitle title={t(testWeek ? 'generator.edges' : 'generator.lastWeek')} />
      {testWeek ? <Stepper layout="row" label={t('generator.startReserve')} value={settings.startReserve} min={LIMITS.edge.min} max={LIMITS.edge.max} onChange={(startReserve) => patch({ startReserve })} /> : null}
      <Stepper layout="row" label={t('generator.easyReserve')} value={settings.easyReserve} min={LIMITS.edge.min} max={LIMITS.edge.max} onChange={(easyReserve) => patch({ easyReserve })} />
      <Stepper layout="row" label={t('generator.testRest')} value={settings.rest.test} step={15} min={LIMITS.rest.min} max={LIMITS.rest.max} editable onChange={(value) => setRest('test', value)} />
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
    return t(`generator.${page.page}`);
  };
  /** Whose RFEM it is, under the title. */
  const ownerOf = (page: Page) => (page.page !== 'effort' ? undefined : !page.group ? t('generator.block') : page.letter === undefined ? groupLabel(page.group) : nameOf(exercises[page.group][page.letter].exercise));
  const contentOf = (page: Page) => {
    switch (page.page) {
      case 'volume': return <><Body>{t('generator.volumeBody')}</Body>{volumeFields(VOLUME_GROUPS)}</>;
      case 'effort': return effortPage(page);
      case 'duration': return durationPage;
      case 'structure': return structurePage;
      case 'order': return orderPage;
      case 'group': return groupPage(page.group);
      case 'exercise': return exercisePage({ group: page.group, letter: page.letter });
    }
  };
  const before = pages[pages.length - 2];

  /** Every exercise the block sizes from a max, once. */
  const calibrated = new Map<string, CalibrateItem>();
  for (const group of GROUPS) {
    if (totals.every((total) => total.groups[group] === 0)) continue;
    exercises[group].forEach((item) => {
      if (calibrated.has(item.exercise)) return;
      calibrated.set(item.exercise, { reference: item.exercise, name: nameOf(item.exercise), metric: metricOf(item.exercise), section: groupLabel(group), loadKg: item.loadKg, warn: (value) => { const advice = maxAdvice(group, value); return advice ? t(advice === 'hard' ? 'generator.tooHard' : 'generator.tooEasy', { max: value }) : null; } });
    });
  }
  if (totals.some((total) => total.groups.grip > 0) && !calibrated.has(settings.grip)) calibrated.set(settings.grip, { reference: settings.grip, name: nameOf(settings.grip), metric: metricOf(settings.grip), section: groupLabel('grip'), loadKg: null });
  const items = [...calibrated.values()];
  const missing = items.filter((item) => !maxes.has(item.reference)).length;

  const groupLine = (group: VolumeGroup) => {
    const sets = t('generator.setsValue', { value: range(totals.map((total) => total.groups[group])) });
    if (group === 'grip') return `${sets} · ${nameOf(settings.grip)}`;
    const tuned = ([0, 1, 2] as const).filter((letter) => changes({ group, letter }).length > 0).length;
    return [
      sets,
      settings.groupEffort[group] ? `RFEM ${effortText(settings.groupEffort[group], { group })}` : null,
      exercises[group].map((item) => nameOf(item.exercise)).join(', '),
      tuned > 0 ? t('generator.tuned', { count: tuned }) : null,
    ].filter(Boolean).join(' · ');
  };

  return (
    <>
      <View style={styles.field}>
        <Label>{t('generator.days')}</Label>
        <SegmentedControl value={String(days)} onChange={(value) => patch({ days: Number(value) })} options={Array.from({ length: LIMITS.days.max - LIMITS.days.min + 1 }, (_, index) => ({ value: String(LIMITS.days.min + index), label: String(LIMITS.days.min + index) }))} />
      </View>

      <View style={styles.field}>
        <Label>{t('generator.maxes')}</Label>
        {started ? null : <SegmentedControl value={testWeek ? 'test' : 'enter'} onChange={(value) => patch({ testWeek: value === 'test' })} options={[{ value: 'test', label: t('generator.maxesTest') }, { value: 'enter', label: t('generator.maxesEnter') }]} />}
        {started || !testWeek ? null : <Label>{t('generator.maxesTestBody')}</Label>}
      </View>
      {started || !testWeek ? (
        <ListGroup>
          <ListRow title={t('generator.yourMaxes')} subtitle={missing > 0 ? t('generator.maxesMissing', { done: items.length - missing, total: items.length }) : t('generator.maxesDone')} onPress={() => setCalibrating(true)} />
        </ListGroup>
      ) : null}

      <SectionTitle title={t('generator.block')} />
      <ListGroup>
        <ListRow title={t('generator.duration')} subtitle={t('generator.durationValue', { weeks, level: t(`generator.levels.${levelOf(weeks)}.title`) })} onPress={() => open({ page: 'duration' })} />
        <ListRow title={t('generator.volume')} subtitle={VOLUME_GROUPS.map((group) => t('generator.groupValue', { group: groupLabel(group), value: range(totals.map((total) => total.groups[group])) })).join(' · ')} onPress={() => open({ page: 'volume' })} />
        <ListRow title={t('generator.effort')} subtitle={`${styleTitle(settings)} · ${effortText(settings)}`} onPress={() => open({ page: 'effort' })} />
        <ListRow title={t('generator.structure')} subtitle={t(settings.pairs ? 'generator.structureValue' : 'generator.structureValueApart', { max: settings.maxSets })} onPress={() => open({ page: 'structure' })} />
        <ListRow title={t('generator.order')} subtitle={t('generator.orderValue')} onPress={() => open({ page: 'order' })} />
      </ListGroup>

      <SectionTitle title={t('generator.byGroup')} />
      <Label>{t('generator.byGroupBody')}</Label>
      <ListGroup>
        {VOLUME_GROUPS.map((group) => <ListRow key={group} title={groupLabel(group)} subtitle={groupLine(group)} onPress={() => open({ page: 'group', group })} />)}
      </ListGroup>

      <Sheet visible={current !== undefined && picking === null} onClose={close} title={current ? titleOf(current) : ''} subtitle={current ? ownerOf(current) : undefined} contentKey={JSON.stringify(current)}>
        {current ? contentOf(current) : null}
        {before ? <ActionButton label={t('generator.backTo', { name: titleOf(before) })} onPress={back} /> : null}
      </Sheet>
      <CalibrateSheet visible={calibrating} items={items} maxes={maxes} onClose={(changes) => { setCalibrating(false); if (changes.size > 0) onMaxes(changes); }} />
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
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  outcome: { gap: spacing.xs },
  outcomeLine: { flexDirection: 'row', gap: spacing.md },
  outcomeWeek: { fontFamily: fonts.mono, fontSize: 13, lineHeight: 18 },
  outcomeSets: { flex: 1, fontFamily: fonts.monoSemibold, fontSize: 13, lineHeight: 18 },
  dayTitle: { fontFamily: fonts.display, fontSize: 20, lineHeight: 24, textTransform: 'uppercase' },
  placeName: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 20 },
});
