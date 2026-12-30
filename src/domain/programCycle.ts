import { blockOf } from './blocks';
import { dailyTarget, splitDaily } from './dailyReps';
import { fitPerSet, resolveLadder, sizeAfterTest, sizeFromMax, sizeOfSet, type EstablishedMax, type MaxSize, type SetPlan } from './maxSizing';
import { awaitsTest } from './newTest';
import { formatTempo, parseTempo, slowerBy } from './tempo';
import { fitRpePerSet, isLoadMetric, measureOf, type UserProgram, type UserProgramExercise, type UserProgramSession } from './userProgram';

/**
 * - `train`: a normal week; the weekly steps add up from one to the next.
 * - `easy`: half the sets, further from the max, no step.
 * - `test`: one all-out set per exercise, which becomes the new max.
 */
export type WeekKind = 'train' | 'easy' | 'test';
export const WEEK_KINDS: readonly WeekKind[] = ['train', 'easy', 'test'];

export interface CycleWeek {
  kind: WeekKind;
  /** Reps to stop short of the max; more than one value takes turns over the workouts of the week. */
  short?: number[] | null;
  /** Sets of each exercise slot over the whole week, shared out over its workouts. */
  weeklySets?: number | null;
  /** The first workout with an exercise sized from the max starts from a new max; the rest of the week trains. */
  retest?: boolean;
  /** Fixed for this week, in place of what the workout says. */
  sets?: number | null;
  target?: number | null;
  total?: number | null;
  restSec?: number | null;
}

/** Added every training week on top of the one before; zero leaves the workout as planned. */
export interface CycleSteps {
  reps: number;
  sets: number;
  loadKg: number;
  /** Seconds taken off the rest. */
  restSec: number;
  /** Seconds added to the lowering of exercises with a tempo. */
  tempoSec: number;
  /** Added to a total goal. */
  total: number;
  /** Reps added workout after workout, one set at a time. */
  dripReps: number;
}

export type CyclePace = 'date' | 'workouts';

/** Where the count starts: at `at` the program was at the start of `week` (0-based) of repeat `round`. */
export interface CycleAnchor { at: string; week: number; round: number }

/** The weekly progression of a program: its weeks in order, then again from the first. */
export interface ProgramCycle {
  weeks: CycleWeek[];
  steps: CycleSteps;
  /** `max` sizes every main exercise from the person's max, unless it says otherwise. */
  sizing: 'planned' | 'max';
  /** Weeks move on with the calendar, or once `perWeek` workouts are done. */
  pace: CyclePace;
  perWeek: number;
  /** Added to the planned loads each time the weeks start over: upper body, and legs. */
  roundLoadKg: number;
  roundLoadLegsKg: number;
  /** Null until the first workout starts it. */
  anchor: CycleAnchor | null;
}

export const NO_STEPS: CycleSteps = { reps: 0, sets: 0, loadKg: 0, restSec: 0, tempoSec: 0, total: 0, dripReps: 0 };
export const MAX_CYCLE_WEEKS = 16;
export const DEFAULT_SHORT = 3;
const EASY_SHORT = 5;
const MAX_SETS = 20;
const DAY = 86_400_000;

/** Weekly hard sets per movement most people grow on. */
export const WEEKLY_SETS_RANGE = { min: 10, max: 20 } as const;

const train = (short?: number[]): CycleWeek => (short ? { kind: 'train', short } : { kind: 'train' });
const repeat = (count: number): CycleWeek[] => Array.from({ length: count }, () => train());

export type CyclePresetId = 'reps' | 'load' | 'sets' | 'density' | 'rotation' | 'rotationShort' | 'linear' | 'custom';

/** Starting points; every one can be changed week by week afterwards. */
export const CYCLE_PRESETS: readonly { id: Exclude<CyclePresetId, 'custom'>; cycle: Pick<ProgramCycle, 'weeks' | 'sizing'> & { steps: CycleSteps } }[] = [
  { id: 'reps', cycle: { sizing: 'planned', weeks: [...repeat(5), { kind: 'easy' }], steps: { ...NO_STEPS, reps: 1 } } },
  { id: 'load', cycle: { sizing: 'planned', weeks: [...repeat(5), { kind: 'easy' }], steps: { ...NO_STEPS, loadKg: 2.5 } } },
  { id: 'sets', cycle: { sizing: 'planned', weeks: [...repeat(4), { kind: 'easy' }], steps: { ...NO_STEPS, sets: 1 } } },
  { id: 'density', cycle: { sizing: 'planned', weeks: repeat(4), steps: { ...NO_STEPS, restSec: 10 } } },
  { id: 'rotationShort', cycle: { sizing: 'max', weeks: [train([3, 4, 5]), train([2, 3, 4]), { kind: 'test' }], steps: NO_STEPS } },
  { id: 'rotation', cycle: { sizing: 'max', weeks: [train([3, 4]), train([2, 4]), train([2, 3]), train([1, 4]), train([1, 3]), { kind: 'test' }], steps: NO_STEPS } },
  { id: 'linear', cycle: { sizing: 'max', weeks: [train([5]), train([4]), train([3]), train([2]), train([1]), { kind: 'test' }], steps: NO_STEPS } },
];

export function newCycle(preset: Exclude<CyclePresetId, 'custom'>, workoutsPerWeek: number): ProgramCycle {
  const { cycle } = CYCLE_PRESETS.find((item) => item.id === preset)!;
  return {
    weeks: cycle.weeks.map((week) => ({ ...week })),
    steps: { ...cycle.steps },
    sizing: cycle.sizing,
    pace: 'date',
    perWeek: Math.min(14, Math.max(1, workoutsPerWeek)),
    roundLoadKg: 0,
    roundLoadLegsKg: 0,
    anchor: null,
  };
}

export interface CycleState {
  /** 0-based position in `weeks`. */
  week: number;
  round: number;
  /** Training weeks before this one in the round: how many times the weekly steps have been added. */
  step: number;
  /** Workouts already done this week. */
  doneThisWeek: number;
  /** When this week began; null before the first workout. */
  weekStart: Date | null;
  /** First day of the next week; null when it depends on workouts. */
  nextWeekOn: Date | null;
}

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
/** Whole days between two local days; rounding absorbs the hour of a clock change. */
const daysBetween = (from: Date, to: Date) => Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / DAY);

export function trainingWeeksBefore(weeks: readonly CycleWeek[], week: number): number {
  return weeks.slice(0, week).filter((item) => item.kind === 'train').length;
}

/** Where a program is in its progression, from the starts of its finished workouts (any order). */
export function cycleState(cycle: ProgramCycle, doneAt: readonly Date[], now: Date): CycleState {
  const { anchor } = cycle;
  const length = Math.max(1, cycle.weeks.length);
  if (!anchor) return { week: 0, round: 0, step: 0, doneThisWeek: 0, weekStart: null, nextWeekOn: null };
  const from = new Date(anchor.at);
  const done = doneAt.filter((date) => date.getTime() >= from.getTime()).sort((a, b) => a.getTime() - b.getTime());
  let elapsed: number;
  let weekStart: Date;
  let doneThisWeek: number;
  if (cycle.pace === 'date') {
    elapsed = Math.max(0, Math.floor(daysBetween(from, now) / 7));
    // The first week starts with its first workout, the others at midnight.
    weekStart = elapsed === 0 ? from : addDays(from, elapsed * 7);
    doneThisWeek = done.filter((date) => date.getTime() >= weekStart.getTime()).length;
  } else {
    elapsed = Math.floor(done.length / cycle.perWeek);
    weekStart = elapsed === 0 ? from : new Date(done[elapsed * cycle.perWeek - 1].getTime() + 1);
    doneThisWeek = done.length % cycle.perWeek;
  }
  const position = anchor.week + elapsed;
  const week = position % length;
  return {
    week,
    round: anchor.round + Math.floor(position / length),
    step: trainingWeeksBefore(cycle.weeks, week),
    doneThisWeek,
    weekStart,
    nextWeekOn: cycle.pace === 'date' ? addDays(from, (elapsed + 1) * 7) : null,
  };
}

/** The same progression put at the start of `week`, from `now`; the repeat it is in stays. */
export function goToWeek(cycle: ProgramCycle, week: number, round: number, now: Date): ProgramCycle {
  return { ...cycle, anchor: { at: now.toISOString(), week, round } };
}

/**
 * The progression after its weeks or pace were edited, still in the week it was in (`week` when that moved) and
 * with the workouts already done this week still counted.
 */
export function keepPlace(cycle: ProgramCycle, state: CycleState, week = state.week): ProgramCycle {
  if (!cycle.anchor || !state.weekStart) return cycle;
  return { ...cycle, anchor: { at: state.weekStart.toISOString(), week: Math.min(cycle.weeks.length - 1, Math.max(0, week)), round: state.round } };
}

export interface ResolvedPrescription extends UserProgramExercise {
  /** Value of each set, when they are not all `target`. */
  setTargets?: (number | null)[];
  /** Load of each set in kg, when the plan works it out; null leaves it to last time. */
  setLoads?: (number | null)[];
  /** The weekly progression decides the tempo. */
  tempoStepped?: boolean;
  /** One all-out set, which becomes the max. */
  test?: boolean;
  /** The size and the max the sets come from, to explain them. */
  sizedFrom?: { size: MaxSize; max: number } | null;
  /** The sets follow the daily rep target: its reps, shared by the exercises with this mark. */
  daily?: { mark: string; target: number; /** Reps of a full set. */ full: number } | null;
}

/** A max this recent is good: a workout that opens with a max test goes straight to the sets after it. */
export const FRESH_MAX_DAYS = 14;

export interface ResolveContext {
  now?: Date;
  maxes: ReadonlyMap<string, EstablishedMax>;
  metricOf: (exerciseId: string) => string | undefined;
  /** Legs take their own load increase at each repeat. */
  isLegs?: (exerciseId: string) => boolean;
}

/** Sets of the `ordinal`-th workout (0-based) when `total` a week are shared out over `workouts`. */
export function shareWeeklySets(total: number, workouts: number, ordinal: number): number {
  const per = Math.floor(total / workouts);
  return Math.max(1, per + (ordinal % workouts < total % workouts ? 1 : 0));
}

const roundLoad = (kg: number) => Math.round(kg * 2) / 2;

function resolveExercise(exercise: UserProgramExercise, context: ResolveContext, cycle: ProgramCycle | null, state: CycleState | null, workouts: number): ResolvedPrescription {
  const metric = context.metricOf(exercise.exerciseId);
  const max = context.maxes.get(exercise.exerciseId) ?? null;
  const main = blockOf(exercise.block) === 'main';
  if (exercise.cluster) {
    const cluster = resolveLadder(exercise.cluster, max?.value ?? null);
    const easy = main && cycle && state && cycle.weeks[state.week]?.kind === 'easy';
    return { ...exercise, cluster, sets: easy ? Math.ceil(exercise.sets / 2) : exercise.sets };
  }
  const week = main && cycle && state ? cycle.weeks[state.week] ?? null : null;
  const steps = week && week.kind !== 'test' ? cycle!.steps : NO_STEPS;
  const step = state?.step ?? 0;
  const easy = week?.kind === 'easy';
  // An easy week keeps the level of the training week before it.
  const added = easy ? Math.max(0, step - 1) : step;
  const roundLoadKg = week && state ? state.round * (context.isLegs?.(exercise.exerciseId) ? cycle!.roundLoadLegsKg : cycle!.roundLoadKg) : 0;

  if (exercise.totalTarget != null) {
    const total = (week?.total ?? exercise.totalTarget) + (week?.total == null ? steps.total * added : 0);
    return { ...exercise, totalTarget: easy ? Math.max(1, Math.round(total / 2)) : total, ...restOf(exercise, week, steps, added), ...tempoOf(exercise, steps, added) };
  }

  const canMeasure = metric !== 'distance';
  const inherited: MaxSize | null = week && cycle!.sizing === 'max' && canMeasure ? { kind: 'short', by: DEFAULT_SHORT } : null;
  const sized = canMeasure ? exercise.fromMax ?? inherited : null;

  // One all-out set, then sets sized from it.
  if (sized && exercise.perSet?.some((plan) => plan.test)) {
    const rest = exercise.perSet.filter((plan) => !plan.test);
    const fresh = !exercise.perSet.some((plan) => plan.always) && Boolean(max && context.now && context.now.getTime() - new Date(max.at).getTime() < FRESH_MAX_DAYS * DAY);
    if (fresh && rest.length > 0) {
      const due = resolveExercise({ ...exercise, perSet: rest, sets: rest.length }, context, cycle, state, workouts);
      if (cycle || !max || sized.kind === 'max') return due;
      const under = (value: number | null) => (value === null ? null : Math.max(1, Math.min(value, Math.round(max.value) - 1)));
      return { ...due, target: under(due.target), ...(due.setTargets ? { setTargets: due.setTargets.map(under) } : {}) };
    }
    const setTargets = exercise.perSet.map((_, index) => (max ? sizeAfterTest(sizeOfSet(exercise, index)!, max.value, metric) : null));
    return { ...exercise, sets: setTargets.length, target: setTargets[0], setTargets, loadKg: isLoadMetric(metric) ? exercise.loadKg ?? max?.loadKg ?? null : exercise.loadKg, test: true };
  }

  // A max is needed before anything can be sized from it, and again when the week asks for a new one.
  const measuredThisWeek = Boolean(max && state?.weekStart && new Date(max.at).getTime() >= state.weekStart.getTime());
  const wantsTest = canMeasure && !measuredThisWeek && (week?.kind === 'test' || (week?.retest === true && sized !== null && sized.kind !== 'max'));
  if (wantsTest || (sized && sized.kind !== 'max' && !max)) {
    return {
      ...exercise,
      sets: 1,
      // Only a real max is a number to beat.
      target: max?.value ?? null,
      loadKg: isLoadMetric(metric) ? max?.loadKg ?? exercise.loadKg ?? null : exercise.loadKg,
      perSet: null,
      rpePerSet: null,
      test: true,
      ...(exercise.rpePerSet ? { rpe: exercise.rpe ?? null } : {}),
    };
  }

  let sets = week?.sets ?? exercise.sets;
  if (week?.weeklySets && state && cycle && sized?.kind !== 'max') sets = shareWeeklySets(week.weeklySets, cycle.perWeek, state.doneThisWeek);
  else if (week?.sets == null && !exercise.perSet) sets = Math.min(MAX_SETS, sets + steps.sets * added);
  if (easy) sets = Math.max(1, Math.ceil(sets / 2));

  const plans = exercise.perSet ? fitPerSet(exercise.perSet, exercise.perSet.length && !easy ? exercise.perSet.length : sets) : null;
  if (plans) sets = plans.length;

  let size = sized;
  if (size?.kind === 'short') {
    const turns = week?.short?.length ? week.short : null;
    if (turns && state) size = { kind: 'short', by: turns[state.doneThisWeek % turns.length] };
    if (easy) size = { kind: 'short', by: Math.max(EASY_SHORT, size.by) };
  }

  const baseLoad = isLoadMetric(metric) ? exercise.loadKg ?? (sized ? max?.loadKg ?? null : null) : null;
  const load = baseLoad === null ? null : roundLoad(baseLoad + steps.loadKg * added + roundLoadKg);

  // One rep more in one set, workout after workout: the sets fill up from the first.
  const laps = state && cycle ? Math.floor((trainingWeeksBefore(cycle.weeks, state.week) * cycle.perWeek + state.doneThisWeek) / Math.max(1, workouts)) : 0;
  const drip = steps.dripReps * laps;

  const values = Array.from({ length: sets }, (_, index): number | null => {
    const plan = plans?.[index];
    const full = plan?.loadPct == null || plan.loadPct >= 100;
    const extra = Math.floor(drip / sets) + (index < drip % sets ? 1 : 0);
    if (size && max) {
      const own = week?.short?.length && size.kind === 'short' ? size : sizeOfSet({ fromMax: size, perSet: plans }, index)!;
      return sizeFromMax(own, max.value, metric) + (own.kind === 'max' ? 0 : extra);
    }
    if (size) return null;
    const base = week?.target ?? (plan ? plan.value : exercise.target);
    if (base === null) return null;
    // Lighter ramp-up sets keep their reps; only the sets at full load progress.
    return week?.target != null || !full ? base : base + steps.reps * added + extra;
  });
  const loads = plans?.some((plan) => plan.loadPct != null)
    ? plans.map((plan) => (load === null ? null : roundLoad((load * (plan.loadPct ?? 100)) / 100)))
    : null;
  const same = values.every((value) => value === values[0]);
  const resolved: ResolvedPrescription = {
    ...exercise,
    sets,
    target: values[0] ?? null,
    ...(isLoadMetric(metric) ? { loadKg: load } : {}),
    ...(exercise.rpePerSet ? { rpePerSet: fitRpePerSet(exercise.rpePerSet, sets) } : {}),
    ...restOf(exercise, week, steps, added),
    ...tempoOf(exercise, steps, added),
    ...(same ? {} : { setTargets: values }),
    ...(loads ? { setLoads: loads } : {}),
  };
  if (size && max) resolved.sizedFrom = { size, max: max.value };
  // All-out sets measure the max every time they are done.
  if (size?.kind === 'max') { resolved.test = true; if (!max) resolved.target = null; }
  return resolved;
}

function restOf(exercise: UserProgramExercise, week: CycleWeek | null, steps: CycleSteps, added: number): Pick<UserProgramExercise, 'restSeconds'> | Record<string, never> {
  if (week?.restSec != null) return { restSeconds: week.restSec };
  if (!steps.restSec || exercise.restSeconds == null || exercise.restSeconds <= 0) return {};
  return { restSeconds: Math.max(Math.min(15, exercise.restSeconds), exercise.restSeconds - steps.restSec * added) };
}

/** The lowering a little slower each training week; a program that does this is followed over last time's tempo. */
function tempoOf(exercise: UserProgramExercise, steps: CycleSteps, added: number): Pick<ResolvedPrescription, 'tempo' | 'tempoStepped'> {
  const tempo = steps.tempoSec > 0 ? parseTempo(exercise.tempo) : null;
  return tempo ? { tempo: formatTempo(slowerBy(tempo, 'down', steps.tempoSec * added)), tempoStepped: true } : {};
}

/**
 * An exercise the first time after it took the place of another: an all-out set, also when its max is recent, then the
 * sets that go with it. Where a max test was planned already, that one is the test.
 */
function firstTime(planned: UserProgramExercise, resolve: (exercise: UserProgramExercise) => ResolvedPrescription, max: number | null): ResolvedPrescription {
  // Sets asked by feel, with no number from the max, and the note that says how, do not go with an all-out set.
  const byFeel = planned.rpe != null && !planned.fromMax;
  const exercise: UserProgramExercise = { ...planned, rpe: null, rpePerSet: null, ...(byFeel ? { note: null } : {}) };
  if (exercise.perSet?.some((plan) => plan.test)) return resolve({ ...exercise, perSet: exercise.perSet.map((plan) => (plan.test ? { ...plan, always: true } : plan)) });
  if (exercise.newTest?.sets) return resolve({ ...exercise, ...exercise.newTest.sets });
  const allOut: UserProgramExercise = { ...exercise, sets: 1, target: null, fromMax: { kind: 'max' }, perSet: null, cluster: null, totalTarget: null, everySec: null };
  // A cluster, a total or sets on the clock have no single set to go all out in.
  if (exercise.cluster || exercise.totalTarget != null || exercise.everySec) return resolve(allOut);
  const due = resolve(exercise);
  if (due.test) return due;
  // The rest of the workout stays, one set shorter: sized from the test, or with the numbers written.
  const opening: SetPlan = { value: null, test: true, always: true };
  const size = exercise.fromMax ?? due.sizedFrom?.size;
  if (size && size.kind !== 'max') {
    const own = exercise.perSet ?? Array.from({ length: due.sets }, (): SetPlan => ({ value: size.kind === 'short' ? size.by : size.percent }));
    return resolve({ ...exercise, fromMax: size, perSet: [opening, ...own.slice(1)] });
  }
  const values = due.setTargets ?? Array.from({ length: due.sets }, () => due.target);
  return { ...due, target: max, setTargets: [max, ...values.slice(1)], perSet: [opening, ...values.slice(1).map((value): SetPlan => ({ value }))], test: true };
}

/** Whether anything in the workout has to be worked out before it can be shown or started. */
export function needsResolving(program: Pick<UserProgram, 'cycle'>, session: Pick<UserProgramSession, 'exercises'>): boolean {
  return Boolean(program.cycle) || session.exercises.some((exercise) => exercise.fromMax || exercise.perSet || exercise.cluster?.ladder || exercise.newTest || exercise.dailyReps);
}

/** A workout of the program as it is due now: this week's numbers, sized from the person's maxes. */
export function resolveSession(program: Pick<UserProgram, 'cycle' | 'sessions'>, session: UserProgramSession, context: ResolveContext, state: CycleState | null): UserProgramSession & { exercises: ResolvedPrescription[] } {
  const cycle = program.cycle ?? null;
  const resolve = (exercise: UserProgramExercise) => resolveExercise(exercise, context, cycle, cycle ? state : null, program.sessions.length);
  // Done twice in one workout, it is tested the first time only.
  const tested = new Set<string>();
  const exercises = session.exercises.map((exercise) => {
    if (!awaitsTest(exercise, context.maxes) || context.metricOf(exercise.exerciseId) === 'distance' || tested.has(exercise.exerciseId)) return resolve(exercise);
    tested.add(exercise.exerciseId);
    return firstTime(exercise, resolve, context.maxes.get(exercise.exerciseId)?.value ?? null);
  });
  // Easy and test weeks have their own sets.
  const trains = !cycle || !state || cycle.weeks[state.week]?.kind === 'train';
  return { ...session, exercises: trains ? toDailyTarget(program, session, exercises, context) : exercises };
}

/**
 * Exercises that share a daily rep target get the sets that reach it. As long as one of them is being tested, or a max the
 * target is worked out from is missing, the planned sets are done instead.
 */
function toDailyTarget(program: Pick<UserProgram, 'sessions'>, session: UserProgramSession, exercises: ResolvedPrescription[], context: ResolveContext): ResolvedPrescription[] {
  const marks = new Set(exercises.flatMap((exercise) => (exercise.dailyReps ? [exercise.dailyReps.mark] : [])));
  return [...marks].reduce((list, mark) => {
    const parts = list.filter((exercise) => exercise.dailyReps?.mark === mark);
    const { target, together = 1, ...rule } = parts[0].dailyReps!;
    const usable = parts.length >= together && parts.every((exercise) => !exercise.test && !exercise.cluster && !exercise.perSet && !exercise.everySec && exercise.totalTarget == null && exercise.target !== null && measureOf(context.metricOf(exercise.exerciseId)) === 'reps');
    if (!usable) return list;
    let total = target;
    if (total === null) {
      const week = program.sessions.filter((item) => (item.groupId ?? null) === (session.groupId ?? null));
      const pool = new Set([...week.flatMap((item) => item.exercises), ...parts].filter((exercise) => exercise.dailyReps?.mark === mark).map((exercise) => exercise.exerciseId));
      const maxes = [...pool].map((id) => context.maxes.get(id)?.value);
      if (!maxes.every((value) => value !== undefined)) return list;
      total = dailyTarget(maxes, rule);
    }
    const split = splitDaily(total, parts.map((exercise) => ({ reps: exercise.target!, sets: exercise.sets })));
    return list.map((exercise) => {
      const values = split[parts.indexOf(exercise)];
      if (!values) return exercise;
      const { setTargets: _, ...rest } = exercise;
      return {
        ...rest, sets: values.length, target: values[0], daily: { mark, target: total, full: exercise.target! },
        ...(values.some((value) => value !== values[0]) ? { setTargets: values } : {}),
        ...(exercise.rpePerSet ? { rpePerSet: fitRpePerSet(exercise.rpePerSet, values.length) } : {}),
      };
    });
  }, exercises);
}

/** State of the first workout of `week` in the current repeat, to preview it. */
export function stateAtWeek(cycle: ProgramCycle, week: number, round = 0, ordinal = 0): CycleState {
  return { week, round, step: trainingWeeksBefore(cycle.weeks, week), doneThisWeek: ordinal, weekStart: null, nextWeekOn: null };
}

/** Exercises of the program whose sets are sized from a max. */
export function exercisesFromMax(program: Pick<UserProgram, 'cycle' | 'sessions'>, metricOf: (exerciseId: string) => string | undefined): string[] {
  const ids = new Set<string>();
  const tests = program.cycle?.sizing === 'max';
  for (const session of program.sessions) {
    for (const exercise of session.exercises) {
      if (metricOf(exercise.exerciseId) === 'distance') continue;
      const inherited = tests && blockOf(exercise.block) === 'main' && !exercise.cluster && exercise.totalTarget == null;
      if (exercise.fromMax || exercise.cluster?.ladder === 'max' || inherited || exercise.newTest) ids.add(exercise.exerciseId);
    }
  }
  return [...ids];
}

const clampNumber = (value: unknown, min: number, max: number, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback);
const optionalInt = (value: unknown, min: number, max: number): number | null => (typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : null);

function parseWeek(value: unknown): CycleWeek | null {
  if (!value || typeof value !== 'object') return null;
  const week = value as Partial<CycleWeek>;
  if (!WEEK_KINDS.includes(week.kind as never)) return null;
  const short = Array.isArray(week.short) ? week.short.flatMap((item) => { const parsed = optionalInt(item, 0, 10); return parsed === null ? [] : [parsed]; }).slice(0, 7) : [];
  const out: CycleWeek = { kind: week.kind! };
  if (short.length > 0) out.short = short;
  for (const [key, min, max] of [['weeklySets', 1, 100], ['sets', 1, MAX_SETS], ['target', 1, 3600], ['total', 1, 5000], ['restSec', 0, 3600]] as const) {
    const parsed = optionalInt(week[key], min, max);
    if (parsed !== null) out[key] = parsed;
  }
  if (week.retest === true) out.retest = true;
  return out;
}

/** Reads a stored or imported progression; null when it has no usable week. */
export function parseCycle(value: unknown): ProgramCycle | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Partial<ProgramCycle>;
  const weeks = (Array.isArray(item.weeks) ? item.weeks : []).map(parseWeek).filter((week): week is CycleWeek => week !== null).slice(0, MAX_CYCLE_WEEKS);
  if (weeks.length === 0) return null;
  const steps = (item.steps ?? {}) as Partial<CycleSteps>;
  const anchor = item.anchor && typeof item.anchor.at === 'string' && Number.isFinite(Date.parse(item.anchor.at))
    ? { at: item.anchor.at, week: clampNumber(item.anchor.week, 0, weeks.length - 1, 0), round: Math.round(clampNumber(item.anchor.round, 0, 1000, 0)) }
    : null;
  return {
    weeks,
    steps: {
      reps: clampNumber(steps.reps, 0, 50, 0),
      sets: clampNumber(steps.sets, 0, 5, 0),
      loadKg: clampNumber(steps.loadKg, 0, 50, 0),
      restSec: clampNumber(steps.restSec, 0, 120, 0),
      tempoSec: Math.round(clampNumber(steps.tempoSec, 0, 5, 0)),
      total: clampNumber(steps.total, 0, 500, 0),
      dripReps: clampNumber(steps.dripReps, 0, 10, 0),
    },
    sizing: item.sizing === 'max' ? 'max' : 'planned',
    pace: item.pace === 'workouts' ? 'workouts' : 'date',
    perWeek: Math.round(clampNumber(item.perWeek, 1, 14, 3)),
    roundLoadKg: clampNumber(item.roundLoadKg, 0, 50, 0),
    roundLoadLegsKg: clampNumber(item.roundLoadLegsKg, 0, 50, 0),
    anchor,
  };
}
