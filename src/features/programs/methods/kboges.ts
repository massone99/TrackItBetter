import type { ImportFileInput } from '../../data/importJson';
import { isLoadMetric } from '../../../domain/userProgram';
import { formatNumber } from '../../../shared/utils/format';
import { METHOD_AUTHOR } from '../guided';
import type { Lang, MetricOf, ProgramMethod, Text2 } from './types';

/**
 * A seven-week block after the calisthenics method of Kyle Boggeman (K Boges): a week that finds the maxes, five
 * training weeks closing in on them, an easy week with a new test. Three push, pull and leg exercises (A, B, C) rotate
 * through the workouts; every number is the person's max minus a reserve.
 */
export const TRAINING_WEEKS = 5;
export const MAX_SETS_PER_WORKOUT = 4;
/** Weekly hard sets per muscle group the method aims for. */
export const WEEKLY_RANGE = { min: 10, max: 20 } as const;

export const GROUPS = ['push', 'pull', 'legs'] as const;
export type Group = (typeof GROUPS)[number];
export type VolumeGroup = Group | 'grip';
export const VOLUME_GROUPS: readonly VolumeGroup[] = [...GROUPS, 'grip'];
export const LETTERS = ['A', 'B', 'C'] as const;
export type Letter = 0 | 1 | 2;
/** Places in a workout, in the order they are done. */
export const PLACES = ['push1', 'pull1', 'push2', 'pull2', 'legs'] as const;
export type Place = (typeof PLACES)[number];
export const groupOfPlace = (place: Place): Group => (place === 'legs' ? 'legs' : place.startsWith('push') ? 'push' : 'pull');

export const STYLES = ['careful', 'balanced', 'hard', 'linear', 'custom'] as const;
export type Style = (typeof STYLES)[number];
/** Reps kept in reserve, week by week: `first` for the exercises done fresh and legs, `second` for the later ones. */
export interface Reserve { first: number[]; second: number[] }
export const STYLE_RESERVE: Record<Exclude<Style, 'custom'>, Reserve> = {
  careful: { first: [4, 3, 3, 3, 2], second: [5, 5, 4, 4, 4] },
  balanced: { first: [3, 3, 2, 2, 1], second: [4, 4, 4, 3, 3] },
  hard: { first: [2, 2, 1, 1, 1], second: [3, 3, 3, 2, 2] },
  linear: { first: [5, 4, 3, 2, 1], second: [5, 4, 3, 2, 1] },
};

export interface Slot {
  /** Id of an exercise of the library, or the key of a movement the method brings. */
  exercise: string;
  /** Reps added to (or taken from) the reserve of the week. */
  reserve: number;
  /** Sets added every time the exercise comes up. */
  sets: number;
  loadKg: number | null;
  /** How to set it up. Null leaves the method's own words, an empty text none. */
  note: string | null;
}

export interface KBogesSettings {
  days: 3 | 4;
  /** Sets of each group in each training week. */
  weeklySets: Record<VolumeGroup, number[]>;
  style: Style;
  custom: Reserve;
  /** Share of the longest hang, week by week. */
  gripPercent: number[];
  /** Reps in reserve in the first and in the last week. */
  startReserve: number;
  easyReserve: number;
  exercises: Record<Group, [Slot, Slot, Slot]>;
  grip: string;
  /** Which exercise goes where, for up to four workouts. */
  rotation: Record<Place, Letter[]>;
}

type NewExercise = NonNullable<ImportFileInput['exercises']>[number];
const CUSTOM: Record<string, NewExercise> = {
  'v-push-up': { key: 'v-push-up', name: 'V Push-up', metric: 'reps', category: 'push', cues: ['Hips high and hands near the feet, so the body makes a V; lower the head in front of the hands.'] },
  'tuck-front-pull-up': { key: 'tuck-front-pull-up', name: 'Tuck Front Pull-up', metric: 'reps', category: 'pull', equipment: ['pull-up-bar'], cues: ['Knees tucked, back parallel to the floor; pull without letting the hips drop.'] },
  'bulgarian-split-squat': { key: 'bulgarian-split-squat', name: 'Bulgarian Split Squat', metric: 'reps', category: 'legs', unilateral: true, cues: ['Rear foot on a bench or in a ring; the front leg does the work.'] },
  'heels-raised-squat': { key: 'heels-raised-squat', name: 'Heels-raised Full Squat', metric: 'reps', category: 'legs', cues: ['Heels on a wedge, chest up, all the way down.'] },
};

/** The exercises it starts with: how to set each one up, and how to make it easier or harder. */
export const STARTING: Record<Group, [Starting, Starting, Starting]> = {
  push: [
    { exercise: 'ring-dip', note: { en: '1 s pause at the bottom.', it: 'Fermo di 1 s in basso.' }, easier: { en: 'foot assist, no pause', it: 'aiuto con i piedi, senza fermo' }, harder: { en: 'longer pause, more forward lean, load', it: 'fermo più lungo, più inclinazione in avanti, carico' } },
    { exercise: 'v-push-up', easier: { en: 'pike with feet raised', it: 'pike con piedi rialzati' }, harder: { en: 'hands closer to the feet, slower lowering', it: 'mani più vicine ai piedi, discesa più lenta' } },
    { exercise: 'pike-push-up', easier: { en: 'hands raised, hips lower', it: 'mani rialzate, bacino più basso' }, harder: { en: 'feet raised, deeper on blocks', it: 'piedi rialzati, più profondo sui blocchi' } },
  ],
  pull: [
    { exercise: 'pull-up', easier: { en: 'foot assist', it: 'aiuto con i piedi' }, harder: { en: '1 s pause at top and bottom, load', it: 'fermo di 1 s in alto e in basso, carico' } },
    { exercise: 'tuck-front-pull-up', easier: { en: 'tighter tuck, or ring rows', it: 'raccolta più stretta, o rematori agli anelli' }, harder: { en: 'open the tuck, 1 s hold at the top', it: 'apri la raccolta, 1 s fermo in alto' } },
    { exercise: 'chin-up', easier: { en: 'foot assist', it: 'aiuto con i piedi' }, harder: { en: 'slow lowering, 1 s hold at the top, load', it: 'discesa lenta, 1 s fermo in alto, carico' } },
  ],
  legs: [
    { exercise: 'bulgarian-split-squat', easier: { en: 'hold on for balance', it: 'tieniti per l’equilibrio' }, harder: { en: 'rear foot in a ring, deeper, load', it: 'piede dietro in un anello, più profondo, carico' } },
    { exercise: 'heels-raised-squat', easier: { en: 'squat to a box', it: 'squat su un box' }, harder: { en: 'slower lowering, pause at the bottom, load', it: 'discesa più lenta, fermo in basso, carico' } },
    { exercise: 'single-leg-glute-bridge', easier: { en: 'two legs up, one down', it: 'sali con due gambe, scendi con una' }, harder: { en: 'foot raised, 2 s hold at the top', it: 'piede rialzato, 2 s fermo in alto' } },
  ],
};
interface Starting { exercise: string; note?: Text2; easier: Text2; harder: Text2 }

/** The name and measure of a movement the method brings, before it is in the library. */
export const bringsExercise = (reference: string): { name: string; metric: string } | undefined => CUSTOM[reference];

const all = (value: number) => Array.from({ length: TRAINING_WEEKS }, () => value);
const slot = (exercise: string): Slot => ({ exercise, reserve: 0, sets: 0, loadKg: null, note: null });
const defaults = (): KBogesSettings => ({
  days: 3,
  weeklySets: { push: all(18), pull: all(18), legs: all(9), grip: all(9) },
  style: 'balanced',
  custom: { first: [...STYLE_RESERVE.balanced.first], second: [...STYLE_RESERVE.balanced.second] },
  gripPercent: [70, 70, 75, 75, 80],
  startReserve: 4,
  easyReserve: 5,
  exercises: {
    push: [slot(STARTING.push[0].exercise), slot(STARTING.push[1].exercise), slot(STARTING.push[2].exercise)],
    pull: [slot(STARTING.pull[0].exercise), slot(STARTING.pull[1].exercise), slot(STARTING.pull[2].exercise)],
    legs: [slot(STARTING.legs[0].exercise), slot(STARTING.legs[1].exercise), slot(STARTING.legs[2].exercise)],
  },
  grip: 'dead-hang',
  rotation: { push1: [0, 1, 0, 2], pull1: [1, 0, 1, 0], push2: [2, 0, 2, 1], pull2: [0, 2, 2, 2], legs: [0, 1, 2, 0] },
});

export const LIMITS = { reserve: { min: -2, max: 3 }, sets: { min: -2, max: 2 }, loadKg: { min: 0, max: 200 }, edge: { min: 1, max: 8 }, custom: { min: 1, max: 6 }, gripPercent: { min: 50, max: 95 } } as const;
/** Most weekly sets that still fit the workouts. */
export const maxWeeklySets = (group: VolumeGroup, days: number): number => days * MAX_SETS_PER_WORKOUT * (group === 'push' || group === 'pull' ? 2 : 1);

const whole = (value: unknown, min: number, max: number, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback);
const weeksOf = (value: unknown, min: number, max: number, fallback: readonly number[]) => fallback.map((base, index) => whole(Array.isArray(value) ? value[index] : undefined, min, max, base));
const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object';

function parseSlot(value: unknown, base: Slot): Slot {
  if (!isObject(value)) return base;
  return {
    exercise: typeof value.exercise === 'string' && value.exercise ? value.exercise : base.exercise,
    reserve: whole(value.reserve, LIMITS.reserve.min, LIMITS.reserve.max, 0),
    sets: whole(value.sets, LIMITS.sets.min, LIMITS.sets.max, 0),
    loadKg: typeof value.loadKg === 'number' && Number.isFinite(value.loadKg) && value.loadKg > 0 ? Math.min(LIMITS.loadKg.max, value.loadKg) : null,
    note: typeof value.note === 'string' ? value.note.slice(0, 300) : null,
  };
}

function parse(value: unknown): KBogesSettings {
  const base = defaults();
  if (!isObject(value)) return base;
  const days = value.days === 4 ? 4 : 3;
  const part = (key: string) => (isObject(value[key]) ? value[key] : {});
  const [sets, custom, exercises, rotation] = ['weeklySets', 'custom', 'exercises', 'rotation'].map(part);
  const { min, max } = LIMITS.custom;
  return {
    days,
    weeklySets: Object.fromEntries(VOLUME_GROUPS.map((group) => [group, weeksOf(sets[group], 0, maxWeeklySets(group, days), base.weeklySets[group])])) as KBogesSettings['weeklySets'],
    style: STYLES.includes(value.style as Style) ? value.style as Style : base.style,
    custom: { first: weeksOf(custom.first, min, max, base.custom.first), second: weeksOf(custom.second, min, max, base.custom.second) },
    gripPercent: weeksOf(value.gripPercent, LIMITS.gripPercent.min, LIMITS.gripPercent.max, base.gripPercent),
    startReserve: whole(value.startReserve, LIMITS.edge.min, LIMITS.edge.max, base.startReserve),
    easyReserve: whole(value.easyReserve, LIMITS.edge.min, LIMITS.edge.max, base.easyReserve),
    exercises: Object.fromEntries(GROUPS.map((group) => [group, base.exercises[group].map((item, index) => parseSlot(Array.isArray(exercises[group]) ? (exercises[group] as unknown[])[index] : null, item))])) as KBogesSettings['exercises'],
    grip: typeof value.grip === 'string' && value.grip ? value.grip : base.grip,
    rotation: Object.fromEntries(PLACES.map((place) => [place, base.rotation[place].map((letter, index) => whole(Array.isArray(rotation[place]) ? (rotation[place] as unknown[])[index] : undefined, 0, 2, letter))])) as KBogesSettings['rotation'],
  };
}

export const reserveOf = (settings: KBogesSettings): Reserve => (settings.style === 'custom' ? settings.custom : STYLE_RESERVE[settings.style]);

export interface PlannedPlace { place: Place; letter: Letter; slot: Slot; sets: number; reserve: number }

/**
 * One training week as it will be trained. The weekly sets are shared out evenly; the ones left over go to the first
 * places, day by day. Each exercise then adds its own sets (four in a workout at most) and reserve (one rep at least).
 */
export function planWeek(settings: KBogesSettings, week: number): { places: PlannedPlace[]; hangs: number }[] {
  const { days } = settings;
  const share = (total: number, shares: number, position: number) => Math.floor(total / shares) + (position < total % shares ? 1 : 0);
  const reserve = reserveOf(settings);
  return Array.from({ length: days }, (_, day) => ({
    places: PLACES.map((place): PlannedPlace => {
      const group = groupOfPlace(place);
      const letter = settings.rotation[place][day];
      const own = settings.exercises[group][letter];
      const second = place === 'push2' || place === 'pull2';
      const planned = share(settings.weeklySets[group][week], group === 'legs' ? days : days * 2, day + (second ? days : 0));
      return {
        place, letter, slot: own,
        sets: planned === 0 ? 0 : Math.min(MAX_SETS_PER_WORKOUT, Math.max(0, planned + own.sets)),
        reserve: Math.max(1, (second ? reserve.second : reserve.first)[week] + own.reserve),
      };
    }),
    hangs: share(settings.weeklySets.grip[week], days, day),
  }));
}

/** Sets a week of each group once the exercises' own changes are in, and of each exercise. */
export function weekTotals(settings: KBogesSettings, week: number): { groups: Record<VolumeGroup, number>; slots: Record<Group, { sets: number; times: number }[]> } {
  const groups: Record<VolumeGroup, number> = { push: 0, pull: 0, legs: 0, grip: 0 };
  const slots = Object.fromEntries(GROUPS.map((group) => [group, LETTERS.map(() => ({ sets: 0, times: 0 }))])) as Record<Group, { sets: number; times: number }[]>;
  for (const day of planWeek(settings, week)) {
    groups.grip += day.hangs;
    for (const { place, letter, sets } of day.places) {
      const group = groupOfPlace(place);
      groups[group] += sets;
      slots[group][letter].sets += sets;
      if (sets > 0) slots[group][letter].times += 1;
    }
  }
  return { groups, slots };
}

export type VolumeAdvice = 'none' | 'low' | 'inside' | 'high';
export function volumeAdvice(settings: KBogesSettings, group: Group): VolumeAdvice {
  const totals = Array.from({ length: TRAINING_WEEKS }, (_, week) => weekTotals(settings, week).groups[group]);
  if (totals.every((value) => value === 0)) return 'none';
  return Math.max(...totals) > WEEKLY_RANGE.max ? 'high' : Math.min(...totals) < WEEKLY_RANGE.min ? 'low' : 'inside';
}

/** Whether a max says the exercise is too hard (few useful reps under it) or too easy. */
export function maxAdvice(group: Group, max: number): 'hard' | 'easy' | null {
  if (max < 8) return 'hard';
  return max > (group === 'legs' ? 30 : 20) ? 'easy' : null;
}

function size(settings: KBogesSettings): { minutes: number; perWeek: number } {
  const { groups } = weekTotals(settings, 0);
  // Warm-up, three minutes for a set of push or pull with its rest, four for legs, three for a hang.
  const minutes = 12 + (3 * (groups.push + groups.pull) + 4 * groups.legs + 3 * groups.grip) / settings.days;
  return { minutes: Math.round(minutes / 5) * 5, perWeek: settings.days };
}

const words = {
  week: { en: 'Week', it: 'Settimana' }, shortWeek: { en: 'W', it: 'S' }, day: { en: 'Day', it: 'Giorno' },
  maxes: { en: 'maxes', it: 'massimali' }, easy: { en: 'easy', it: 'facile' }, retest: { en: 'new maxes', it: 'nuovi massimali' },
  name: { en: 'K Boges block', it: 'Blocco K Boges' },
  startNote: {
    en: 'Warm up for 5 minutes, then do 1–2 very easy sets of the exercises you test. Rest 3–5 minutes between max sets.',
    it: 'Scaldati 5 minuti, poi 1–2 serie molto facili degli esercizi da testare. Recupera 3–5 minuti tra le serie massimali.',
  },
  workNote: { en: 'Push and pull take turns, 90 s apart. If you miss a target, keep the plan and write what you did.', it: 'Spinta e trazione si alternano, a 90 s l’una dall’altra. Se manchi un obiettivo, tieni il piano e scrivi quello che hai fatto.' },
  easyNote: { en: 'Leave fresh: this workout is for recovering.', it: 'Finisci fresco: questo allenamento serve a recuperare.' },
  retestNote: { en: 'Same setup and load as in week 1. Rest 3–5 minutes between exercises.', it: 'Stessa esecuzione e stesso carico della settimana 1. Recupera 3–5 minuti tra gli esercizi.' },
} satisfies Record<string, Text2>;
const byFeel = (reps: number, lang: Lang) => (lang === 'it' ? `A sensazione: fermati circa ${reps} ripetizioni prima del cedimento.` : `By feel: stop about ${reps} reps before failure.`);

const PAIR_REST = 90;
const TEST_REST = 180;
const LEGS_REST = 150;
const GRIP_REST = 120;

type ProgramInput = NonNullable<ImportFileInput['programs']>[number];
type SessionInput = ProgramInput['sessions'][number];
type ExerciseInput = SessionInput['exercises'][number];

/** The setup words of a slot: the person's own, else the method's while it still holds the exercise it came with. */
export function setupNote(settings: KBogesSettings, group: Group, letter: Letter, lang: Lang): string {
  const own = settings.exercises[group][letter];
  return own.note ?? startingFor(settings, group, letter)?.note?.[lang] ?? '';
}

/** The starting exercise of a slot, unless another one took its place; `name` recognises it once it is in the library. */
export function startingFor(settings: KBogesSettings, group: Group, letter: Letter, name?: string): Starting | null {
  const base = STARTING[group][letter];
  const { exercise } = settings.exercises[group][letter];
  return exercise === base.exercise || (name !== undefined && CUSTOM[base.exercise]?.name === name) ? base : null;
}

function file(settings: KBogesSettings, lang: Lang, metricOf: MetricOf): ImportFileInput | null {
  const trains = (group: VolumeGroup) => settings.weeklySets[group].some((sets) => sets > 0);
  const metric = (reference: string) => CUSTOM[reference]?.metric ?? metricOf(reference);
  const at = (group: Group, letter: Letter): ExerciseInput => {
    const { exercise, loadKg } = settings.exercises[group][letter];
    const loadable = isLoadMetric(metric(exercise));
    const note = [loadKg && !loadable ? `+${formatNumber(loadKg)} kg` : null, setupNote(settings, group, letter, lang).trim() || null].filter(Boolean).join(' · ');
    return { exercise, ...(note ? { note } : {}), ...(loadKg && loadable ? { loadKg } : {}) };
  };
  const { startReserve, easyReserve } = settings;
  const restOf = (group: Group, rest: number) => (group === 'legs' ? LEGS_REST : rest);
  /** A max set, then two sets sized from it. */
  const tested = (group: Group, letter: Letter, superset?: string): ExerciseInput => ({ ...at(group, letter), fromMax: { short: startReserve }, perSet: [{ test: true }, { value: startReserve }, { value: startReserve }], restSeconds: TEST_REST, superset });
  const known = (group: Group, letter: Letter, superset?: string): ExerciseInput => ({ ...at(group, letter), sets: 2, fromMax: { short: startReserve }, restSeconds: PAIR_REST, superset });
  const felt = (group: Group, letter: Letter, superset?: string): ExerciseInput => {
    const base = at(group, letter);
    return { ...base, sets: 2, rpe: Math.max(5, 10 - startReserve), note: [byFeel(startReserve, lang), base.note].filter(Boolean).join(' '), restSeconds: PAIR_REST, superset };
  };
  type Row = [Group | 'grip', ExerciseInput];
  const kept = (rows: Row[]) => rows.filter(([group]) => trains(group)).map(([, exercise]) => exercise);

  const weekName = (number: number) => `${words.week[lang]} ${number}`;
  const lastWeek = TRAINING_WEEKS + 2;
  const groups = [`${weekName(1)} · ${words.maxes[lang]}`, ...Array.from({ length: TRAINING_WEEKS }, (_, index) => weekName(index + 2)), `${weekName(lastWeek)} · ${words.easy[lang]}`];
  const sessions: SessionInput[] = [];
  const add = (week: number, day: number, notes: string, exercises: ExerciseInput[]) => {
    if (exercises.length > 0) sessions.push({ name: `${words.shortWeek[lang]}${week} · ${words.day[lang]} ${day}`, group: groups[week - 1], notes, exercises });
  };

  const start: Row[][] = [
    [['push', tested('push', 0, 'a')], ['pull', tested('pull', 0, 'a')], ['push', felt('push', 2, 'b')], ['pull', felt('pull', 2, 'b')], ['legs', tested('legs', 0)]],
    [['push', tested('push', 1, 'a')], ['pull', tested('pull', 1, 'a')], ['push', known('push', 0, 'b')], ['pull', known('pull', 0, 'b')], ['legs', tested('legs', 1)], ['grip', { exercise: settings.grip, sets: 1, fromMax: 'max' }]],
    [['push', tested('push', 2, 'a')], ['pull', tested('pull', 2, 'a')], ['push', known('push', 1, 'b')], ['pull', known('pull', 1, 'b')], ['legs', tested('legs', 2)]],
  ];
  start.forEach((rows, day) => add(1, day + 1, words.startNote[lang], kept(rows)));

  for (let week = 0; week < TRAINING_WEEKS; week += 1) {
    planWeek(settings, week).forEach(({ places, hangs }, day) => {
      const exercises = places.filter(({ sets }) => sets > 0).map(({ place, letter, sets, reserve }): ExerciseInput => {
        const group = groupOfPlace(place);
        return { ...at(group, letter), sets, fromMax: { short: Math.min(10, reserve) }, restSeconds: restOf(group, PAIR_REST), ...(group === 'legs' ? {} : { superset: place.endsWith('1') ? 'a' : 'b' }) };
      });
      if (hangs > 0) exercises.push({ exercise: settings.grip, sets: hangs, fromMax: { percent: settings.gripPercent[week] }, restSeconds: GRIP_REST });
      add(week + 2, day + 1, words.workNote[lang], exercises);
    });
  }

  // The last week: only the first exercises and half the legs, then every max again (over two workouts when there are four).
  const last = planWeek(settings, TRAINING_WEEKS - 1);
  last.slice(0, 2).forEach(({ places }, day) => add(lastWeek, day + 1, words.easyNote[lang], places
    .filter(({ place, sets }) => sets > 0 && place !== 'push2' && place !== 'pull2')
    .map(({ place, letter, sets }): ExerciseInput => {
      const group = groupOfPlace(place);
      return { ...at(group, letter), sets: group === 'legs' ? Math.ceil(sets / 2) : sets, fromMax: { short: easyReserve }, restSeconds: restOf(group, PAIR_REST), ...(group === 'legs' ? {} : { superset: 'a' }) };
    })));
  const retests = kept([
    ...([0, 1, 2] as const).flatMap((letter): Row[] => GROUPS.map((group) => [group, { ...at(group, letter), sets: 1, fromMax: 'max', restSeconds: TEST_REST }])),
    ['grip', { exercise: settings.grip, sets: 1, fromMax: 'max' }],
  ]);
  const half = settings.days === 4 ? Math.ceil(retests.length / 2) : retests.length;
  add(lastWeek, 3, words.retestNote[lang], retests.slice(0, half));
  add(lastWeek, 4, words.retestNote[lang], retests.slice(half));

  if (sessions.length === 0) return null;
  const used = new Set(sessions.flatMap((session) => session.exercises.map((exercise) => exercise.exercise)));
  return {
    format: 'trackitbetter-import',
    version: 1,
    exercises: Object.values(CUSTOM).filter((exercise) => used.has(exercise.key)),
    programs: [{
      name: words.name[lang], author: METHOD_AUTHOR, category: 'Calisthenics', discipline: 'strength', layout: 'weeks',
      groups: groups.filter((group) => sessions.some((session) => session.group === group)).map((name) => ({ name })),
      sessions,
    }],
  };
}

export const kbogesMethod: ProgramMethod<KBogesSettings> = {
  id: 'kboges-block',
  author: METHOD_AUTHOR,
  name: { en: 'Your K Boges block', it: 'Il tuo blocco K Boges' },
  summary: { en: 'Seven weeks: find your maxes, train below them, test again.', it: 'Sette settimane: trova i massimali, allenati sotto, ritesta.' },
  help: [
    { label: { en: 'One thing at a time', it: 'Una cosa alla volta' }, body: { en: 'Keep changes small, best between one block and the next. Otherwise you cannot tell what helped.', it: 'Cambia poco, meglio tra un blocco e l’altro. Altrimenti non capisci cosa ha funzionato.' } },
    { label: { en: 'Missed reps, two workouts in a row', it: 'Ripetizioni mancate, due allenamenti di fila' }, body: { en: 'Take 3 weekly sets off that muscle group and stay there until the block ends.', it: 'Togli 3 serie a settimana a quel gruppo e resta lì fino a fine blocco.' } },
    { label: { en: 'Bad sleep, stress, always tired', it: 'Poco sonno, stress, sempre stanco' }, body: { en: 'Choose the Careful effort. If it lasts, lower push and pull to 14–15 sets.', it: 'Scegli lo sforzo Prudente. Se dura, porta spinta e trazione a 14–15 serie.' } },
    { label: { en: 'Everything feels easy', it: 'Sembra tutto facile' }, body: { en: 'Change nothing now. If you recovered well, add 1–3 weekly sets or a harder effort in the next block.', it: 'Per ora non cambiare nulla. Se hai recuperato bene, aggiungi 1–3 serie a settimana o più sforzo nel prossimo blocco.' } },
    { label: { en: 'One exercise is too hard or too easy', it: 'Un esercizio è troppo duro o facile' }, body: { en: 'Change its reserve by one rep. With a max under 8 or over 20 (legs 30), take the easier or harder version and test again.', it: 'Cambia la sua riserva di una ripetizione. Con un massimale sotto 8 o sopra 20 (gambe 30), passa alla versione più facile o più dura e ritesta.' } },
    { label: { en: 'Elbows ache', it: 'Gomiti doloranti' }, body: { en: 'Set grip to 0, then replace chin-ups in the second place, for example with ring rows.', it: 'Porta la presa a 0, poi sostituisci le trazioni supine al secondo posto, per esempio con rematori agli anelli.' } },
    { label: { en: 'Shoulders or breastbone ache', it: 'Spalle o sterno doloranti' }, body: { en: 'Give dips fewer places, or swap them for ring push-ups.', it: 'Dai meno posti ai dip, o sostituiscili con piegamenti agli anelli.' } },
    { label: { en: 'Workouts are too long', it: 'Allenamenti troppo lunghi' }, body: { en: 'Choose 4 workouts a week: the weekly sets stay the same.', it: 'Scegli 4 allenamenti a settimana: le serie settimanali restano uguali.' } },
    { label: { en: 'No progress after two blocks', it: 'Nessun progresso dopo due blocchi' }, body: { en: 'Change one thing: sets, effort or one exercise. If your weight is not going up, look at food first.', it: 'Cambia una cosa: serie, sforzo o un esercizio. Se il peso non sale, guarda prima il cibo.' } },
  ],
  parse,
  file,
  withExercises: (settings, idOf) => ({
    ...settings,
    grip: idOf(settings.grip),
    exercises: Object.fromEntries(GROUPS.map((group) => [group, settings.exercises[group].map((item) => ({ ...item, exercise: idOf(item.exercise) }))])) as KBogesSettings['exercises'],
  }),
  size,
};
