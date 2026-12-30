import type { ImportFileInput } from '../../data/importJson';
import { newAfterTest, parseAfterTest, testedSets, type AfterTest } from './afterTest';
import { DAILY_LIMITS, DAILY_STEP, dailyTarget, hardOf, splitDaily } from '../../../domain/dailyReps';
import { sizeFromMax } from '../../../domain/maxSizing';
import { RETEST_WEEKS } from '../../../domain/retest';
import { isLoadMetric, measureOf } from '../../../domain/userProgram';
import { formatNumber } from '../../../shared/utils/format';
import { METHOD_AUTHOR } from '../guided';
import type { Lang, MetricOf, ProgramMethod, Text2 } from './types';

/**
 * A block after the calisthenics method of Kyle Boggeman (K Boges): a week that finds the maxes, some training weeks
 * closing in on them (five unless changed), an easy week with a new test. Three push, pull and leg exercises (A, B, C)
 * rotate through the workouts; every number is the person's max minus a reserve, the RFEM of the method.
 *
 * Settings go from general to specific: what a muscle group says wins over the whole block, what an exercise says wins
 * over its group. Lists that go week by week always hold `MAX_WEEKS` values; only the first `weeks` are used, so a
 * block can be made shorter and longer again without losing anything.
 */
export const MAX_WEEKS = 12;

export const LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
export type Level = (typeof LEVELS)[number];
/** Training weeks between one max test and the next, by level: the more advanced, the slower a max gets old. */
export const LEVEL_WEEKS: Record<Level, number> = { beginner: 3, intermediate: 5, advanced: 8 };
/** Up to this many weeks the cycle is a beginner's: it stays further from the max. */
const SHORT_WEEKS = 3;
export const levelOf = (weeks: number): Level => (weeks <= SHORT_WEEKS ? 'beginner' : weeks <= 6 ? 'intermediate' : 'advanced');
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

export const STYLES = ['careful', 'balanced', 'hard', 'waves', 'linear', 'custom'] as const;
export type Style = (typeof STYLES)[number];
/**
 * RFEM week by week: `first` for the exercises done fresh and legs, `second` for the later ones. More than one value in
 * a week take turns, each time the exercise comes up.
 */
export interface Reserve { first: number[][]; second: number[][] }
/** How close to the max the sets go: a ready rotation, or the person's own. */
export interface Effort { style: Style; custom: Reserve; /** `custom` holds numbers chosen here, kept while another rotation is in use. */ written?: true }
/** The two times the maxes are tested: the week that opens the block, and the end of its last week. */
export const TESTS = ['start', 'end'] as const;
export type TestTime = (typeof TESTS)[number];
/** The sets after each max test; null follows the level above. */
export type OwnAfterTest = Record<TestTime, AfterTest | null>;
const single = (values: number[]) => values.map((value) => [value]);
const WAVES = [[3, 4], [2, 4], [2, 3], [1, 4], [1, 3]];
/** Written over five weeks; other lengths stretch them. */
const STYLE_RESERVE: Record<Exclude<Style, 'custom'>, Reserve> = {
  careful: { first: single([4, 3, 3, 3, 2]), second: single([5, 5, 4, 4, 4]) },
  balanced: { first: single([3, 3, 2, 2, 1]), second: single([4, 4, 4, 3, 3]) },
  hard: { first: single([2, 2, 1, 1, 1]), second: single([3, 3, 3, 2, 2]) },
  waves: { first: WAVES, second: WAVES },
  linear: { first: single([5, 4, 3, 2, 1]), second: single([5, 4, 3, 2, 1]) },
};

/** The same rotations in a short cycle, where the method closes in on the max less. */
const SHORT_RESERVE: Partial<typeof STYLE_RESERVE> = {
  balanced: { first: single([3, 3, 2]), second: single([4, 4, 3]) },
  linear: { first: single([4, 3, 2]), second: single([4, 3, 2]) },
};
const SHORT_WAVES: Record<number, number[][]> = { 2: [[3, 4, 5], [2, 3, 4]], 3: [[3, 4], [2, 3, 4], [1, 2, 3, 4]] };

export interface Slot {
  /** Id of an exercise of the library, or the key of a movement the method brings. */
  exercise: string;
  /** Its own RFEM rotation; null follows the muscle group. */
  effort: Effort | null;
  /** Reps added to (or taken from) the reserve of the week. */
  reserve: number;
  /** Sets added every time the exercise comes up. */
  sets: number;
  /** Seconds; null follows the muscle group. */
  rest: number | null;
  loadKg: number | null;
  /** Its own sets after a max test. */
  afterTest: OwnAfterTest;
  /** How to set it up. Null leaves the method's own words, an empty text none. */
  note: string | null;
}

/** What an exercise swap changes in a slot; everything else is the programming of its place and stays. */
type Held = Pick<Slot, 'exercise' | 'reserve' | 'loadKg' | 'note'>;
/** The exercise a place held in some workouts, before another took over halfway through the block. */
export interface Earlier extends Held { group: VolumeGroup; letter: Letter; /** Week and day of those workouts. */ at: [number, number][] }

/** Reps a muscle group reaches in every workout of the training weeks, in as many sets as they take. */
export interface DailyTotal { on: boolean; /** Null works it out from the maxes. */ target: number | null }

export interface KBogesSettings extends Effort {
  days: number;
  /** Opens with a week that finds the maxes; without it the training weeks start at once, from the maxes entered by hand. */
  testWeek: boolean;
  /** Training weeks, between the first week and the last. */
  weeks: number;
  /** Most sets of one exercise in a workout. */
  maxSets: number;
  /** Push and pull take turns, set by set. */
  pairs: boolean;
  /** Sets of each group in each training week. */
  weeklySets: Record<VolumeGroup, number[]>;
  /** Daily rep target of each group; the weekly sets then say how big it is, not how many sets to do. */
  dailyReps: Record<Group, DailyTotal>;
  /** RFEM rotation of a muscle group; null follows the whole block. */
  groupEffort: Record<Group, Effort | null>;
  /** Seconds between sets, and after a max set. */
  rest: Record<VolumeGroup | 'test', number>;
  /** Share of the longest hang, week by week. */
  gripPercent: number[];
  /** The sets after every max test, sized from what it gave. */
  afterTest: Record<TestTime, AfterTest>;
  groupAfterTest: Record<VolumeGroup, OwnAfterTest>;
  /** In the first week a max found less than two weeks before counts, and its test is skipped. */
  skipRecent: boolean;
  /** Workouts the last tests are spread over; null leaves it to the workouts a week. */
  testDays: number | null;
  /** Sets, and reps in reserve, of the exercises trained but not tested in a workout of the first week. */
  startSets: number;
  startReserve: number;
  /** Reps in reserve in the easy workouts of the last week. */
  easyReserve: number;
  exercises: Record<Group, [Slot, Slot, Slot]>;
  grip: string;
  /** The longest hang is tested again every so many weeks, between the tests of the block; 0 never, null never asked (blocks made before this). */
  gripRetestWeeks: number | null;
  /** Exercises replaced during the block, for the workouts that came before. */
  earlier: Earlier[];
  /** Which exercise goes where, for every workout a week can have; null leaves the place empty. */
  rotation: Record<Place, (Letter | null)[]>;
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

const all = (value: number) => Array.from({ length: MAX_WEEKS }, () => value);
/** Values written for some weeks, over `weeks` of them: the first and the last stay at the ends. */
const stretch = <T,>(values: readonly T[], weeks: number): T[] => Array.from({ length: weeks }, (_, week) => values[weeks === 1 ? values.length - 1 : Math.round((week * (values.length - 1)) / (weeks - 1))]);
/** A list kept week by week: the last value goes on. */
const lasting = <T,>(values: readonly T[]): T[] => Array.from({ length: MAX_WEEKS }, (_, week) => values[Math.min(week, values.length - 1)]);
const slot = (exercise: string): Slot => ({ exercise, effort: null, reserve: 0, sets: 0, rest: null, loadKg: null, afterTest: { start: null, end: null }, note: null });
const defaults = (): KBogesSettings => ({
  days: 3,
  testWeek: true,
  weeks: 5,
  maxSets: 4,
  pairs: true,
  weeklySets: { push: all(18), pull: all(18), legs: all(9), grip: all(9) },
  dailyReps: { push: { on: false, target: null }, pull: { on: false, target: null }, legs: { on: false, target: null } },
  style: 'balanced',
  custom: { first: lasting(STYLE_RESERVE.balanced.first), second: lasting(STYLE_RESERVE.balanced.second) },
  groupEffort: { push: null, pull: null, legs: null },
  rest: { push: 90, pull: 90, legs: 150, grip: 120, test: 180 },
  gripPercent: lasting([70, 70, 75, 75, 80]),
  afterTest: { start: newAfterTest(2, 4), end: newAfterTest(0, 4) },
  // A hang is tested alone unless asked otherwise.
  groupAfterTest: { push: { start: null, end: null }, pull: { start: null, end: null }, legs: { start: null, end: null }, grip: { start: newAfterTest(0, 3, { kind: 'percent' }), end: newAfterTest(0, 3, { kind: 'percent' }) } },
  skipRecent: true,
  testDays: null,
  startSets: 2,
  startReserve: 4,
  easyReserve: 5,
  exercises: {
    push: [slot(STARTING.push[0].exercise), slot(STARTING.push[1].exercise), slot(STARTING.push[2].exercise)],
    pull: [slot(STARTING.pull[0].exercise), slot(STARTING.pull[1].exercise), slot(STARTING.pull[2].exercise)],
    legs: [slot(STARTING.legs[0].exercise), slot(STARTING.legs[1].exercise), slot(STARTING.legs[2].exercise)],
  },
  grip: 'dead-hang',
  gripRetestWeeks: 3,
  earlier: [],
  rotation: { push1: [0, 1, 0, 2, 1, 0], pull1: [1, 0, 1, 0, 1, 0], push2: [2, 0, 2, 1, 0, 2], pull2: [0, 2, 2, 2, 0, 2], legs: [0, 1, 2, 0, 1, 2] },
});

export const LIMITS = {
  days: { min: 3, max: 6 }, weeks: { min: 2, max: MAX_WEEKS }, maxSets: { min: 3, max: 8 }, rest: { min: 15, max: 600 },
  reserve: { min: -3, max: 3 }, sets: { min: -3, max: 5 }, loadKg: { min: 0, max: 200 }, edge: { min: 1, max: 8 }, startSets: { min: 0, max: 5 }, testDays: { min: 1, max: 3 }, custom: { min: 1, max: 6 }, gripPercent: { min: 50, max: 95 },
} as const;
const placesOf = (group: Group): Place[] => PLACES.filter((place) => groupOfPlace(place) === group);
/** Places of a group that hold an exercise, in the order they get their sets: every first place, then every second one. */
const filledPlaces = ({ rotation, days }: Pick<KBogesSettings, 'rotation' | 'days'>, group: Group) => placesOf(group).flatMap((place) => rotation[place].slice(0, days).flatMap((letter, day) => (letter === null ? [] : [`${place}-${day}`])));
/** Most weekly sets that fit the workouts; more than that are kept in the settings but not trained. */
export const maxWeeklySets = (settings: Pick<KBogesSettings, 'rotation' | 'days' | 'maxSets'>, group: VolumeGroup): number => settings.maxSets * (group === 'grip' ? settings.days : filledPlaces(settings, group).length);

const whole = (value: unknown, min: number, max: number, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback);
/** Settings saved by an older version hold fewer weeks: the last one goes on. */
const weekAt = (value: unknown, week: number): unknown => (Array.isArray(value) && value.length > 0 ? value[Math.min(week, value.length - 1)] : undefined);
const weeksOf = (value: unknown, min: number, max: number, fallback: readonly number[]) => fallback.map((base, week) => whole(weekAt(value, week), min, max, base));
const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object';

const { min: MIN_RFEM, max: MAX_RFEM } = LIMITS.custom;
/** The RFEM values of one week; one number alone is how they were saved at first. */
function parseTurns(value: unknown, fallback: number[]): number[] {
  const list = (Array.isArray(value) ? value : [value]).filter((item): item is number => typeof item === 'number' && Number.isFinite(item)).map((item) => whole(item, MIN_RFEM, MAX_RFEM, MIN_RFEM));
  return list.length > 0 ? [...new Set(list)].sort((a, b) => a - b) : fallback;
}
function parseEffort(value: Record<string, unknown>, base: Effort): Effort {
  const custom = isObject(value.custom) ? value.custom : {};
  const turns = (part: keyof Reserve) => base.custom[part].map((fallback, week) => parseTurns(weekAt(custom[part], week), fallback));
  return { style: STYLES.includes(value.style as Style) ? value.style as Style : base.style, custom: { first: turns('first'), second: turns('second') }, ...(value.written === true ? { written: true as const } : {}) };
}
function parseDailyTotal(value: unknown): DailyTotal {
  if (!isObject(value)) return { on: false, target: null };
  return { on: value.on === true, target: typeof value.target === 'number' && Number.isFinite(value.target) ? whole(value.target, DAILY_LIMITS.min, DAILY_LIMITS.max, DAILY_LIMITS.min) : null };
}
const ownEffort = (value: unknown, base: Effort): Effort | null => (isObject(value) ? parseEffort(value, base) : null);
const restOr = <T,>(value: unknown, fallback: T): number | T => (typeof value === 'number' && Number.isFinite(value) ? whole(value, LIMITS.rest.min, LIMITS.rest.max, LIMITS.rest.min) : fallback);

/** Null is a choice (follow the level above); something missing takes the starting value. */
const parseOwnAfter = (value: unknown, base: OwnAfterTest, above: Record<TestTime, AfterTest>): OwnAfterTest => Object.fromEntries(TESTS.map((when) => {
  const item = isObject(value) ? value[when] : undefined;
  return [when, item === null ? null : isObject(item) ? parseAfterTest(item, base[when] ?? above[when]) : base[when]];
})) as OwnAfterTest;

function parseSlot(value: unknown, base: Slot, effort: Effort, above: Record<TestTime, AfterTest>): Slot {
  if (!isObject(value)) return base;
  return {
    exercise: typeof value.exercise === 'string' && value.exercise ? value.exercise : base.exercise,
    effort: ownEffort(value.effort, effort),
    reserve: whole(value.reserve, LIMITS.reserve.min, LIMITS.reserve.max, 0),
    sets: whole(value.sets, LIMITS.sets.min, LIMITS.sets.max, 0),
    rest: restOr(value.rest, null),
    loadKg: typeof value.loadKg === 'number' && Number.isFinite(value.loadKg) && value.loadKg > 0 ? Math.min(LIMITS.loadKg.max, value.loadKg) : null,
    afterTest: parseOwnAfter(value.afterTest, base.afterTest, above),
    note: typeof value.note === 'string' ? value.note.slice(0, 300) : null,
  };
}

function parseEarlier(value: unknown): Earlier[] {
  return (Array.isArray(value) ? value : []).flatMap((item: unknown): Earlier[] => {
    if (!isObject(item) || typeof item.exercise !== 'string' || !item.exercise || !VOLUME_GROUPS.includes(item.group as VolumeGroup)) return [];
    const at = (Array.isArray(item.at) ? item.at : []).filter((pair): pair is [number, number] => Array.isArray(pair) && pair.length === 2 && pair.every((part) => Number.isInteger(part) && part > 0));
    if (at.length === 0) return [];
    const { exercise, reserve, loadKg, note } = parseSlot(item, slot(item.exercise), defaults(), defaults().afterTest);
    return [{ group: item.group as VolumeGroup, letter: whole(item.letter, 0, 2, 0) as Letter, exercise, reserve, loadKg, note, at }];
  });
}

function parse(value: unknown): KBogesSettings {
  const base = defaults();
  if (!isObject(value)) return base;
  const part = (key: string) => (isObject(value[key]) ? value[key] : {});
  const [sets, exercises, rotation, groupEffort, rest, daily] = ['weeklySets', 'exercises', 'rotation', 'groupEffort', 'rest', 'dailyReps'].map(part);
  const days = whole(value.days, LIMITS.days.min, LIMITS.days.max, base.days);
  const maxSets = whole(value.maxSets, LIMITS.maxSets.min, LIMITS.maxSets.max, base.maxSets);
  const effort = parseEffort(value, base);
  const startReserve = whole(value.startReserve, LIMITS.edge.min, LIMITS.edge.max, base.startReserve);
  const after = part('afterTest');
  // Before the sets after a test had settings of their own, they followed the RFEM of the first week.
  const afterTest = { start: parseAfterTest(after.start, newAfterTest(2, startReserve)), end: parseAfterTest(after.end, base.afterTest.end) };
  const groupAfter = part('groupAfterTest');
  return {
    days,
    testWeek: typeof value.testWeek === 'boolean' ? value.testWeek : base.testWeek,
    weeks: whole(value.weeks, LIMITS.weeks.min, LIMITS.weeks.max, base.weeks),
    maxSets,
    pairs: typeof value.pairs === 'boolean' ? value.pairs : base.pairs,
    weeklySets: Object.fromEntries(VOLUME_GROUPS.map((group) => [group, weeksOf(sets[group], 0, days * maxSets * 2, base.weeklySets[group])])) as KBogesSettings['weeklySets'],
    dailyReps: Object.fromEntries(GROUPS.map((group) => [group, parseDailyTotal(daily[group])])) as KBogesSettings['dailyReps'],
    ...effort,
    groupEffort: Object.fromEntries(GROUPS.map((group) => [group, ownEffort(groupEffort[group], effort)])) as KBogesSettings['groupEffort'],
    rest: Object.fromEntries(Object.entries(base.rest).map(([key, seconds]) => [key, restOr(rest[key], seconds)])) as KBogesSettings['rest'],
    gripPercent: weeksOf(value.gripPercent, LIMITS.gripPercent.min, LIMITS.gripPercent.max, base.gripPercent),
    afterTest,
    groupAfterTest: Object.fromEntries(VOLUME_GROUPS.map((group) => [group, parseOwnAfter(groupAfter[group], base.groupAfterTest[group], afterTest)])) as KBogesSettings['groupAfterTest'],
    skipRecent: typeof value.skipRecent === 'boolean' ? value.skipRecent : base.skipRecent,
    testDays: typeof value.testDays === 'number' && Number.isFinite(value.testDays) ? whole(value.testDays, LIMITS.testDays.min, LIMITS.testDays.max, 1) : null,
    startSets: whole(value.startSets, LIMITS.startSets.min, LIMITS.startSets.max, base.startSets),
    startReserve,
    easyReserve: whole(value.easyReserve, LIMITS.edge.min, LIMITS.edge.max, base.easyReserve),
    exercises: Object.fromEntries(GROUPS.map((group) => [group, base.exercises[group].map((item, index) => parseSlot(Array.isArray(exercises[group]) ? (exercises[group] as unknown[])[index] : null, item, effort, afterTest))])) as KBogesSettings['exercises'],
    grip: typeof value.grip === 'string' && value.grip ? value.grip : base.grip,
    gripRetestWeeks: typeof value.gripRetestWeeks === 'number' && Number.isFinite(value.gripRetestWeeks) ? whole(value.gripRetestWeeks, 0, RETEST_WEEKS.max, 0) : null,
    earlier: parseEarlier(value.earlier),
    rotation: Object.fromEntries(PLACES.map((place) => [place, base.rotation[place].map((letter, index) => {
      const own = Array.isArray(rotation[place]) ? (rotation[place] as unknown[])[index] : undefined;
      return own === null ? null : whole(own, 0, 2, letter ?? 0);
    })])) as KBogesSettings['rotation'],
  };
}

/** The number of the first training week. */
export const firstTrainingWeek = ({ testWeek }: Pick<KBogesSettings, 'testWeek'>): number => (testWeek ? 2 : 1);

/** The RFEM of each training week. */
export function reserveWeeks({ style, custom }: Effort, weeks: number): Reserve {
  if (style === 'custom') return { first: custom.first.slice(0, weeks), second: custom.second.slice(0, weeks) };
  if (style === 'waves' && SHORT_WAVES[weeks]) return { first: SHORT_WAVES[weeks], second: SHORT_WAVES[weeks] };
  const { first, second } = (weeks <= SHORT_WEEKS ? SHORT_RESERVE[style] : undefined) ?? STYLE_RESERVE[style];
  return { first: stretch(first, weeks), second: stretch(second, weeks) };
}
/** What a muscle group follows, and what an exercise follows: its own, else the next one up. */
export const effortOfGroup = (settings: KBogesSettings, group: Group): Effort => settings.groupEffort[group] ?? { style: settings.style, custom: settings.custom };
export const effortOfSlot = (settings: KBogesSettings, group: Group, letter: Letter): Effort => settings.exercises[group][letter].effort ?? effortOfGroup(settings, group);
/** The sets after a max test that a group or an exercise does: its own, else those of the next level up. */
export const afterOfGroup = (settings: KBogesSettings, when: TestTime, group: VolumeGroup): AfterTest => settings.groupAfterTest[group][when] ?? settings.afterTest[when];
export const afterOfSlot = (settings: KBogesSettings, when: TestTime, group: Group, letter: Letter): AfterTest => settings.exercises[group][letter].afterTest[when] ?? afterOfGroup(settings, when, group);
/** Groups and exercises whose sets after a test differ from the block's; the hang left alone, as at the start, is no exception. */
export const ownAfterCount = (settings: KBogesSettings, when: TestTime): number => VOLUME_GROUPS.filter((group) => {
  const own = settings.groupAfterTest[group][when];
  return own !== null && (group !== 'grip' || own.sets > 0);
}).length + GROUPS.flatMap((group) => settings.exercises[group]).filter((slot) => slot.afterTest[when]).length;
/** The hang is tested alone, as at the start. */
export const gripUntouched = (settings: KBogesSettings, when: TestTime): boolean => settings.groupAfterTest.grip[when]?.sets === 0;
/** Workouts the last tests are spread over. */
export const testDaysOf = ({ testDays, days }: Pick<KBogesSettings, 'testDays' | 'days'>): number => testDays ?? (days >= 4 ? 2 : 1);
/** A rotation of one's own, starting from the one in use. */
export function customFrom(effort: Effort, weeks: number): Effort {
  if (effort.style === 'custom') return effort;
  const { first, second } = reserveWeeks(effort, weeks);
  return { style: 'custom', custom: { first: lasting(first), second: lasting(second) } };
}
export const restOfSlot = (settings: KBogesSettings, group: Group, letter: Letter): number => settings.exercises[group][letter].rest ?? settings.rest[group];

export interface PlannedPlace { place: Place; letter: Letter; slot: Slot; sets: number; reserve: number; /** Its extra sets do not all fit the workout. */ capped: boolean }
export interface PlannedDay { places: PlannedPlace[]; hangs: number }

/**
 * The training weeks as they will be trained. The weekly sets are shared out evenly; the ones left over go to the first
 * places, day by day. Each exercise then adds its own sets (up to `maxSets` in a workout) and reserve (one rep at least).
 */
export function planWeeks(settings: KBogesSettings): PlannedDay[][] {
  const { days, weeks, maxSets, rotation } = settings;
  const share = (total: number, shares: number, position: number) => Math.floor(total / shares) + (position < total % shares ? 1 : 0);
  const filled = Object.fromEntries(GROUPS.map((group) => [group, filledPlaces(settings, group)])) as Record<Group, string[]>;
  const reserves = Object.fromEntries(GROUPS.map((group) => [group, LETTERS.map((_, letter) => reserveWeeks(effortOfSlot(settings, group, letter as Letter), weeks))])) as Record<Group, Reserve[]>;
  const times = new Map<string, number>();
  return Array.from({ length: weeks }, (_, week) => Array.from({ length: days }, (_unused, day): PlannedDay => ({
    places: PLACES.flatMap((place): PlannedPlace[] => {
      const group = groupOfPlace(place);
      const letter = rotation[place][day];
      if (letter === null) return [];
      const own = settings.exercises[group][letter];
      const planned = Math.min(maxSets, share(settings.weeklySets[group][week], filled[group].length, filled[group].indexOf(`${place}-${day}`)));
      const sets = planned === 0 ? 0 : Math.min(maxSets, Math.max(0, planned + own.sets));
      const key = `${group}${letter}`;
      const time = times.get(key) ?? 0;
      if (sets > 0) times.set(key, time + 1);
      const turns = reserves[group][letter][place === 'push2' || place === 'pull2' ? 'second' : 'first'][week];
      return [{ place, letter, slot: own, sets, reserve: Math.max(1, turns[time % turns.length] + own.reserve), capped: planned > 0 && planned + own.sets > maxSets }];
    }),
    hangs: share(settings.weeklySets.grip[week], days, day),
  })));
}

const countsReps = (metric: string | undefined) => measureOf(metric) === 'reps';
/** Exercises of a group that share its daily target in a workout: those with sets, measured in reps. */
const sharing = (settings: KBogesSettings, { places }: PlannedDay, group: Group, metricOf: MetricOf) => places
  .filter(({ place, letter, sets }) => sets > 0 && groupOfPlace(place) === group && countsReps(metricOf(settings.exercises[group][letter].exercise)));

/**
 * What the daily target of a group is worked out from, week by week: its average sets in a workout, and the largest RFEM
 * of the whole rotation. Null in a week without sets.
 */
export function dailyRules(settings: KBogesSettings, group: Group, metricOf: MetricOf, planned = planWeeks(settings)): ({ sets: number; short: number } | null)[] {
  const weeks = planned.map((week) => week.map((day) => sharing(settings, day, group, metricOf)).filter((places) => places.length > 0));
  const short = Math.min(10, Math.max(1, ...weeks.flat(2).map(({ reserve }) => reserve)));
  return weeks.map((days) => (days.length === 0 ? null : { sets: days.flat().reduce((sum, { sets }) => sum + sets, 0) / days.length, short }));
}

export interface DailyWeek {
  target: number;
  /** Sets within the rotation: what counts as volume. */
  hard: number;
  /** The sets the week would have without a target. */
  planned: number;
  /** Workouts with the group, by their place in the week; without those whose max is missing. */
  days: { day: number; items: { letter: Letter; values: number[] }[] }[];
}
type MaxOf = (exercise: string) => number | undefined;
/** The training weeks of a group under its daily target, and the exercises whose max is still missing. A chosen target needs only the maxes of the day. */
export function dailyWeeks(settings: KBogesSettings, group: Group, maxOf: MaxOf, metricOf: MetricOf): { weeks: (DailyWeek | null)[]; missing: string[] } {
  const planned = planWeeks(settings);
  const exerciseOf = (letter: Letter) => settings.exercises[group][letter].exercise;
  const shared = planned.map((week) => week.map((day) => sharing(settings, day, group, metricOf)));
  const missing = [...new Set(shared.flat(2).map(({ letter }) => exerciseOf(letter)))].filter((exercise) => maxOf(exercise) === undefined);
  const chosen = settings.dailyReps[group].target;
  const rules = dailyRules(settings, group, metricOf, planned);
  return { missing, weeks: shared.map((week, index) => {
    const rule = rules[index];
    const maxes = [...new Set(week.flat().map(({ letter }) => exerciseOf(letter)))].map(maxOf);
    if (!rule || (chosen === null && maxes.includes(undefined))) return null;
    const target = chosen ?? dailyTarget(maxes as number[], rule);
    const days = week.flatMap((places, day) => {
      if (places.length === 0 || places.some(({ letter }) => maxOf(exerciseOf(letter)) === undefined)) return [];
      const split = splitDaily(target, places.map(({ letter, reserve, sets }) => ({ sets, reps: sizeFromMax({ kind: 'short', by: Math.min(10, reserve) }, maxOf(exerciseOf(letter))!, 'reps') })));
      return [{ day, items: places.map(({ letter }, position) => ({ letter, values: split[position] })) }];
    });
    const hard = days.flatMap(({ items }) => items).reduce((sum, { letter, values }) => sum + hardOf(values, maxOf(exerciseOf(letter))!, rule.short), 0);
    return days.length === 0 ? null : { target, hard, planned: week.flat().reduce((sum, { sets }) => sum + sets, 0), days };
  }) };
}

/** Remainder sets make the count waver around the planned sets: only a block clearly under them asks for more reps. */
const ENOUGH = 0.8;
/**
 * The target to go up to once the present one falls clearly short of the weekly sets: as the maxes go up the same reps take
 * fewer sets, and only then the method adds reps. Null while there is no reason to, or a max is missing.
 */
export function dailyRaise(settings: KBogesSettings, group: Group, maxOf: MaxOf, metricOf: MetricOf): number | null {
  const weeksWith = (target: number | null) => dailyWeeks({ ...settings, dailyReps: { ...settings.dailyReps, [group]: { on: true, target } } }, group, maxOf, metricOf);
  const { weeks, missing } = weeksWith(settings.dailyReps[group].target);
  const first = weeks.find((week) => week !== null);
  if (missing.length > 0 || !first) return null;
  const enough = (list: (DailyWeek | null)[]) => {
    const sum = (key: 'hard' | 'planned') => list.reduce((total, week) => total + (week?.[key] ?? 0), 0);
    return sum('hard') >= sum('planned') * ENOUGH;
  };
  if (enough(weeks)) return null;
  const own = weeksWith(null).weeks.find((week) => week !== null)!.target;
  for (let target = Math.max(own, (Math.floor(first.target / DAILY_STEP) + 1) * DAILY_STEP); target <= DAILY_LIMITS.max; target += DAILY_STEP) if (enough(weeksWith(target).weeks)) return target;
  return null;
}

/** Sets a week of each group once the exercises' own changes are in, and of each exercise. */
export function weekTotals(days: readonly PlannedDay[]): { groups: Record<VolumeGroup, number>; slots: Record<Group, { sets: number; times: number }[]> } {
  const groups: Record<VolumeGroup, number> = { push: 0, pull: 0, legs: 0, grip: 0 };
  const slots = Object.fromEntries(GROUPS.map((group) => [group, LETTERS.map(() => ({ sets: 0, times: 0 }))])) as Record<Group, { sets: number; times: number }[]>;
  for (const day of days) {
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

/**
 * The numbers someone wrote for a rotation of their own, also while another one is in use; null when they never did.
 * A group or an exercise says so itself (`written`), as it also carries a copy of the block's numbers; the block does
 * not need to: it starts from known ones.
 */
export function writtenNumbers(own: Effort | null, isBlock = false): Reserve | null {
  if (!own) return null;
  return own.style === 'custom' || own.written || (isBlock && JSON.stringify(own.custom) !== JSON.stringify(defaults().custom)) ? own.custom : null;
}

/** Sets a week for each group to start with, when training this way is new. */
export const FIRST_SETS = WEEKLY_RANGE.min;

export type VolumeAdvice = 'none' | 'low' | 'inside' | 'high';
/** What to say about the sets of one week. */
export const weekAdvice = (sets: number): VolumeAdvice => (sets === 0 ? 'none' : sets > WEEKLY_RANGE.max ? 'high' : sets < WEEKLY_RANGE.min ? 'low' : 'inside');
export function volumeAdvice(settings: KBogesSettings, group: Group): VolumeAdvice {
  const totals = planWeeks(settings).map((week) => weekTotals(week).groups[group]);
  if (totals.every((value) => value === 0)) return 'none';
  return Math.max(...totals) > WEEKLY_RANGE.max ? 'high' : Math.min(...totals) < WEEKLY_RANGE.min ? 'low' : 'inside';
}

/** Whether a max says the exercise is too hard (few useful reps under it) or too easy. */
export function maxAdvice(group: Group, max: number): 'hard' | 'easy' | null {
  if (max < 8) return 'hard';
  return max > (group === 'legs' ? 30 : 20) ? 'easy' : null;
}

/** Seconds a set takes, besides its rest. */
const WORK_SECONDS = { push: 90, pull: 90, legs: 90, grip: 60 } as const;
function size(settings: KBogesSettings): { minutes: number; perWeek: number; weeks: number } {
  const [first] = planWeeks(settings);
  const seconds = first.reduce((sum, { places, hangs }) => sum + hangs * (WORK_SECONDS.grip + settings.rest.grip)
    + places.reduce((added, { place, letter, sets }) => added + sets * (WORK_SECONDS[groupOfPlace(place)] + restOfSlot(settings, groupOfPlace(place), letter)), 0), 0);
  // Twelve minutes of warm-up.
  return { minutes: Math.round((12 + seconds / 60 / settings.days) / 5) * 5, perWeek: settings.days, weeks: settings.weeks + firstTrainingWeek(settings) };
}

/** The workouts that test the maxes, as they will be done: sets and minutes of each. */
export function testWorkouts(settings: KBogesSettings, metricOf: MetricOf): Record<TestTime, { sets: number; minutes: number }[]> & { easy: number } {
  const program = file(settings, 'en', metricOf)?.programs?.[0];
  const found = { start: [], end: [], easy: 0 } as Record<TestTime, { sets: number; minutes: number }[]> & { easy: number };
  const last = program?.sessions[program.sessions.length - 1]?.group;
  const first = `${words.week.en} 1 · ${words.maxes.en}`;
  for (const session of program?.sessions ?? []) {
    if (!session.exercises.some((exercise) => exercise.fromMax === 'max' || exercise.perSet?.some((plan) => plan.test))) {
      if (session.group === last) found.easy += 1;
      continue;
    }
    let sets = 0;
    let seconds = 0;
    for (const { exercise, sets: count, perSet, restSeconds } of session.exercises) {
      const work = exercise === settings.grip ? WORK_SECONDS.grip : WORK_SECONDS.push;
      const rests = perSet ? perSet.map((plan) => plan.restSec ?? restSeconds) : Array.from({ length: count ?? 1 }, () => restSeconds);
      sets += rests.length;
      seconds += rests.reduce<number>((sum, rest) => sum + work + (rest ?? settings.rest.grip), 0);
    }
    found[session.group === first ? 'start' : 'end'].push({ sets, minutes: Math.round((12 + seconds / 60) / 5) * 5 });
  }
  return found;
}

const words = {
  week: { en: 'Week', it: 'Settimana' }, shortWeek: { en: 'W', it: 'S' }, day: { en: 'Day', it: 'Giorno' },
  maxes: { en: 'maxes', it: 'massimali' }, easy: { en: 'easy', it: 'facile' }, retest: { en: 'new maxes', it: 'nuovi massimali' },
  name: { en: 'K Boges block', it: 'Blocco K Boges' },
  startNote: {
    en: 'Warm up for 5 minutes, then do 1–2 very easy sets of the exercises you test. Rest 3–5 minutes between max sets.',
    it: 'Scaldati 5 minuti, poi 1–2 serie molto facili degli esercizi da testare. Recupera 3–5 minuti tra le serie massimali.',
  },
  missNote: { en: 'If you miss a target, keep the plan and write what you did.', it: 'Se manchi un obiettivo, tieni il piano e scrivi quello che hai fatto.' },
  easyNote: { en: 'Leave fresh: this workout is for recovering.', it: 'Finisci fresco: questo allenamento serve a recuperare.' },
  retestNote: { en: 'Same setup and load as in week 1. Rest 3–5 minutes between exercises.', it: 'Stessa esecuzione e stesso carico della settimana 1. Recupera 3–5 minuti tra gli esercizi.' },
  retestNoteByHand: { en: 'Same setup and load as in the weeks before. Rest 3–5 minutes between exercises.', it: 'Stessa esecuzione e stesso carico delle settimane prima. Recupera 3–5 minuti tra gli esercizi.' },
} satisfies Record<string, Text2>;
const byFeel = (reps: number, lang: Lang) => (lang === 'it' ? `A sensazione: fermati circa ${reps} ripetizioni prima del cedimento.` : `By feel: stop about ${reps} reps before failure.`);
const takeTurns = (rest: number | null, lang: Lang) => (lang === 'it'
  ? `Spinta e trazione si alternano${rest === null ? '' : `, a ${rest} s l’una dall’altra`}.`
  : `Push and pull take turns${rest === null ? '' : `, ${rest} s apart`}.`);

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

const sessionName = (week: number, day: number, lang: Lang) => `${words.shortWeek[lang]}${week} · ${words.day[lang]} ${day}`;

/** The settings as they were for one workout: with the exercises its places held then. */
function settingsAt(settings: KBogesSettings, earlier: readonly Earlier[]): KBogesSettings {
  return earlier.reduce((all, { group, letter, exercise, reserve, loadKg, note }) => (group === 'grip'
    ? { ...all, grip: exercise }
    : { ...all, exercises: { ...all.exercises, [group]: all.exercises[group].map((own, index) => (index === letter ? { ...own, exercise, reserve, loadKg, note } : own)) } }), settings);
}

function file(settings: KBogesSettings, lang: Lang, metricOf: MetricOf): ImportFileInput | null {
  const now = build(settings, lang, metricOf);
  // An exercise deleted since cannot be written any more: its workouts show the one that took its place.
  const earlier = settings.earlier.filter(({ exercise }) => CUSTOM[exercise] || metricOf(exercise) !== undefined);
  if (!now?.programs || earlier.length === 0) return now;
  // Names and places never depend on the exercises, so a workout of before is the same one written with the old exercises.
  const [program] = now.programs;
  const written = new Map<string, SessionInput[]>();
  const sessions = program.sessions.map((session) => {
    const then = earlier.filter(({ at }) => at.some(([week, day]) => sessionName(week, day, lang) === session.name));
    if (then.length === 0) return session;
    const key = then.map((item) => earlier.indexOf(item)).join();
    if (!written.has(key)) written.set(key, build(settingsAt(settings, then), lang, metricOf)?.programs?.[0].sessions ?? []);
    return written.get(key)!.find((item) => item.name === session.name) ?? session;
  });
  const used = new Set(sessions.flatMap((session) => session.exercises.map((exercise) => exercise.exercise)));
  return { ...now, exercises: Object.values(CUSTOM).filter((exercise) => used.has(exercise.key)), programs: [{ ...program, sessions }] };
}

/** Puts exercises in the place others hold in one workout, for the workouts chosen. */
function replaceExercises(settings: KBogesSettings, swaps: ReadonlyMap<string, string>, { done, changing, all: existing, once = false }: { done: string; changing: ReadonlySet<string>; all: ReadonlySet<string>; once?: boolean }, lang: Lang): KBogesSettings {
  const weeks = Array.from({ length: settings.weeks + firstTrainingWeek(settings) }, (_, index) => index + 1);
  const workouts = weeks.flatMap((week) => Array.from({ length: LIMITS.days.max }, (_, day) => ({ at: [week, day + 1] as [number, number], name: sessionName(week, day + 1, lang) }))).filter(({ name }) => existing.has(name));
  const ofPlace = (group: VolumeGroup, letter: Letter) => {
    const own: Held = group === 'grip' ? { exercise: settings.grip, reserve: 0, loadKg: null, note: null } : settings.exercises[group][letter];
    const before = settings.earlier.filter((item) => item.group === group && item.letter === letter);
    return { group, letter, own, before, heldIn: (name: string): Held => before.find(({ at }) => at.some(([week, day]) => sessionName(week, day, lang) === name)) ?? own };
  };
  const places = VOLUME_GROUPS.flatMap((group) => (group === 'grip' ? [0] as const : [0, 1, 2] as const).map((letter) => ofPlace(group, letter)));

  // An exercise can hold two places: the one meant is where the workout done has it.
  const written = (chosen: KBogesSettings) => JSON.stringify(build(chosen, lang, () => 'reps')?.programs?.[0].sessions.find((session) => session.name === done));
  const inWorkout = settingsAt(settings, places.map(({ group, letter, heldIn }) => ({ group, letter, ...pickHeld(heldIn(done)), at: [] })));
  const plain = written(inWorkout);
  const targets = [...swaps.keys()].flatMap((from) => {
    const holding = places.filter(({ heldIn }) => heldIn(done).exercise === from);
    const shown = holding.filter(({ group, letter }) => written(settingsAt(inWorkout, [{ group, letter, exercise: '?', reserve: 0, loadKg: null, note: null, at: [] }])) !== plain);
    return (shown.length > 0 ? shown : places.filter(({ own }) => own.exercise === from)).map((place) => ({ ...place, from }));
  });

  return targets.reduce((all, { group, letter, own, before, heldIn, from }) => {
    const to = swaps.get(from)!;
    const moving = workouts.filter(({ name }) => changing.has(name) && heldIn(name).exercise === from);
    if (moving.length === 0) return all;
    // Two that trade places bring what was set for them; back to an exercise the place had, with what it had then.
    const other = swaps.has(to) ? places.find((place) => place.own.exercise === to) : undefined;
    const next = other
      ? { ...pickHeld(other.own), note: other.own.note ?? (other.group === 'grip' ? null : startingFor(settings, other.group, other.letter)?.note?.[lang] ?? null) }
      : pickHeld([own, ...before].find((item) => item.exercise === to) ?? { exercise: to, reserve: 0, loadKg: null, note: null });
    const stays = own.exercise === from && !once ? next : pickHeld(own);
    const groups = new Map<string, Earlier>();
    for (const workout of workouts) {
      const held = moving.includes(workout) ? next : pickHeld(heldIn(workout.name));
      const key = JSON.stringify(held);
      if (key === JSON.stringify(stays)) continue;
      const item = groups.get(key) ?? { group, letter, ...held, at: [] };
      item.at.push(workout.at);
      groups.set(key, item);
    }
    return { ...settingsAt(all, [{ group, letter, ...stays, at: [] }]), earlier: [...all.earlier.filter((item) => item.group !== group || item.letter !== letter), ...groups.values()] };
  }, settings);
}

const pickHeld = ({ exercise, reserve, loadKg, note }: Held): Held => ({ exercise, reserve, loadKg, note });

/** An all-out set and what the block does after a max test in the place the exercise holds. */
function firstSets(settings: KBogesSettings, exercise: string) {
  const hang = settings.grip === exercise || settings.earlier.some((item) => item.group === 'grip' && item.exercise === exercise);
  const place = GROUPS.flatMap((group) => ([0, 1, 2] as const).map((letter) => ({ group, letter })))
    .find(({ group, letter }) => settings.exercises[group][letter].exercise === exercise || settings.earlier.some((item) => item.group === group && item.letter === letter && item.exercise === exercise));
  if (place) return testedSets(afterOfSlot(settings, 'start', place.group, place.letter), settings.rest.test, true);
  return hang ? testedSets(afterOfGroup(settings, 'start', 'grip'), settings.rest.test, true) : null;
}

function build(settings: KBogesSettings, lang: Lang, metricOf: MetricOf): ImportFileInput | null {
  const { startReserve, startSets, easyReserve, weeks, rest, pairs } = settings;
  const trains = (group: VolumeGroup) => settings.weeklySets[group].slice(0, weeks).some((sets) => sets > 0) && (group === 'grip' || filledPlaces(settings, group).length > 0);
  const metric = (reference: string) => CUSTOM[reference]?.metric ?? metricOf(reference);
  const at = (group: Group, letter: Letter): ExerciseInput => {
    const { exercise, loadKg } = settings.exercises[group][letter];
    const loadable = isLoadMetric(metric(exercise));
    const note = [loadKg && !loadable ? `+${formatNumber(loadKg)} kg` : null, setupNote(settings, group, letter, lang).trim() || null].filter(Boolean).join(' · ');
    return { exercise, ...(note ? { note } : {}), ...(loadKg && loadable ? { loadKg } : {}) };
  };
  /** Its rest, and its turn with the other half of the pair. */
  const paced = (group: Group, letter: Letter, pair?: string) => ({ restSeconds: restOfSlot(settings, group, letter), ...(pair && pairs && group !== 'legs' ? { superset: pair } : {}) });
  /** A max set, then the sets sized from it. */
  const tested = (group: Group, letter: Letter, superset?: string): ExerciseInput => ({ ...at(group, letter), ...testedSets(afterOfSlot(settings, 'start', group, letter), rest.test, !settings.skipRecent), ...(superset && pairs ? { superset } : {}) });
  const known = (group: Group, letter: Letter, superset?: string): ExerciseInput => ({ ...at(group, letter), sets: startSets, fromMax: { short: startReserve }, ...paced(group, letter, superset) });
  const felt = (group: Group, letter: Letter, superset?: string): ExerciseInput => {
    const base = at(group, letter);
    return { ...base, sets: startSets, rpe: Math.max(5, 10 - startReserve), note: [byFeel(startReserve, lang), base.note].filter(Boolean).join(' '), ...paced(group, letter, superset) };
  };
  type Row = [Group | 'grip', ExerciseInput];
  const hang = (when: TestTime): Row => {
    const after = afterOfGroup(settings, when, 'grip');
    return ['grip', { exercise: settings.grip, ...(after.sets === 0 ? { sets: 1, fromMax: 'max' as const } : testedSets(after, rest.test, when === 'end' || !settings.skipRecent)) }];
  };
  const kept = (rows: Row[]) => rows.filter(([group, exercise]) => trains(group) && exercise.sets !== 0).map(([, exercise]) => exercise);

  const weekName = (number: number) => `${words.week[lang]} ${number}`;
  const firstWeek = firstTrainingWeek(settings);
  const lastWeek = weeks + firstWeek;
  const groups = [...(settings.testWeek ? [`${weekName(1)} · ${words.maxes[lang]}`] : []), ...Array.from({ length: weeks }, (_, index) => weekName(index + firstWeek)), `${weekName(lastWeek)} · ${words.easy[lang]}`];
  const sessions: SessionInput[] = [];
  const add = (week: number, day: number, notes: string, exercises: ExerciseInput[]) => {
    if (exercises.length > 0) sessions.push({ name: sessionName(week, day, lang), group: groups[week - 1], notes, exercises });
  };

  const start: Row[][] = [
    [['push', tested('push', 0, 'a')], ['pull', tested('pull', 0, 'a')], ['push', felt('push', 2, 'b')], ['pull', felt('pull', 2, 'b')], ['legs', tested('legs', 0)]],
    [['push', tested('push', 1, 'a')], ['pull', tested('pull', 1, 'a')], ['push', known('push', 0, 'b')], ['pull', known('pull', 0, 'b')], ['legs', tested('legs', 1)], hang('start')],
    [['push', tested('push', 2, 'a')], ['pull', tested('pull', 2, 'a')], ['push', known('push', 1, 'b')], ['pull', known('pull', 1, 'b')], ['legs', tested('legs', 2)]],
  ];
  if (settings.testWeek) start.forEach((rows, day) => add(1, day + 1, words.startNote[lang], kept(rows)));

  const planned = planWeeks(settings);
  const workNote = [pairs && trains('push') && trains('pull') ? takeTurns(rest.push === rest.pull ? rest.push : null, lang) : null, words.missNote[lang]].filter(Boolean).join(' ');
  const totals = Object.fromEntries(GROUPS.map((group) => [group, settings.dailyReps[group].on ? dailyRules(settings, group, metric, planned) : null])) as Record<Group, ReturnType<typeof dailyRules> | null>;
  planned.forEach((week, index) => week.forEach((today, day) => {
    const { places, hangs } = today;
    const exercises = places.filter(({ sets }) => sets > 0).map((planned): ExerciseInput => {
      const { place, letter, sets, reserve } = planned;
      const group = groupOfPlace(place);
      const rule = totals[group]?.[index];
      const together = rule ? sharing(settings, today, group, metric) : [];
      const daily = rule && together.includes(planned) ? { dailyReps: { mark: group, target: settings.dailyReps[group].target, ...rule, ...(together.length > 1 ? { together: together.length } : {}) } } : {};
      return { ...at(group, letter), sets, fromMax: { short: Math.min(10, reserve) }, ...paced(group, letter, place.endsWith('1') ? 'a' : 'b'), ...daily };
    });
    if (hangs > 0) exercises.push({ exercise: settings.grip, sets: hangs, fromMax: { percent: settings.gripPercent[index] }, restSeconds: rest.grip });
    add(index + firstWeek, day + 1, workNote, exercises);
  }));

  // The last week: only the first exercises and half the legs, then every max again.
  planned[weeks - 1].slice(0, 2).forEach(({ places }, day) => add(lastWeek, day + 1, words.easyNote[lang], places
    .filter(({ place, sets }) => sets > 0 && place !== 'push2' && place !== 'pull2')
    .map(({ place, letter, sets }): ExerciseInput => {
      const group = groupOfPlace(place);
      return { ...at(group, letter), sets: group === 'legs' ? Math.ceil(sets / 2) : sets, fromMax: { short: easyReserve }, ...paced(group, letter, 'a') };
    })));
  const retests = kept([
    ...([0, 1, 2] as const).flatMap((letter): Row[] => GROUPS.map((group) => [group, { ...at(group, letter), ...testedSets(afterOfSlot(settings, 'end', group, letter), rest.test, true) }])),
    hang('end'),
  ]);
  const retestNote = words[settings.testWeek ? 'retestNote' : 'retestNoteByHand'][lang];
  const testDays = testDaysOf(settings);
  let taken = 0;
  for (let index = 0; index < testDays; index += 1) {
    const count = Math.floor(retests.length / testDays) + (index < retests.length % testDays ? 1 : 0);
    add(lastWeek, 3 + index, retestNote, retests.slice(taken, taken + count));
    taken += count;
  }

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
  summary: { en: 'Find your maxes, train below them, test again.', it: 'Trova i massimali, allenati sotto, ritesta.' },
  help: [
    { label: { en: 'What RFEM is', it: 'Cos’è l’RFEM' }, body: { en: 'Reps From your Established Max: how many reps before your max a set stops. With a max of 12, RFEM 3 is 9 reps. A lower number is harder. In a week written 2/4, the exercise is done at 2 one time and at 4 the next.', it: 'Reps From Established Max: quante ripetizioni prima del massimale si ferma una serie. Con massimale 12, RFEM 3 sono 9 ripetizioni. Più è basso, più è dura. In una settimana scritta 2/4, l’esercizio si fa una volta a 2 e la volta dopo a 4.' } },
    { label: { en: 'Which setting wins', it: 'Quale impostazione vale' }, body: { en: 'The most specific one: an exercise over its muscle group, a muscle group over the whole block. What you do not touch follows the level above.', it: 'La più specifica: l’esercizio sul suo gruppo, il gruppo su tutto il blocco. Quello che non tocchi segue il livello sopra.' } },
    { label: { en: 'Daily rep target', it: 'Ripetizioni del giorno' }, body: { en: 'A number of reps to reach in every workout, instead of a fixed number of sets: average max of the exercises minus the largest RFEM, times the average sets in a workout. With maxes of 10, 16 and 25, RFEM 4 and 3 sets it is 40. The last set is what is left. Volume is still the hard sets of the week: some days have more, some fewer, around the weekly sets. Keep the target while your maxes go up; raise it once it gives fewer sets than you planned.', it: 'Un numero di ripetizioni da raggiungere a ogni allenamento, invece di un numero fisso di serie: massimale medio degli esercizi meno l’RFEM più alto, per le serie medie di un allenamento. Con massimali 10, 16 e 25, RFEM 4 e 3 serie fa 40. L’ultima serie è quello che resta. Il volume resta quello delle serie dure della settimana: un giorno di più, un giorno di meno, intorno a quelle settimanali. Tieni lo stesso numero mentre i massimali salgono; alzalo quando ti dà meno serie di quelle previste.' } },
    { label: { en: 'How long a cycle', it: 'Quanto dura un ciclo' }, body: { en: 'Beginners improve fast, so their maxes get old in 2–3 weeks. Intermediates test every 4–6, advanced people every 6–8 or more. Short cycles stay further from the max, long ones close in slowly.', it: 'Chi inizia migliora in fretta e il massimale invecchia in 2–3 settimane. Un intermedio ritesta ogni 4–6, un avanzato ogni 6–8 o più. I cicli corti restano più lontani dal massimale, quelli lunghi si avvicinano piano.' } },
    { label: { en: 'One thing at a time', it: 'Una cosa alla volta' }, body: { en: 'Keep changes small, best between one block and the next. Otherwise you cannot tell what helped.', it: 'Cambia poco, meglio tra un blocco e l’altro. Altrimenti non capisci cosa ha funzionato.' } },
    { label: { en: 'Missed reps, two workouts in a row', it: 'Ripetizioni mancate, due allenamenti di fila' }, body: { en: 'Take 3 weekly sets off that muscle group and stay there until the block ends.', it: 'Togli 3 serie a settimana a quel gruppo e resta lì fino a fine blocco.' } },
    { label: { en: 'Bad sleep, stress, always tired', it: 'Poco sonno, stress, sempre stanco' }, body: { en: 'Choose the Careful effort. If it lasts, lower push and pull to 14–15 sets.', it: 'Scegli lo sforzo Prudente. Se dura, porta spinta e trazione a 14–15 serie.' } },
    { label: { en: 'Everything feels easy', it: 'Sembra tutto facile' }, body: { en: 'Change nothing now. If you recovered well, add 1–3 weekly sets or a harder effort in the next block.', it: 'Per ora non cambiare nulla. Se hai recuperato bene, aggiungi 1–3 serie a settimana o più sforzo nel prossimo blocco.' } },
    { label: { en: 'One exercise is too hard or too easy', it: 'Un esercizio è troppo duro o facile' }, body: { en: 'In the Exercises step, move its “Reps from max” by one. With a max under 8 or over 20 (legs 30), take the easier or harder version and test again.', it: 'Nel passo Esercizi sposta di uno le sue «Ripetizioni dal massimale». Con un massimale sotto 8 o sopra 20 (gambe 30), passa alla versione più facile o più dura e ritesta.' } },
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
    earlier: settings.earlier.map((item) => ({ ...item, exercise: idOf(item.exercise) })),
    exercises: Object.fromEntries(GROUPS.map((group) => [group, settings.exercises[group].map((item) => ({ ...item, exercise: idOf(item.exercise) }))])) as KBogesSettings['exercises'],
  }),
  replaceExercises,
  firstSets,
  untrained: (settings) => ({ ...settings, earlier: [] }),
  retest: { read: (settings) => ({ exercise: settings.grip, weeks: settings.gripRetestWeeks }), write: (settings, gripRetestWeeks) => ({ ...settings, gripRetestWeeks }) },
  size,
};
