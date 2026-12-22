import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { ActionButton, Body, Label, ListGroup, ListRow, SectionTitle, SegmentedControl, Sheet, Stepper, SwitchRow, Text, TextField } from '../../../shared/components/ui';
import { useTheme } from '../../../shared/theme/ThemeProvider';
import { spacing } from '../../../shared/theme/tokens';
import { fonts } from '../../../shared/theme/typography';
import { useScaledStyles } from '../../../shared/theme/useScaledStyles';
import { formatNumber } from '../../../shared/utils/format';
import { ExercisePicker } from '../../exercises/ExercisePicker';
import {
  bringsExercise, groupOfPlace, GROUPS, LETTERS, LIMITS, maxAdvice, maxWeeklySets, PLACES, reserveOf, setupNote, startingFor, STYLE_RESERVE, STYLES,
  TRAINING_WEEKS, VOLUME_GROUPS, volumeAdvice, WEEKLY_RANGE, weekTotals, type Group, type KBogesSettings, type Letter, type Place, type Reserve, type Slot, type VolumeGroup,
} from './kboges';
import type { PanelProps } from './panels';

type Open = 'volume' | 'effort' | 'exercises' | 'order' | null;
type Editing = { group: Group; letter: Letter } | null;
type Picking = { group: Group; letter: Letter } | 'grip' | null;

const signed = (value: number) => (value > 0 ? `+${formatNumber(value)}` : value < 0 ? `−${formatNumber(-value)}` : '0');
const replaced = <T,>(list: readonly T[], index: number, value: T): T[] => list.map((item, position) => (position === index ? value : item));
const firstPlace = (group: Group): Place => (group === 'legs' ? 'legs' : group === 'push' ? 'push1' : 'pull1');
const sameEveryWeek = (weeks: readonly number[]) => weeks.every((value) => value === weeks[0]);

/** The settings of a K Boges block: four rows, each opening its own sheet. */
export function KBogesPanel({ settings, onChange, lang, library, maxes }: PanelProps<KBogesSettings>) {
  const styles = useScaledStyles(baseStyles);
  const { t } = useTranslation();
  const { palette } = useTheme();
  const [open, setOpen] = useState<Open>(null);
  const [editing, setEditing] = useState<Editing>(null);
  const [picking, setPicking] = useState<Picking>(null);
  const [week, setWeek] = useState(0);
  const [day, setDay] = useState(0);
  const [varying, setVarying] = useState(() => VOLUME_GROUPS.some((group) => !sameEveryWeek(settings.weeklySets[group])));

  const { days, rotation, exercises } = settings;
  const patch = (change: Partial<KBogesSettings>) => onChange({ ...settings, ...change });
  const nameOf = (reference: string) => library.get(reference)?.name ?? bringsExercise(reference)?.name ?? t('userProgram.exerciseMissing');
  const totals = Array.from({ length: TRAINING_WEEKS }, (_, index) => weekTotals(settings, index));
  const range = (values: readonly number[]) => { const [low, high] = [Math.min(...values), Math.max(...values)]; return low === high ? String(low) : `${low}–${high}`; };
  const groupLabel = (group: VolumeGroup) => t(`generator.groups.${group}`);
  const reserve = reserveOf(settings);
  const reserveText = ({ first, second }: Reserve) => (first.every((value, index) => value === second[index]) ? first.join(' ') : t('generator.reserveList', { first: first.join(' '), second: second.join(' ') }));

  const setDays = (value: '3' | '4') => {
    const next = value === '4' ? 4 : 3;
    // Fewer workouts hold fewer sets.
    patch({ days: next, weeklySets: Object.fromEntries(VOLUME_GROUPS.map((group) => [group, settings.weeklySets[group].map((sets) => Math.min(sets, maxWeeklySets(group, next)))])) as KBogesSettings['weeklySets'] });
    setDay((current) => Math.min(current, next - 1));
  };
  const setVolume = (group: VolumeGroup, sets: number) => patch({ weeklySets: { ...settings.weeklySets, [group]: varying ? replaced(settings.weeklySets[group], week, sets) : settings.weeklySets[group].map(() => sets) } });
  const setVary = (value: boolean) => {
    setVarying(value);
    if (!value) patch({ weeklySets: Object.fromEntries(VOLUME_GROUPS.map((group) => [group, settings.weeklySets[group].map(() => settings.weeklySets[group][0])])) as KBogesSettings['weeklySets'] });
  };
  const setSlot = (group: Group, letter: Letter, change: Partial<Slot>) => patch({ exercises: { ...exercises, [group]: replaced(exercises[group], letter, { ...exercises[group][letter], ...change }) as [Slot, Slot, Slot] } });
  const close = () => { setOpen(null); setEditing(null); };

  const weekPicker = (
    <SegmentedControl value={String(week)} onChange={(value) => setWeek(Number(value))} options={Array.from({ length: TRAINING_WEEKS }, (_, index) => ({ value: String(index), label: t('generator.week', { number: index + 2 }) }))} />
  );

  const slotLine = (group: Group, letter: Letter) => {
    const own = exercises[group][letter];
    const uses = totals.map((total) => total.slots[group][letter]);
    const max = maxes.get(own.exercise)?.value;
    const advice = max === undefined ? null : maxAdvice(group, max);
    return [
      uses.some((use) => use.sets > 0) ? t('generator.times', { times: range(uses.map((use) => use.times)), sets: range(uses.map((use) => use.sets)) }) : t('generator.unused'),
      own.reserve ? t('generator.tweakReserve', { value: signed(own.reserve) }) : null,
      own.sets ? t('generator.tweakSets', { count: Math.abs(own.sets), value: signed(own.sets) }) : null,
      own.loadKg ? t('userProgram.kgValue', { value: signed(own.loadKg) }) : null,
      advice ? t(advice === 'hard' ? 'generator.tooHard' : 'generator.tooEasy', { max }) : null,
    ].filter(Boolean).join(' · ');
  };

  const edited = editing ? exercises[editing.group][editing.letter] : null;
  const starting = editing && edited ? startingFor(settings, editing.group, editing.letter, library.get(edited.exercise)?.name) : null;

  return (
    <>
      <SegmentedControl<'3' | '4'> value={days === 4 ? '4' : '3'} onChange={setDays} options={[{ value: '3', label: t('generator.perWeek', { value: 3 }) }, { value: '4', label: t('generator.perWeek', { value: 4 }) }]} />
      <ListGroup>
        <ListRow title={t('generator.volume')} subtitle={VOLUME_GROUPS.map((group) => t('generator.groupValue', { group: groupLabel(group), value: range(totals.map((total) => total.groups[group])) })).join(' · ')} onPress={() => setOpen('volume')} />
        <ListRow title={t('generator.effort')} subtitle={`${t(`generator.styles.${settings.style}.title`)} · ${reserveText(reserve)}`} onPress={() => setOpen('effort')} />
        <ListRow title={t('generator.exercises')} subtitle={GROUPS.map((group) => nameOf(exercises[group][rotation[firstPlace(group)][0]].exercise)).join(', ')} value={String(GROUPS.length * LETTERS.length)} onPress={() => setOpen('exercises')} />
        <ListRow title={t('generator.order')} subtitle={GROUPS.map((group) => `${groupLabel(group)} ${rotation[firstPlace(group)].slice(0, days).map((letter) => LETTERS[letter]).join(' ')}`).join(' · ')} onPress={() => setOpen('order')} />
      </ListGroup>

      <Sheet visible={open === 'volume'} onClose={close} title={t('generator.volume')}>
        <Body>{t('generator.volumeBody')}</Body>
        <SwitchRow title={t('generator.vary')} subtitle={varying ? t('generator.varyBody') : undefined} value={varying} onChange={setVary} />
        {varying ? weekPicker : null}
        {VOLUME_GROUPS.map((group) => {
          const sets = settings.weeklySets[group][varying ? week : 0];
          const real = totals[varying ? week : 0].groups[group];
          const advice = group === 'grip' ? null : volumeAdvice(settings, group);
          return (
            <View key={group} style={styles.field}>
              <Stepper layout="row" label={groupLabel(group)} value={sets} min={0} max={maxWeeklySets(group, days)} onChange={(value) => setVolume(group, value)} />
              <Label style={advice === 'high' ? { color: palette.warning } : undefined}>{[advice ? t(`generator.advice.${advice}`, WEEKLY_RANGE) : t('generator.gripBody'), real !== sets ? t('generator.real', { value: real }) : null].filter(Boolean).join(' · ')}</Label>
            </View>
          );
        })}
      </Sheet>

      <Sheet visible={open === 'effort'} onClose={close} title={t('generator.effort')}>
        <Body>{t('generator.effortBody')}</Body>
        <ListGroup>
          {STYLES.map((style) => (
            <ListRow
              key={style}
              title={t(`generator.styles.${style}.title`)}
              subtitle={`${t(`generator.styles.${style}.body`)}\n${reserveText(style === 'custom' ? settings.custom : STYLE_RESERVE[style])}`}
              selected={settings.style === style}
              onPress={() => patch({ style })}
            />
          ))}
        </ListGroup>
        {weekPicker}
        {settings.style === 'custom' ? (['first', 'second'] as const).map((turn) => (
          <Stepper key={turn} layout="row" label={t(`generator.${turn}`)} value={settings.custom[turn][week]} min={LIMITS.custom.min} max={LIMITS.custom.max} onChange={(value) => patch({ custom: { ...settings.custom, [turn]: replaced(settings.custom[turn], week, value) } })} />
        )) : null}
        <Stepper layout="row" label={t('generator.gripPercent')} value={settings.gripPercent[week]} display={`${settings.gripPercent[week]} %`} step={5} min={LIMITS.gripPercent.min} max={LIMITS.gripPercent.max} onChange={(value) => patch({ gripPercent: replaced(settings.gripPercent, week, value) })} />
        <SectionTitle title={t('generator.edges')} />
        <Stepper layout="row" label={t('generator.startReserve')} value={settings.startReserve} min={LIMITS.edge.min} max={LIMITS.edge.max} onChange={(startReserve) => patch({ startReserve })} />
        <Stepper layout="row" label={t('generator.easyReserve')} value={settings.easyReserve} min={LIMITS.edge.min} max={LIMITS.edge.max} onChange={(easyReserve) => patch({ easyReserve })} />
      </Sheet>

      <Sheet visible={open === 'exercises' && picking === null} onClose={close} title={edited ? nameOf(edited.exercise) : t('generator.exercises')}>
        {editing && edited ? (
          <>
            <ActionButton icon="swap-horizontal" secondary label={t('generator.swap')} onPress={() => setPicking(editing)} />
            {starting ? (
              <View style={styles.hints}>
                <Label>{t('generator.easier', { value: starting.easier[lang] })}</Label>
                <Label>{t('generator.harder', { value: starting.harder[lang] })}</Label>
              </View>
            ) : null}
            <Stepper layout="row" label={t('generator.reserve')} value={edited.reserve} display={signed(edited.reserve)} min={LIMITS.reserve.min} max={LIMITS.reserve.max} onChange={(value) => setSlot(editing.group, editing.letter, { reserve: value })} />
            <Stepper layout="row" label={t('generator.extraSets')} value={edited.sets} display={signed(edited.sets)} min={LIMITS.sets.min} max={LIMITS.sets.max} onChange={(value) => setSlot(editing.group, editing.letter, { sets: value })} />
            <Stepper layout="row" label={t('generator.load')} value={edited.loadKg ?? 0} display={formatNumber(edited.loadKg ?? 0)} step={2.5} min={LIMITS.loadKg.min} max={LIMITS.loadKg.max} editable onChange={(value) => setSlot(editing.group, editing.letter, { loadKg: value || null })} />
            <TextField label={t('generator.note')} hint={t('generator.loadBody')} value={setupNote(settings, editing.group, editing.letter, lang)} maxLength={300} multiline onChangeText={(note) => setSlot(editing.group, editing.letter, { note })} />
            <ActionButton label={t('generator.back')} onPress={() => setEditing(null)} />
          </>
        ) : (
          <>
            <Body>{t('generator.exercisesBody')}</Body>
            {GROUPS.map((group) => (
              <View key={group} style={styles.field}>
                <Label style={{ color: palette.text }}>{groupLabel(group)}</Label>
                <ListGroup>
                  {([0, 1, 2] as const).map((letter) => <ListRow key={letter} title={`${LETTERS[letter]} · ${nameOf(exercises[group][letter].exercise)}`} subtitle={slotLine(group, letter)} onPress={() => setEditing({ group, letter })} />)}
                </ListGroup>
              </View>
            ))}
            <View style={styles.field}>
              <Label style={{ color: palette.text }}>{groupLabel('grip')}</Label>
              <ListGroup><ListRow title={nameOf(settings.grip)} onPress={() => setPicking('grip')} /></ListGroup>
            </View>
          </>
        )}
      </Sheet>
      <ExercisePicker
        visible={picking !== null}
        title={t('generator.swapTitle')}
        subtitle={picking && picking !== 'grip' ? nameOf(exercises[picking.group][picking.letter].exercise) : undefined}
        initialCategory={picking === 'grip' ? 'pull' : picking?.group ?? null}
        include={(choice) => (picking === 'grip' ? choice.metric === 'time' || choice.metric === 'time_load' : choice.metric !== 'distance')}
        onChoose={(choice) => {
          if (picking === 'grip') patch({ grip: choice.id });
          // Load, note and reserve belonged to the exercise that leaves.
          else if (picking) setSlot(picking.group, picking.letter, { exercise: choice.id, reserve: 0, loadKg: null, note: null });
          setPicking(null);
        }}
        onClose={() => setPicking(null)}
      />

      <Sheet visible={open === 'order'} onClose={close} title={t('generator.order')}>
        <Body>{t('generator.orderBody')}</Body>
        <SegmentedControl value={String(day)} onChange={(value) => setDay(Number(value))} options={Array.from({ length: days }, (_, index) => ({ value: String(index), label: String(index + 1) }))} />
        <Text style={[styles.dayTitle, { color: palette.text }]}>{t('generator.day', { number: day + 1 })}</Text>
        {PLACES.map((place) => {
          const group = groupOfPlace(place);
          const letter = rotation[place][day];
          const twice = (place === 'push2' && rotation.push1[day] === letter) || (place === 'pull2' && rotation.pull1[day] === letter);
          return (
            <View key={place} style={styles.field}>
              <Label>{t(`generator.places.${place}`)}</Label>
              <Text style={[styles.placeName, { color: palette.text }]}>{nameOf(exercises[group][letter].exercise)}</Text>
              <SegmentedControl value={LETTERS[letter]} onChange={(value) => patch({ rotation: { ...rotation, [place]: replaced(rotation[place], day, LETTERS.indexOf(value) as Letter) } })} options={LETTERS.map((value) => ({ value, label: value }))} />
              {twice ? <Label style={{ color: palette.warning }}>{t('generator.twice')}</Label> : null}
            </View>
          );
        })}
      </Sheet>
    </>
  );
}

const baseStyles = StyleSheet.create({
  field: { gap: spacing.xs },
  hints: { gap: spacing.xs },
  dayTitle: { fontFamily: fonts.display, fontSize: 20, lineHeight: 24, textTransform: 'uppercase' },
  placeName: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 20 },
});
