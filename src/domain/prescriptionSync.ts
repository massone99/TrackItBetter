import { measureOf, programSessionWorkoutName, replaceExercise, sessionFromWorkout, type UserProgram, type UserProgramExercise, type UserProgramSession, type WorkoutExerciseLike } from './userProgram';

/** How a workout done differs from the prescribed workout it came from; exercises are named by id. */
export type PrescriptionChanges = {
  added: string[];
  removed: string[];
  reordered: boolean;
  /** Same exercise, different number of sets. */
  setsChanged: string[];
  /** Same exercise, different target, load, rest or tempo (only looked at when updating from a past workout). */
  valuesChanged: string[];
};

export type PrescribedMatch = { program: UserProgram; session: UserProgramSession };

/** The prescribed workout a workout was started from, found by its name (the most recently edited program first). */
export function findPrescribedWorkout(programs: readonly UserProgram[], workoutName: string): PrescribedMatch | null {
  const sorted = [...programs].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const program of sorted) {
    const session = program.sessions.find((item) => programSessionWorkoutName(program, item) === workoutName);
    if (session) return { program, session };
  }
  return null;
}

const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/**
 * The existing prescribed workout that saving a workout under `name` would clash with, if any: one
 * with that name in the program it is saved into, or the one the workout was started from when
 * `name` is that workout's name (as shown while training, or as named in its program). Saving as
 * new never touches it; only an explicit "replace" does.
 */
export function findNameClash(
  programs: readonly UserProgram[],
  input: { name: string; programId: string | null; source: PrescribedMatch | null; workoutName: string },
): PrescribedMatch | null {
  const target = input.programId ? programs.find((program) => program.id === input.programId) : undefined;
  const inTarget = target?.sessions.find((session) => sameName(session.name, input.name));
  if (target && inTarget) return { program: target, session: inTarget };
  const { source } = input;
  if (source && (sameName(input.name, input.workoutName) || sameName(input.name, source.session.name) || sameName(input.name, programSessionWorkoutName(source.program, source.session)))) return source;
  return null;
}

/** `name`, or "name (2)", "name (3)"… the first that is not in `taken`. */
export function uniqueSessionName(taken: readonly string[], name: string): string {
  const base = name.trim();
  if (!taken.some((item) => sameName(item, base))) return base;
  for (let n = 2; ; n += 1) {
    const candidate = `${base} (${n})`;
    if (!taken.some((item) => sameName(item, candidate))) return candidate;
  }
}

/** Pairs each exercise with the n-th time it appears, so an exercise done twice matches in order. */
function keyed<T extends { exerciseId: string }>(list: readonly T[]): Map<string, T> {
  const seen = new Map<string, number>();
  return new Map(list.map((item) => {
    const count = (seen.get(item.exerciseId) ?? 0) + 1;
    seen.set(item.exerciseId, count);
    return [`${item.exerciseId}#${count}`, item] as const;
  }));
}

/** The workout's exercises that were actually trained (at least one completed set). */
export function trainedExercises<S extends { completedAt?: Date | null }, T extends { sets: readonly S[] }>(exercises: readonly T[]): T[] {
  return exercises
    .map((exercise) => ({ ...exercise, sets: exercise.sets.filter((set) => set.completedAt) }))
    .filter((exercise) => exercise.sets.length > 0);
}

/** True when the numbers of this exercise are worked out as the program goes, so doing others is not a change to it. */
export const movesByItself = (exercise: UserProgramExercise, progressing: boolean) => progressing || Boolean(exercise.fromMax || exercise.perSet || exercise.cluster || exercise.dailyReps || (exercise.newTest && (exercise.totalTarget != null || exercise.everySec)));

/** `progressing`: the program has a weekly progression, so sets, reps and loads are expected to differ from the plan. */
export function prescriptionChanges(session: UserProgramSession, exercises: readonly WorkoutExerciseLike[], progressing = false): PrescriptionChanges {
  const performed = sessionFromWorkout(session.name, exercises, () => 'x').exercises;
  const planned = keyed(session.exercises);
  const done = keyed(performed);
  const added = [...done].filter(([key]) => !planned.has(key)).map(([, item]) => item.exerciseId);
  const removed = [...planned].filter(([key]) => !done.has(key)).map(([, item]) => item.exerciseId);
  const common = [...done.keys()].filter((key) => planned.has(key));
  const order = (list: readonly UserProgramExercise[]) => [...keyed(list).keys()].filter((key) => common.includes(key));
  const reordered = order(session.exercises).join('|') !== order(performed).join('|');
  const setsChanged = common.filter((key) => !movesByItself(planned.get(key)!, progressing) && (done.get(key)!.totalTarget ? null : done.get(key)!.sets) !== (planned.get(key)!.totalTarget ? null : planned.get(key)!.sets)).map((key) => done.get(key)!.exerciseId);
  // The tempo is not compared: a plan without one follows last time's, and a rule moves it on by itself.
  const valuesChanged = common.filter((key) => {
    const a = planned.get(key)!;
    const b = done.get(key)!;
    if (movesByItself(a, progressing)) return false;
    return (a.target ?? null) !== (b.target ?? null) || (a.loadKg ?? null) !== (b.loadKg ?? null) || (a.restSeconds ?? null) !== (b.restSeconds ?? null);
  }).map((key) => done.get(key)!.exerciseId);
  return { added, removed, reordered, setsChanged, valuesChanged };
}

/** Working sets the program asks of an exercise. */
const plannedSets = (exercise: UserProgramExercise) => exercise.perSet?.length || exercise.sets;

/**
 * The exercises done, to compare with the prescribed workout: without the ones left halfway for another. Their sets
 * stay in the log, but the place in the workout belongs to the one that went on.
 */
export function comparableExercises<S extends { completedAt?: Date | null }, T extends Pick<WorkoutExerciseLike, 'exerciseId' | 'switchedFrom'> & { sets: readonly S[] }>(session: UserProgramSession, exercises: readonly T[]): T[] {
  const trained = trainedExercises<S, T>(exercises);
  return trained.filter((exercise, index) => {
    const next = trained[index + 1];
    if (!next?.switchedFrom || (next.switchedFrom !== exercise.exerciseId && next.switchedFrom !== exercise.switchedFrom)) return true;
    const planned = session.exercises.find((item) => item.exerciseId === next.switchedFrom);
    return planned !== undefined && exercise.sets.length >= plannedSets(planned);
  });
}

/** An exercise of the prescribed workout that another one took the place of, by id. */
export type ExerciseSwap = { from: string; to: string };

/**
 * Which exercises done stand in for a planned one. A replacement made in the workout says so itself. For an exercise
 * removed and another added, it is read from what is missing and what is new: only with the same muscle group and
 * measure, in the same place if there is one.
 */
export function exerciseSwaps(session: UserProgramSession, exercises: readonly WorkoutExerciseLike[], exerciseOf: (exerciseId: string) => { category: string; metric: string } | undefined = () => undefined): ExerciseSwap[] {
  const planned = keyed(session.exercises);
  const done = keyed(sessionFromWorkout(session.name, exercises, () => 'x').exercises);
  /** The exercises only one of the two lists has, each with the last shared one before it. */
  const only = (list: Map<string, UserProgramExercise>, other: Map<string, UserProgramExercise>) => {
    let after = '';
    return [...list].flatMap(([key, item]) => { if (other.has(key)) { after = key; return []; } return [{ id: item.exerciseId, after }]; });
  };
  const switched = exercises.flatMap(({ exerciseId, switchedFrom }) => (switchedFrom && switchedFrom !== exerciseId ? [{ from: switchedFrom, to: exerciseId }] : []));
  const missing = only(planned, done);
  // Still done elsewhere in the workout means it was not replaced, unless the two changed places.
  const swaps = switched.filter(({ from }) => missing.some(({ id }) => id === from) || (session.exercises.some(({ exerciseId }) => exerciseId === from) && switched.some(({ to }) => to === from)));
  const gone = missing.filter(({ id }) => !swaps.some(({ from }) => from === id));
  const fresh = only(done, planned).filter(({ id }) => !swaps.some(({ to }) => to === id));
  const alike = (a: string, b: string) => {
    const [one, other] = [exerciseOf(a), exerciseOf(b)];
    return one !== undefined && other !== undefined && one.category === other.category && measureOf(one.metric) === measureOf(other.metric);
  };
  const pair = (matches: (from: typeof gone[number], to: typeof fresh[number]) => boolean) => {
    for (const from of [...gone]) {
      const to = fresh.find((item) => item.id !== from.id && alike(from.id, item.id) && matches(from, item));
      if (!to) continue;
      swaps.push({ from: from.id, to: to.id });
      gone.splice(gone.indexOf(from), 1);
      fresh.splice(fresh.indexOf(to), 1);
    }
  };
  pair((from, to) => from.after === to.after);
  pair(() => true);
  return swaps.filter((swap, index) => swaps.findIndex((item) => item.from === swap.from) === index);
}

/**
 * The workout with some exercises replaced: each new one keeps the programming of the one it takes the place of, but not
 * its load, note and tempo, which are about that exercise.
 */
export function withSwaps(session: UserProgramSession, swaps: readonly ExerciseSwap[], metricOf: (exerciseId: string) => string | undefined): UserProgramSession {
  const next = new Map(swaps.map((swap) => [swap.from, swap.to]));
  return {
    ...session,
    exercises: session.exercises.map((exercise) => {
      const to = next.get(exercise.exerciseId);
      return to ? { ...replaceExercise(exercise, to, metricOf(exercise.exerciseId), metricOf(to)), loadKg: null, note: null, ...(exercise.tempo ? { tempo: undefined } : {}) } : exercise;
    }),
  };
}

export const hasStructureChange = (changes: PrescriptionChanges) => changes.added.length + changes.removed.length + changes.setsChanged.length > 0 || changes.reordered;

/**
 * The prescribed workout after taking the workout done into it. `structure` follows the exercises, their
 * order and set counts and keeps everything else planned; `values` also takes the targets, loads, rest,
 * RPE and notes done. Name and notes of the prescribed workout stay.
 */
export function applyWorkoutToPrescription(session: UserProgramSession, exercises: readonly WorkoutExerciseLike[], mode: 'structure' | 'values', newId: () => string, progressing = false): UserProgramSession {
  const performed = sessionFromWorkout(session.name, exercises, newId).exercises;
  const planned = keyed(session.exercises);
  const seen = new Map<string, number>();
  const merged = performed.map((item) => {
    const count = (seen.get(item.exerciseId) ?? 0) + 1;
    seen.set(item.exerciseId, count);
    const before = planned.get(`${item.exerciseId}#${count}`);
    if (!before) return item;
    if (movesByItself(before, progressing)) return before;
    // Done freely against a plan that says how: "free" is written down, or the usual tempo would come back.
    if (mode === 'values') return { ...item, id: before.id, ...(item.tempo === undefined && before.tempo !== undefined ? { tempo: null } : {}) };
    return item.totalTarget ? { ...before, totalTarget: item.totalTarget, sets: 1 } : { ...before, sets: item.sets };
  });
  return { ...session, exercises: merged };
}
