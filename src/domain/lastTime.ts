import type { SetBand } from './equipment';
import { groupSets } from './setPairs';
import { repSeconds } from './tempo';

/** What the comparison needs from a set, current or from last time. */
export interface ComparableSet {
  pairId?: string | null;
  side?: string;
  kind?: string;
  completedAt?: Date | null;
  reps: number | null;
  durationSec: number | null;
  distanceM: number | null;
  addedLoadKg?: number;
  restSec?: number | null;
  formRating?: number | null;
  romRating?: number | null;
  rpe?: number | null;
  tempo?: string | null;
  /** Bands on the set; with `assistKg` null they are bands whose kg are unknown. */
  bands?: readonly SetBand[];
  assistKg?: number | null;
}

/** This session against last time; `now` is null until there is something to compare (no set done, no rating). */
export interface Pairing { now: number | null; last: number }

export interface LastTimeComparison {
  /** Reps (seconds for holds, metres for distance) summed over the working sets. */
  total: Pairing | null;
  /** Average rest set on the working sets, in seconds. */
  rest: Pairing | null;
  /** Average form rating of the sets, 1–5. */
  form: Pairing | null;
  /** Average range-of-motion rating of the sets, 1–5. */
  rom: Pairing | null;
  /** Average RPE of the sets; only when every set has one (last time; and today, for `now`). */
  rpe: Pairing | null;
  /** Average seconds a rep takes at the tempo of the sets; only when every set has one (last time; and today, for `now`). */
  tempo: Pairing | null;
  /** Average band assistance in kg (a set without bands counts 0); null when no set used bands. */
  assist: Pairing | null;
  /** Some set used a band whose kg are unknown and the strength order cannot compare them either. */
  assistUnknown: boolean;
  /** Without kg, help from the bands compared set by set through the strength order; null when not needed or not possible. */
  assistOrder: 'less' | 'same' | 'more' | null;
  /**
   * The mini PRs: more in total, less rest, better form, better ROM, the same work at a slower tempo, and the same work at a lower average RPE
   * (every set done with the same reps or time and load as last time, no faster, rest no longer, form and ROM no worse).
   */
  improved: { total: boolean; rest: boolean; form: boolean; rom: boolean; rpe: boolean; tempo: boolean; assist: boolean };
  /** Regressions worth flagging. Only form and ROM: total and rest fill up during the workout, so "less so far" is not one. */
  worse: { form: boolean; rom: boolean };
}

export const amountOf = (set: ComparableSet, metric: string) =>
  metric === 'time' || metric === 'time_load' ? set.durationSec : metric === 'distance' ? set.distanceM : set.reps;

/** One value per working set; an L/R pair counts once, as the mean of its sides (like the statistics). */
export function perSet(sets: readonly ComparableSet[], value: (set: ComparableSet) => number | null | undefined): number[] {
  return groupSets(sets.filter((set) => set.kind !== 'warmup')).flatMap((group) => {
    const values = group.map(value).filter((item): item is number => item != null && Number.isFinite(item));
    return values.length ? [values.reduce((sum, item) => sum + item, 0) / values.length] : [];
  });
}

/** The mean of one value per working set, or null unless every working set has it. */
function fullMean(sets: readonly ComparableSet[], value: (set: ComparableSet) => number | null | undefined): number | null {
  const groups = groupSets(sets.filter((set) => set.kind !== 'warmup'));
  if (groups.length === 0 || groups.some((group) => group.some((set) => value(set) == null))) return null;
  return mean(perSet(sets, value));
}

const sameValues = (a: number[], b: number[]) => a.length === b.length && a.every((value, index) => Math.abs(value - b[index]) < 1e-6);

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const mean = (values: number[]) => (values.length ? sum(values) / values.length : null);

/**
 * How this session of an exercise compares with the last one. Form is the average rating of the sets. "Now" counts only completed sets, so it
 * fills up during the workout; total passes last time once it is beaten. A set without a rest of its
 * own uses `defaultRest` (the rest the app applies to it).
 */
export function compareWithLast(
  current: readonly ComparableSet[],
  previous: readonly ComparableSet[] | null,
  metric: string,
  options: { defaultRest: number; compareBands?: (a: readonly SetBand[], b: readonly SetBand[]) => -1 | 0 | 1 | null },
): LastTimeComparison {
  const done = current.filter((set) => set.completedAt);
  const restOf = (set: ComparableSet) => set.restSec ?? options.defaultRest;
  const totalNow = perSet(done, (set) => amountOf(set, metric));
  const totalLast = previous ? perSet(previous, (set) => amountOf(set, metric)) : [];
  const total = previous && totalLast.length ? { now: round(sum(totalNow)), last: round(sum(totalLast)) } : null;
  const restNow = mean(perSet(done, restOf));
  const restLast = previous ? mean(perSet(previous, restOf)) : null;
  // A comparison exists as soon as last time has a value, so the strip keeps its shape while sets get done.
  const rest = restLast !== null ? { now: restNow === null ? null : Math.round(restNow), last: Math.round(restLast) } : null;
  const formNow = mean(perSet(done, (set) => set.formRating));
  const formLast = previous ? mean(perSet(previous, (set) => set.formRating)) : null;
  const form = formLast !== null ? { now: formNow === null ? null : round(formNow), last: round(formLast) } : null;
  const romNow = mean(perSet(done, (set) => set.romRating));
  const romLast = previous ? mean(perSet(previous, (set) => set.romRating)) : null;
  const rom = romLast !== null ? { now: romNow === null ? null : round(romNow), last: round(romLast) } : null;
  const rpeLast = previous ? fullMean(previous, (set) => set.rpe) : null;
  const rpeNow = done.length ? fullMean(done, (set) => set.rpe) : null;
  const rpe = rpeLast !== null ? { now: rpeNow === null ? null : round(rpeNow), last: round(rpeLast) } : null;
  const tempoLast = previous ? fullMean(previous, (set) => repSeconds(set.tempo)) : null;
  const tempoNow = done.length ? fullMean(done, (set) => repSeconds(set.tempo)) : null;
  const tempo = tempoLast !== null ? { now: tempoNow === null ? null : round(tempoNow), last: round(tempoLast) } : null;
  const faster = tempo !== null && (tempo.now === null || tempo.now < tempo.last);
  const banded = (set: ComparableSet) => (set.bands?.length ?? 0) > 0;
  const assistOf = (set: ComparableSet) => (banded(set) ? set.assistKg ?? null : 0);
  const workingLast = (previous ?? []).filter((set) => set.kind !== 'warmup');
  const anyBands = done.some(banded) || workingLast.some(banded);
  const kgMissing = anyBands && [...done, ...workingLast].some((set) => set.kind !== 'warmup' && banded(set) && set.assistKg == null);
  // Without kg, the strength order compares the bands set by set (an L/R pair counts once).
  const firstOfEach = (sets: readonly ComparableSet[]) => groupSets(sets.filter((set) => set.kind !== 'warmup')).map((group) => group[0]);
  const orderSteps = kgMissing && previous && options.compareBands
    ? firstOfEach(done).slice(0, firstOfEach(previous).length).map((set, index) => options.compareBands!(set.bands ?? [], firstOfEach(previous)[index].bands ?? []))
    : null;
  const assistOrder = !orderSteps || orderSteps.length === 0 || orderSteps.some((step) => step === null) ? null
    : orderSteps.every((step) => step === 0) ? 'same'
      : orderSteps.every((step) => step! <= 0) ? 'less'
        : orderSteps.every((step) => step! >= 0) ? 'more' : null;
  const assistUnknown = kgMissing && assistOrder === null && !(orderSteps?.length === 0);
  const assistLast = previous && anyBands && !kgMissing ? mean(perSet(previous, assistOf)) : null;
  const assistNow = anyBands && !kgMissing ? mean(perSet(done, assistOf)) : null;
  const assist = assistLast !== null ? { now: assistNow === null ? null : round(assistNow), last: round(assistLast) } : null;
  const working = current.filter((set) => set.kind !== 'warmup');
  const sameWork = previous !== null && working.length > 0 && working.every((set) => set.completedAt)
    && sameValues(perSet(done, (set) => amountOf(set, metric)), totalLast)
    && sameValues(perSet(done, (set) => set.addedLoadKg ?? 0), perSet(previous, (set) => set.addedLoadKg ?? 0))
    && (kgMissing ? assistOrder === 'same' : sameValues(perSet(done, (set) => assistOf(set) ?? 0), perSet(previous, (set) => assistOf(set) ?? 0)));
  const improvedRest = rest !== null && rest.now !== null && rest.now < rest.last;
  const improvedForm = form !== null && form.now !== null && form.now > form.last;
  const worseForm = form !== null && form.now !== null && form.now < form.last;
  const improvedRom = rom !== null && rom.now !== null && rom.now > rom.last;
  const worseRom = rom !== null && rom.now !== null && rom.now < rom.last;
  return {
    total,
    rest,
    form,
    rom,
    rpe,
    tempo,
    assist,
    assistUnknown,
    assistOrder,
    improved: {
      total: total !== null && total.now !== null && total.now > total.last,
      rest: improvedRest,
      form: improvedForm,
      rom: improvedRom,
      // Less help from the bands for the work done is progress; it fills up like the total.
      assist: working.every((set) => set.completedAt) && ((assist !== null && assist.now !== null && assist.now < assist.last) || assistOrder === 'less'),
      tempo: sameWork && tempo !== null && tempo.now !== null && tempo.now > tempo.last,
      rpe: sameWork && !faster && rpe !== null && rpe.now !== null && rpe.now < rpe.last
        && (rest === null || rest.now === null || rest.now <= rest.last) && !worseForm && !worseRom,
    },
    worse: { form: worseForm, rom: worseRom },
  };
}

const round = (value: number) => Math.round(value * 10) / 10;

/** The numbers of one exercise in one session, over its completed working sets (an L/R pair counts once). */
export interface SessionStats {
  /** Reps, seconds or metres summed. */
  total: number | null;
  /** The biggest single set (reps, seconds or metres). */
  best: number | null;
  sets: number;
  warmups: number;
  /** Average rest in seconds, a set without its own rest using `defaultRest`. */
  rest: number | null;
  /** Averages of the sets that have a value. */
  rpe: number | null;
  form: number | null;
  rom: number | null;
  /** Reps × added load, for loaded rep work; null without load. */
  volumeKg: number | null;
}

export function sessionStats(sets: readonly ComparableSet[], metric: string, defaultRest: number): SessionStats {
  const done = sets.filter((set) => set.completedAt !== null);
  const amounts = perSet(done, (set) => amountOf(set, metric));
  const loaded = metric !== 'time' && metric !== 'time_load' && metric !== 'distance' && done.some((set) => set.kind !== 'warmup' && (set.addedLoadKg ?? 0) > 0);
  return {
    total: amounts.length ? round(sum(amounts)) : null,
    best: amounts.length ? round(Math.max(...amounts)) : null,
    sets: groupSets(done.filter((set) => set.kind !== 'warmup')).length,
    warmups: groupSets(done.filter((set) => set.kind === 'warmup')).length,
    rest: (() => { const value = mean(perSet(done, (set) => set.restSec ?? defaultRest)); return value === null ? null : Math.round(value); })(),
    rpe: (() => { const value = mean(perSet(done, (set) => set.rpe)); return value === null ? null : round(value); })(),
    form: (() => { const value = mean(perSet(done, (set) => set.formRating)); return value === null ? null : round(value); })(),
    rom: (() => { const value = mean(perSet(done, (set) => set.romRating)); return value === null ? null : round(value); })(),
    volumeKg: loaded ? round(sum(perSet(done, (set) => (set.reps ?? 0) * Math.max(0, set.addedLoadKg ?? 0)))) : null,
  };
}
