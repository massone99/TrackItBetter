import type { Block } from './blocks';
import type { ClusterPrescriptionInput } from './clusterSet';
import type { MaxSize, SetPlan } from './maxSizing';
import type { ProgramCycle } from './programCycle';
import { nextSession, type ProgramGroup, type ProgramLayout, type ProgramStatus } from './programStructure';

import { ESTIMATED_SEC_PER_REP } from './mobilityPlan';
import { isValidRpe } from './rpe';
import { groupSets } from './setPairs';
import { repSeconds } from './tempo';

/** 0 = Sunday … 6 = Saturday, as returned by Date#getDay. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** Monday-first display order. */
export const WEEK_ORDER: readonly Weekday[] = [1, 2, 3, 4, 5, 6, 0];

export interface UserProgramExercise {
  id: string;
  exerciseId: string;
  sets: number;
  /** Reps, seconds or meters depending on the exercise metric; null leaves it open (see `note`). */
  target: number | null;
  /** Free text for the exercise, e.g. "6–8 reps, slow negatives"; copied to the exercise's note in the workout. */
  note?: string | null;
  /** Rest after each set; null or missing means "use the default rest" (per exercise, or Profile). */
  restSeconds?: number | null;
  /** How each rep is done, "30X0" (see domain/tempo); missing uses last time's or the exercise's usual one, null asks for none. */
  tempo?: string | null;
  /** Planned added load for weighted exercises; null or missing means "reuse last time's load". */
  loadKg?: number | null;
  /** Target RPE for every set; null or missing means no target. */
  rpe?: number | null;
  /** Target RPE set by set (index 0 is set 1); when present it wins over `rpe`. */
  rpePerSet?: (number | null)[] | null;
  /**
   * A total to reach (reps, seconds or meters, like `target`) in as many sets as it takes, with
   * self-regulated rest. When set, `sets` is ignored and `target`, if any, is where each set starts.
   */
  totalTarget?: number | null;
  /** Part of the workout this exercise belongs to: warm-up, main work or mobility; null or missing means main work. */
  block?: Block | null;
  /** Optional cluster set prescription (e.g. 2+2+2 with 10s intra-set rest) modeled as a single set. */
  cluster?: ClusterPrescriptionInput | null;
  /** Sets sized from the person's max; `target` is then only a fallback. */
  fromMax?: MaxSize | null;
  /** Set by set: reps (or how far from the max) and share of the load. When present there are as many sets as items. */
  perSet?: SetPlan[] | null;
  /** Every set starts on the clock, this many seconds apart; the rest is what is left (EMOM). */
  everySec?: number | null;
  /** Neighbours with the same mark take turns, set by set, with their own rest in between (a superset). */
  superset?: string | null;
  /** It took the place of another exercise, and its max is tested the next time it comes up. */
  newTest?: NewTest | null;
  /** Its sets go on until the reps of the day are reached, together with the exercises of the workout that have the same mark. */
  dailyReps?: DailyReps | null;
}

/** A number of reps to reach in a workout, shared by the exercises with the same `mark` (a muscle group); see `dailyReps.ts`. */
export interface DailyReps {
  mark: string;
  /** Reps in a workout; null works them out from the maxes of the exercises with this mark in the same week. */
  target: number | null;
  /** What it is worked out from: average sets in a workout, and the largest distance from the max of the rotation. */
  sets: number;
  short: number;
  /** How many exercises of the workout share it. With fewer (one was taken out by hand) the sets are the planned ones: the others must not take its reps too. */
  together?: number;
}

/** A max test that waits for the next workout with the exercise; done as soon as there is a max found after `since` (ISO). */
export interface NewTest {
  since: string;
  /** The sets of that workout, the all-out one first; without them they follow from the exercise's own. */
  sets?: Pick<UserProgramExercise, 'sets' | 'fromMax' | 'perSet' | 'restSeconds'> | null;
}

/** One workout of a program; programs rotate through them in order, on whatever days suit the user. */
export interface UserProgramSession {
  id: string;
  name: string;
  /** Free text for the whole prescribed workout (focus of the day, cues); copied to the workout's notes when it starts. */
  notes?: string | null;
  exercises: UserProgramExercise[];
  /** Group (week, phase, alternatives) this workout belongs to; null or missing: ungrouped. */
  groupId?: string | null;
  /** Progression suggestions while training it; null or missing follows the program. */
  suggestions?: boolean | null;
}

export const CATEGORY_MAX = 40;
export const AUTHOR_MAX = 60;
export const CLUSTER_MAX = 40;

export type ProgramDiscipline = 'strength' | 'mobility';
export const PROGRAM_DISCIPLINES: readonly ProgramDiscipline[] = ['strength', 'mobility'];

export function normalizeField(value: string | null | undefined, max: number): string | null {
  const trimmed = value?.trim().slice(0, max);
  return trimmed ? trimmed : null;
}

export const normalizeCategory = (value: string | null | undefined): string | null => normalizeField(value, CATEGORY_MAX);

export const normalizeAuthor = (value: string | null | undefined): string | null => normalizeField(value, AUTHOR_MAX);

export const normalizeClusterName = (value: string | null | undefined): string | null => normalizeField(value, CLUSTER_MAX);

/** Trims, caps length, and deduplicates cluster names case-insensitively while preserving order. */
export function normalizeClusters(values: readonly string[] | null | undefined): string[] {
  if (!values || values.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const clean = normalizeClusterName(raw);
    if (!clean) continue;
    const key = clean.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export interface UserProgram {
  id: string;
  name: string;
  sessions: UserProgramSession[];
  updatedAt: string;
  /** Optional user-defined category (e.g. "Strength", "Mobility"); null or missing means uncategorized. */
  category?: string | null;
  /** Optional author or coach name (e.g. "Tom Merrick", "Coach"); null or missing means unset. */
  author?: string | null;
  /** Program split: strength vs mobility. Missing defaults via `disciplineOf` (inferred from category or strength). */
  discipline?: ProgramDiscipline;
  /** Custom user-created cluster names (e.g. "bands programs"). */
  clusters?: string[];
  /** Missing means active. */
  status?: ProgramStatus;
  /** Missing means sequence. */
  layout?: ProgramLayout;
  groups?: ProgramGroup[];
  /** Last time a workout of this program was started (ISO); for sorting the list. */
  lastUsedAt?: string | null;
  /** Weekly progression; null or missing means every week is the same. */
  cycle?: ProgramCycle | null;
  /** The author's method the program was generated from and its settings, to tune it again; see `features/programs/methods`. */
  recipe?: ProgramRecipe | null;
  /** Progression suggestions while training its workouts; missing means shown. */
  suggestions?: boolean;
}

export interface ProgramRecipe {
  method: string;
  /** Language of the names it wrote: they must not change, the rotation goes by them. */
  lang: 'en' | 'it';
  /** Read only through the method's own `parse`. */
  settings: unknown;
  /** The order given by hand to the exercises of some workouts, by name: positions in the one the method writes. */
  orders?: Record<string, number[]>;
  /** Max tests planned for exercises that took the place of others, by exercise: since when, and the names of the workouts it can happen in. */
  tests?: Record<string, { since: string; in: string[] }>;
}

/** Resolves a program's discipline, defaulting to 'strength' unless explicitly 'mobility' or categorized as 'mobility'. */
export function disciplineOf(program: Pick<UserProgram, 'discipline' | 'category'>): ProgramDiscipline {
  if (program.discipline === 'mobility' || program.discipline === 'strength') return program.discipline;
  if (program.category?.trim().toLocaleLowerCase() === 'mobility') return 'mobility';
  return 'strength';
}

export type ProgramErrorCode = 'nameMissing' | 'sessionNameMissing' | 'sessionEmpty' | 'invalidValue';

export interface ProgramError {
  code: ProgramErrorCode;
  sessionId?: string;
  exerciseId?: string;
}

export function isTimedMetric(metric: string | undefined): boolean {
  return metric === 'time' || metric === 'time_load';
}

export function isLoadMetric(metric: string | undefined): boolean {
  return metric === 'reps_load' || metric === 'time_load';
}

/** Every problem that stops a program from being saved, in the order they appear on screen. */
export function validateUserProgram(program: Pick<UserProgram, 'name' | 'sessions'>): ProgramError[] {
  const errors: ProgramError[] = [];
  if (!program.name.trim()) errors.push({ code: 'nameMissing' });
  for (const session of program.sessions) {
    if (!session.name.trim()) errors.push({ code: 'sessionNameMissing', sessionId: session.id });
    if (session.exercises.length === 0) errors.push({ code: 'sessionEmpty', sessionId: session.id });
    for (const exercise of session.exercises) {
      if (!isValidPrescription({ ...exercise })) errors.push({ code: 'invalidValue', sessionId: session.id, exerciseId: exercise.id });
    }
  }
  return errors;
}

export const NOTE_MAX = 1000;

export function isValidPrescription(exercise: Partial<UserProgramExercise>): exercise is UserProgramExercise {
  return typeof exercise.id === 'string' && typeof exercise.exerciseId === 'string'
    && Number.isInteger(exercise.sets) && exercise.sets! > 0
    && (exercise.target === null || (Number.isFinite(exercise.target) && exercise.target! > 0))
    && (exercise.note === undefined || exercise.note === null || (typeof exercise.note === 'string' && exercise.note.length <= NOTE_MAX))
    && (exercise.restSeconds === undefined || exercise.restSeconds === null || (Number.isInteger(exercise.restSeconds) && exercise.restSeconds >= 0))
    && (exercise.loadKg === undefined || exercise.loadKg === null || (Number.isFinite(exercise.loadKg) && exercise.loadKg >= 0))
    && (exercise.rpe === undefined || exercise.rpe === null || isValidRpe(exercise.rpe))
    && (exercise.rpePerSet === undefined || exercise.rpePerSet === null || (Array.isArray(exercise.rpePerSet) && exercise.rpePerSet.every((value) => value === null || isValidRpe(value))))
    && (exercise.totalTarget === undefined || exercise.totalTarget === null || (Number.isFinite(exercise.totalTarget) && exercise.totalTarget > 0));
}

/** The planned RPE of set `setIndex` (0-based): the per-set target when the program has one, else the shared one. */
export function targetRpeFor(exercise: Pick<UserProgramExercise, 'rpe' | 'rpePerSet'>, setIndex: number): number | null {
  if (exercise.rpePerSet) return exercise.rpePerSet[setIndex] ?? null;
  return exercise.rpe ?? null;
}

/** Per-set targets resized to `sets` (new sets repeat the last target), so they follow the Sets stepper. */
export function fitRpePerSet(values: readonly (number | null)[], sets: number): (number | null)[] {
  return Array.from({ length: Math.max(1, sets) }, (_, index) => values[index] ?? values[values.length - 1] ?? null);
}

/** Returns a copy with the item at `index` moved by `delta` places; out-of-range moves return the list unchanged. */
export function moveItem<T>(list: readonly T[], index: number, delta: number): T[] {
  const target = index + delta;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return [...list];
  const next = [...list];
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item);
  return next;
}

/** Reps, holds and distances are different measures: a target in one means nothing in another. */
export function measureOf(metric: string | undefined): 'time' | 'distance' | 'reps' {
  return isTimedMetric(metric) ? 'time' : metric === 'distance' ? 'distance' : 'reps';
}

const DEFAULT_TARGET = { time: 30, distance: 100, reps: 8 } as const;

/** A movement freshly added to a workout of a program: one set, no reps decided yet. */
/** What an open target counts as when a duration is estimated. */
export const DEFAULT_TARGET_FOR = (metric: string | undefined): number => DEFAULT_TARGET[measureOf(metric)];

export function newPrescription(exerciseId: string, metric: string | undefined, newId: () => string): UserProgramExercise {
  return { id: newId(), exerciseId, sets: 1, target: null, note: null, restSeconds: null, loadKg: null };
}

/**
 * The same prescription for another exercise: sets and rest stay; the target restarts at the new
 * exercise's default when the measure changes, and a load is kept only if the new exercise carries one.
 */
export function replaceExercise(prescription: UserProgramExercise, exerciseId: string, oldMetric: string | undefined, newMetric: string | undefined): UserProgramExercise {
  const sameMeasure = measureOf(oldMetric) === measureOf(newMetric);
  return {
    ...prescription,
    exerciseId,
    target: prescription.target !== null && sameMeasure ? prescription.target : null,
    ...(prescription.totalTarget != null ? { totalTarget: sameMeasure ? prescription.totalTarget : null } : {}),
    loadKg: isLoadMetric(newMetric) ? prescription.loadKg ?? null : null,
    // A test planned for the old exercise says nothing about the new one.
    ...(prescription.newTest ? { newTest: null } : {}),
    // Reps short of a max, ladders and rep plans mean nothing on another measure.
    ...(sameMeasure ? {} : { fromMax: null, perSet: null, everySec: null, ...(prescription.dailyReps ? { dailyReps: null } : {}), ...(prescription.tempo !== undefined ? { tempo: null } : {}), ...(prescription.cluster ? { cluster: null } : {}) }),
  };
}

/** Copy of a workout with fresh ids. */
export function duplicateSession(session: UserProgramSession, newId: () => string): UserProgramSession {
  return { ...session, id: newId(), exercises: session.exercises.map((exercise) => ({ ...exercise, id: newId() })) };
}

/** Name given to a workout started from a program session; also how the rotation recognises it. */
export function programSessionWorkoutName(program: Pick<UserProgram, 'name'>, session: Pick<UserProgramSession, 'name'>): string {
  return `${program.name} · ${session.name}`;
}

/** The session after the latest one done (`recentWorkoutNames` newest first), wrapping; the first when none was done; null for a program without workouts. */
export function nextSessionInRotation(program: UserProgram, recentWorkoutNames: readonly string[]): UserProgramSession | null {
  return nextSession(program, recentWorkoutNames);
}

/**
 * Programs with a next workout, the one trained most recently first (the one Today puts forward);
 * the others keep their order. Programs never trained follow those that were.
 */
export function programsByRecentUse(programs: readonly UserProgram[], recentWorkoutNames: readonly string[]): { program: UserProgram; session: UserProgramSession }[] {
  const lastUse = (program: UserProgram) => {
    const index = recentWorkoutNames.findIndex((name) => program.sessions.some((session) => programSessionWorkoutName(program, session) === name));
    return index < 0 ? Number.POSITIVE_INFINITY : index;
  };
  return programs
    .filter((program) => (program.status ?? 'active') === 'active')
    .flatMap((program) => { const session = nextSessionInRotation(program, recentWorkoutNames); return session ? [{ program, session, used: lastUse(program) }] : []; })
    .sort((a, b) => a.used - b.used)
    .map(({ program, session }) => ({ program, session }));
}

export function sessionSetCount(session: Pick<UserProgramSession, 'exercises'>): number {
  return session.exercises.reduce((sum, exercise) => sum + exercise.sets, 0);
}

/**
 * Rough length of a day: every set's work (hold seconds, or reps at their tempo, else ESTIMATED_SEC_PER_REP; distance
 * counts as a minute) plus the rest after each set except the last one of the day. Movements without
 * a rest of their own count `defaultRestSec`.
 */
export function estimateSessionSeconds(session: Pick<UserProgramSession, 'exercises'>, metricById: ReadonlyMap<string, string>, defaultRestSec = 90): number {
  let total = 0;
  let lastRest = 0;
  for (const exercise of session.exercises) {
    const metric = metricById.get(exercise.exerciseId);
    const target = exercise.target ?? DEFAULT_TARGET[measureOf(metric)];
    const perRep = repSeconds(exercise.tempo) ?? ESTIMATED_SEC_PER_REP;
    const work = isTimedMetric(metric) ? target : metric === 'distance' ? 60 : target * perRep;
    const rest = exercise.restSeconds ?? defaultRestSec;
    if (exercise.totalTarget != null) {
      // A total goal: the whole amount of work, in as many sets as one set's value fits into it.
      const sets = Math.max(1, Math.ceil(exercise.totalTarget / Math.max(1, target)));
      const totalWork = isTimedMetric(metric) ? exercise.totalTarget : metric === 'distance' ? sets * 60 : exercise.totalTarget * perRep;
      total += totalWork + sets * rest;
      lastRest = rest;
      continue;
    }
    total += exercise.sets * (work + rest);
    lastRest = rest;
  }
  return Math.max(0, total - lastRest);
}

/** Per set loads for a new session: the planned load when set, otherwise last time's load at the same set index (or its last set). */
export function plannedLoads(exercise: Pick<UserProgramExercise, 'sets' | 'loadKg'>, previousLoads: readonly number[]): number[] {
  return Array.from({ length: exercise.sets }, (_, index) => {
    if (exercise.loadKg !== undefined && exercise.loadKg !== null) return exercise.loadKg;
    if (previousLoads.length === 0) return 0;
    return previousLoads[Math.min(index, previousLoads.length - 1)];
  });
}

/** What a logged or in-progress set contributes to a planned exercise. */
export interface WorkoutSetLike {
  pairId?: string | null;
  side?: string;
  kind: string;
  reps: number | null;
  durationSec: number | null;
  distanceM: number | null;
  addedLoadKg: number;
  restSec: number | null;
  targetRpe?: number | null;
  tempo?: string | null;
}

export interface WorkoutExerciseLike {
  exerciseId: string;
  /** The exercise it took the place of during the workout, or when correcting it. */
  switchedFrom?: string | null;
  metric: string;
  notes: string | null;
  totalTarget?: number | null;
  /** The workout's part for this exercise; kept in the program as its block. */
  block?: string | null;
  sets: readonly WorkoutSetLike[];
}

/**
 * A workout turned into a workout of a program: one movement per exercise, as many sets as the
 * working sets done (warm-ups only when there is nothing else), the first set's reps, hold or distance
 * as the target, its load and rest, and the exercise note. A set without a value leaves the target open.
 */
/** The workout's set targets as a program prescription: one shared value when they agree, else per set. */
function rpeTargetsOf(targets: (number | null)[]): Pick<UserProgramExercise, 'rpe' | 'rpePerSet'> {
  if (targets.every((value) => value === null)) return {};
  if (targets.every((value) => value === targets[0])) return { rpe: targets[0] };
  return { rpePerSet: targets };
}

export function sessionFromWorkout(name: string, exercises: readonly WorkoutExerciseLike[], newId: () => string): UserProgramSession {
  return {
    id: newId(),
    name: name.trim(),
    exercises: exercises.map((exercise) => {
      const working = exercise.sets.filter((set) => set.kind !== 'warmup');
      const used = working.length > 0 ? working : exercise.sets;
      const groups = groupSets(used);
      const first = groups[0]?.[0];
      const raw = !first ? null : isTimedMetric(exercise.metric) ? first.durationSec : exercise.metric === 'distance' ? first.distanceM : first.reps;
      const load = first && isLoadMetric(exercise.metric) && first.addedLoadKg !== 0 ? first.addedLoadKg : null;
      return {
        id: newId(),
        exerciseId: exercise.exerciseId,
        block: exercise.block && exercise.block !== 'main' ? (exercise.block as Block) : null,
        sets: Math.max(1, groups.length),
        target: raw && raw > 0 ? raw : null,
        note: exercise.notes?.trim() || null,
        restSeconds: first?.restSec != null && first.restSec >= 0 ? Math.round(first.restSec) : null,
        loadKg: load,
        ...(first?.tempo ? { tempo: first.tempo } : {}),
        ...rpeTargetsOf(groups.map((group) => group[0]?.targetRpe ?? null)),
        ...(exercise.totalTarget != null && exercise.totalTarget > 0 ? { totalTarget: exercise.totalTarget, sets: 1 } : {}),
      };
    }),
  };
}
