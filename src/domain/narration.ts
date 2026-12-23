import { SIDE_SWITCH_SEC, type MobilitySegment, type MobilitySide } from './mobilityPlan';
import { groupSets } from './setPairs';

export interface NarrationSet {
  /** The exercise's first working set, both sides of it. */
  first?: boolean;
  id: string;
  pairId?: string | null;
  side?: string;
  durationSec: number | null;
  reps: number | null;
  /** Rest after this set, already resolved from the set, the exercise and the defaults. */
  restSec: number;
  done: boolean;
  /** Next interval of a timed block: no preparation before it, a short announcement, a silent rest into it. */
  chained?: boolean;
}

export interface NarrationExercise {
  entryId: string;
  groupId: string | null;
  groupType: string | null;
  unilateralRestMode?: 'side' | 'pair';
  sets: NarrationSet[];
}

/**
 * Restricts a workout's narration inputs to a single exercise entry, keeping its index aligned with
 * the workout's drill list and detaching any superset group so it runs on its own.
 */
export function scopeNarrationToEntry(exercises: readonly NarrationExercise[], entryId: string): NarrationExercise[] {
  return exercises.map((exercise) => (exercise.entryId === entryId
    ? { ...exercise, groupId: null, groupType: null }
    : { ...exercise, groupId: null, groupType: null, sets: [] }));
}

/** Timed unilateral intervals follow the prescribed ID order, including a partially completed pair. */
export function buildTimedSideNarration(
  sets: readonly (NarrationSet & { completedAt?: Date | null })[], stepIndex: number, prepSec: number, now: number,
): MobilitySegment[] {
  const segments: MobilitySegment[] = [];
  const open = sets.flatMap((set, index) => set.done ? [] : [{ set, index }]);
  open.forEach(({ set, index }, position) => {
    const preceding = sets[index - 1];
    if (position === 0 && preceding?.completedAt) {
      const remaining = Math.min(preceding.restSec, Math.ceil((preceding.completedAt.getTime() + preceding.restSec * 1000 - now) / 1000));
      if (remaining > 0) segments.push({ kind: 'rest', stepIndex, durationSec: remaining, brief: true });
    } else if (position > 0) {
      const rest = open[position - 1].set.restSec;
      if (rest > 0) segments.push({ kind: 'rest', stepIndex, durationSec: rest, brief: set.chained });
    }
    if (prepSec > 0 && !set.chained) segments.push({ kind: 'prep', stepIndex, durationSec: prepSec });
    const side = set.side === 'left' || set.side === 'right' ? set.side : null;
    segments.push({ kind: 'work', stepIndex, side, round: index + 1, mode: 'reps', reps: set.reps, durationSec: null, setIds: [set.id], brief: set.chained });
  });
  return segments;
}

/** Seconds of rest between two exercises of a superset, 0 when the superset only rests after a round. The first round can have its own. */
function betweenSeconds(groupType: string | null, first: boolean): number {
  const match = /^superset:between:(\d+)(?::first:(\d+))?$/.exec(groupType ?? '');
  return match ? Number((first ? match[2] : undefined) ?? match[1]) : 0;
}

interface Unit { exerciseIndex: number; sets: NarrationSet[]; setNumber: number; endOfRound: boolean }

/**
 * Order in which the open sets are done: exercises in turn, but a superset goes round by round
 * (A1, B1, A2, B2...). A unilateral pair is one unit with two sides. Completed sets are skipped.
 */
function orderUnits(exercises: readonly NarrationExercise[]): Unit[] {
  const perExercise = exercises.map((exercise) => {
    const all = groupSets(exercise.sets);
    // Only the open sides of a pair are done again; a fully done set or pair is skipped.
    return all.map((sets, position) => ({ sets: sets.filter((set) => !set.done), setNumber: position + 1 })).filter(({ sets }) => sets.length > 0);
  });
  const units: Unit[] = [];
  const doneGroups = new Set<string>();
  exercises.forEach((exercise, exerciseIndex) => {
    const key = exercise.groupId;
    if (!key) {
      perExercise[exerciseIndex].forEach((unit) => units.push({ exerciseIndex, ...unit, endOfRound: true }));
      return;
    }
    if (doneGroups.has(key)) return;
    doneGroups.add(key);
    const members = exercises.map((other, index) => ({ other, index })).filter(({ other }) => other.groupId === key);
    const rounds = Math.max(...members.map(({ index }) => perExercise[index].length));
    for (let round = 0; round < rounds; round += 1) {
      const present = members.filter(({ index }) => perExercise[index][round]);
      present.forEach(({ index }, position) => units.push({ exerciseIndex: index, ...perExercise[index][round], endOfRound: position === present.length - 1 }));
    }
  });
  return units;
}

/**
 * The segments of a hands-free session over a workout's open sets. A preparation of `prepSec` comes
 * before every set and every change of exercise (`firstPrepSec` overrides it for the very first set);
 * it is separate from the rest, which follows the set and keeps its own length (`stepIndex` is the
 * index of the exercise in `exercises`).
 */
export function buildNarrationPlan(
  exercises: readonly NarrationExercise[],
  prepSec: number,
  firstPrepSec?: number,
): MobilitySegment[] {
  const prep = Math.max(0, Math.round(prepSec));
  const firstPrep = firstPrepSec === undefined ? prep : Math.max(0, Math.round(firstPrepSec));
  const units = orderUnits(exercises);
  const segments: MobilitySegment[] = [];
  units.forEach((unit, position) => {
    const exercise = exercises[unit.exerciseIndex];
    const chained = unit.sets.every((set) => set.chained);
    const unitPrep = position === 0 ? firstPrep : prep;
    if (unitPrep > 0 && !chained) segments.push({ kind: 'prep', stepIndex: unit.exerciseIndex, durationSec: unitPrep });
    const sets = [...unit.sets].sort((a, b) => (a.side === 'left' ? -1 : 0) - (b.side === 'left' ? -1 : 0));
    sets.forEach((set, sideIndex) => {
      const hold = set.durationSec != null;
      const side: MobilitySide | null = set.side === 'left' || set.side === 'right' ? set.side : null;
      segments.push({
        kind: 'work',
        stepIndex: unit.exerciseIndex,
        round: unit.setNumber,
        side,
        mode: hold ? 'hold' : 'reps',
        durationSec: hold ? Math.max(1, Math.round(set.durationSec ?? 0)) : null,
        reps: hold ? null : set.reps,
        setIds: [set.id],
        ...(set.chained ? { brief: true } : {}),
      });
      if (sideIndex < sets.length - 1) {
        // The switch is also the preparation for the other side, so it is at least that long.
        if (exercise.unilateralRestMode === 'side' && set.restSec > 0) segments.push({ kind: 'rest', stepIndex: unit.exerciseIndex, durationSec: Math.round(set.restSec) });
        segments.push({ kind: 'switch', stepIndex: unit.exerciseIndex, durationSec: Math.max(SIDE_SWITCH_SEC, prep) });
      }
    });
    const next = units[position + 1];
    if (!next) return;
    const last = sets[sets.length - 1];
    const rest = exercise.groupId && !unit.endOfRound ? betweenSeconds(exercise.groupType, last.first === true) : Math.round(last.restSec);
    const intoChain = next.sets.every((set) => set.chained);
    if (rest > 0) segments.push({ kind: 'rest', stepIndex: next.exerciseIndex, durationSec: rest, ...(intoChain ? { brief: true } : {}) });
  });
  return segments;
}
