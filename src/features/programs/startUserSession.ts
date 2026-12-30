import type { SetBand } from '../../domain/equipment';
import { buildClusterSet, clusterTargetDurationSec, clusterTargetReps } from '../../domain/clusterSet';
import { isLoadMetric, isTimedMetric, plannedLoads, programSessionWorkoutName, targetRpeFor, type UserProgram, type UserProgramSession } from '../../domain/userProgram';
import { sizeOfSet, type MaxSize } from '../../domain/maxSizing';
import { needsResolving, type ResolvedPrescription } from '../../domain/programCycle';
import { hasTempo } from '../../domain/progressionMethods';
import { getExerciseById } from '../exercises/repository';
import { getAllExerciseRules } from '../progressions/exerciseRules';
import { readExerciseTempo } from '../tempo/exerciseTempo';
import { writeEmomConfig } from '../session/emomPlan';
import { dueSession } from './dueNow';
import { loadDueContext } from './loadDue';
import { markMaxTests } from './maxes';
import { markDailyReps } from '../session/dailyReps';
import { planNote } from './planNote';
import { updateUserProgram } from './userPrograms';
import { addPlannedEntries, convertToPastWorkout, deleteWorkout, getLastSameWorkoutSets, getPreviousPerformance, startWorkout, type PlannedEntry, type PlannedSet } from '../session/repository';

type PreviousProgramSet = {
  tempo?: string | null;
  reps: number | null;
  durationSec: number | null;
  distanceM: number | null;
  addedLoadKg: number;
  rpe?: number | null;
  note?: string | null;
  pairId?: string | null;
  side?: string;
  kind?: 'warmup' | 'working';
  bands?: SetBand[];
  assistKg?: number | null;
};

/** Previous-performance rows were historically side-less; retain that format as a fallback. */
function previousForSide(sets: readonly PreviousProgramSet[], setIndex: number, side: string | undefined, unilateral: boolean): PreviousProgramSet | undefined {
  if (!unilateral || !side) return sets[setIndex];
  const hasSideData = sets.some((set) => set.side === 'left' || set.side === 'right' || set.pairId);
  if (!hasSideData) return sets[setIndex];
  const sideSets = sets.filter((set) => set.side === side);
  return sideSets[setIndex];
}

type Prescription = ResolvedPrescription;
type KnownPrescription = { prescription: Prescription; metric: string; unilateral: boolean };

/** The prescriptions whose exercise still exists, with how that exercise is measured. */
async function knownPrescriptions(prescriptions: readonly Prescription[]): Promise<KnownPrescription[]> {
  const found = await Promise.all(prescriptions.map(async (prescription): Promise<KnownPrescription | null> => {
    const exercise = await getExerciseById(prescription.exerciseId);
    return exercise ? { prescription, metric: exercise.metric, unilateral: exercise.unilateral === true } : null;
  }));
  const known = found.filter((item): item is KnownPrescription => item !== null);
  if (known.length === 0) throw new Error('None of the movements of this workout exist any more.');
  return known;
}

/**
 * Starts a workout named `name` from a list of prescriptions (a day of a self-made program or of a
 * template): every movement gets exactly the planned number of sets and rest. When the same workout
 * (same name) was done before, each set starts from what was done in it at the same position and
 * side: reps, time or distance and load. Otherwise sets take the target, and weighted movements the
 * planned load, or the load used last time when the plan leaves it open. Movements that no longer exist in the library are skipped. If the workout cannot be built,
 * nothing is left behind: a half-made workout would stay open and block starting any other. Returns
 * the new workout id.
 */
export async function startPrescribedWorkout(name: string, prescriptions: readonly Prescription[], notes?: string | null, fromPlan = false): Promise<string> {
  const known = await knownPrescriptions(prescriptions);
  const workoutId = await startWorkout(name, notes);
  try {
    const entries = await fillWorkout(workoutId, known, name, fromPlan);
    await markDailyReps(workoutId, known.map(({ prescription }, index) => ({ entryId: entries[index], ...prescription })));
    await markMaxTests(workoutId, prescriptions.filter((item) => item.test).map((item) => item.exerciseId), followUps(prescriptions));
  } catch (error) {
    await deleteWorkout(workoutId).catch(() => undefined);
    throw error;
  }
  return workoutId;
}

/** Exercises that open with a max test: the size of each set, for every time the exercise comes up (null where it is not tested). */
function followUps(prescriptions: readonly Prescription[]): Map<string, (MaxSize[] | null)[]> {
  const opens = (item: Prescription) => Boolean(item.test && item.perSet?.some((plan) => plan.test));
  const found = new Map<string, (MaxSize[] | null)[]>();
  for (const { exerciseId } of prescriptions.filter(opens)) {
    found.set(exerciseId, prescriptions.filter((item) => item.exerciseId === exerciseId).map((item) => (opens(item) ? item.perSet!.map((_, index) => sizeOfSet(item, index)!) : null)));
  }
  return found;
}

/**
 * Starts one day of a self-made program with this week's numbers; see `startPrescribedWorkout`. The first
 * workout of a program with a weekly progression also starts its first week.
 */
export async function startUserProgramSession(program: UserProgram, session: UserProgramSession): Promise<string> {
  const now = new Date();
  const due = needsResolving(program, session) ? dueSession(program, session, await loadDueContext([program], undefined, now)) : session;
  const workoutId = await startPrescribedWorkout(programSessionWorkoutName(program, session), due.exercises, session.notes, due !== session);
  // The Programs list sorts and picks its "in progress" program by this; failing to note it must not undo the start.
  await updateUserProgram(program.id, (current) => ({
    lastUsedAt: now.toISOString(),
    ...(current.cycle && !current.cycle.anchor ? { cycle: { ...current.cycle, anchor: { at: now.toISOString(), week: 0, round: 0 } } } : {}),
  })).catch(() => undefined);
  return workoutId;
}

/**
 * Logs one day of a program as a session that already happened: the same sets, targets and loads
 * as starting it, all marked done, starting at `startedAt`. Returns the finished workout's id.
 */
export async function logPastUserProgramSession(program: UserProgram, session: UserProgramSession, startedAt: Date, minutes: number): Promise<string> {
  const due = needsResolving(program, session) ? dueSession(program, session, await loadDueContext([program])) : session;
  const known = await knownPrescriptions(due.exercises);
  const workoutId = await startWorkout(programSessionWorkoutName(program, session), session.notes);
  try {
    await fillWorkout(workoutId, known, programSessionWorkoutName(program, session), due !== session);
    await convertToPastWorkout(workoutId, startedAt, minutes);
  } catch (error) {
    await deleteWorkout(workoutId).catch(() => undefined);
    throw error;
  }
  return workoutId;
}

/** The value a new set starts from before the plan fills it in, as `addSet` would. */
function initialValues(metric: string): Pick<PlannedSet[number], 'reps' | 'durationSec' | 'distanceM'> {
  if (isTimedMetric(metric)) return { reps: null, durationSec: 10, distanceM: null };
  if (metric === 'distance') return { reps: null, durationSec: null, distanceM: 10 };
  return { reps: 8, durationSec: null, distanceM: null };
}

/**
 * The tempo a set starts with. The plan says how to do it; an exercise that progresses by tempo goes on from last time
 * instead, unless the program slows it down week by week. Without either, last time's, then the exercise's usual one.
 */
function tempoToDo(plan: Pick<ResolvedPrescription, 'exerciseId' | 'tempo' | 'tempoStepped'>, last: string | null, latest: string | null, progresses: boolean): string | null {
  // The rule suggests its next step from the latest workout with the exercise, whichever that was: start there too.
  if (progresses && latest && !plan.tempoStepped) return latest;
  return plan.tempo !== undefined ? plan.tempo : last ?? readExerciseTempo(plan.exerciseId);
}

/** Builds every set in memory from the plan and last time, then writes them in one transaction. */
async function fillWorkout(workoutId: string, known: readonly KnownPrescription[], name?: string, fromPlan = false): Promise<string[]> {
  const previous = await getPreviousPerformance(known.map(({ prescription }) => prescription.exerciseId), workoutId);
  const sameWorkout = name ? await getLastSameWorkoutSets(name, workoutId) : new Map<string, PreviousProgramSet[]>();
  const rules = await getAllExerciseRules();
  const planned: PlannedEntry[] = known.map(({ prescription, metric, unilateral }) => {
    const previousSets = (previous.get(prescription.exerciseId)?.sets ?? []) as PreviousProgramSet[];
    const loads = isLoadMetric(metric) ? plannedLoads(prescription, previousSets.map((set) => set.addedLoadKg)) : [];
    const sides = unilateral ? (['left', 'right'] as const) : (['both'] as const);
    const sameAll = (sameWorkout.get(prescription.exerciseId) ?? []) as PreviousProgramSet[];
    const sameWarmups = sameAll.filter((set) => set.kind === 'warmup');
    // At least one set, as an exercise added to a workout always has.
    // A total goal starts with one set; the next ones are added as the sets get done.
    const sets = Array.from({ length: prescription.totalTarget != null ? 1 : Math.max(1, prescription.sets) }, (_, setIndex): PlannedSet => sides.map((side) => {
      const values = { ...initialValues(metric) };
      const last = previousForSide(previousSets, setIndex, unilateral ? side : undefined, unilateral);
      const target = prescription.setTargets ? prescription.setTargets[setIndex] ?? null : prescription.target;
      if (target !== null) {
        if (isTimedMetric(metric)) values.durationSec = target;
        else if (metric === 'distance') values.distanceM = target;
        else values.reps = target;
      } else if (last) {
        // An open target starts from last time's set at the same position and side, when there is one.
        if (isTimedMetric(metric) && last.durationSec != null) values.durationSec = last.durationSec;
        else if (metric === 'distance' && last.distanceM != null) values.distanceM = last.distanceM;
        else if (!isTimedMetric(metric) && metric !== 'distance' && last.reps != null) values.reps = last.reps;
      }
      // Last time this very workout was done wins over the plan: the set at the same position and
      // side, else the last one logged for that side (the plan may now have more sets).
      const sameSets = sameAll.filter((set) => set.kind !== 'warmup');
      const sideSets = unilateral && sameSets.some((set) => set.side === side) ? sameSets.filter((set) => set.side === side) : sameSets;
      const repeat = previousForSide(sameSets, setIndex, unilateral ? side : undefined, unilateral) ?? sideSets[sideSets.length - 1];
      // The latest workout with the exercise, whichever it was; a set it did not have goes on like its last one.
      const latest = last ?? previousSets.filter((set) => set.kind !== 'warmup' && (!unilateral || !set.side || set.side === side || set.side === 'both')).at(-1);
      // A plan that changes week by week, or comes from the max, is followed instead.
      if (repeat && !(fromPlan && target !== null)) {
        if (isTimedMetric(metric) && repeat.durationSec != null) values.durationSec = repeat.durationSec;
        else if (metric === 'distance' && repeat.distanceM != null) values.distanceM = repeat.distanceM;
        else if (!isTimedMetric(metric) && metric !== 'distance' && repeat.reps != null) values.reps = repeat.reps;
      }
      // An all-out set with no max yet starts empty: a made-up number logged with one tap would become the max.
      // A hold always does: a timer with a target would stop at the old max.
      const allOut = !prescription.perSet?.length || prescription.perSet[setIndex]?.test === true || !prescription.perSet.some((plan) => plan.test);
      if (prescription.test && (target === null || (isTimedMetric(metric) && allOut))) { values.reps = null; values.durationSec = null; }
      const plannedCluster = prescription.cluster
        ? buildClusterSet(prescription.cluster, isTimedMetric(metric) ? 'time' : 'reps')
        : null;
      if (plannedCluster) {
        if (isTimedMetric(metric)) values.durationSec = clusterTargetDurationSec(plannedCluster);
        else if (metric !== 'distance') values.reps = clusterTargetReps(plannedCluster);
      }
      const plannedLoad = fromPlan ? prescription.setLoads?.[setIndex] ?? prescription.loadKg ?? null : null;
      const load = plannedLoad !== null ? plannedLoad : repeat && loads.length > 0 ? repeat.addedLoadKg : prescription.loadKg != null ? prescription.loadKg : (last?.addedLoadKg ?? (loads.length > 0 ? loads[setIndex] : undefined));
      return {
        side,
        ...values,
        addedLoadKg: load != null && loads.length > 0 ? load : 0,
        // Without a rest of its own the set keeps none, and the exercise's or Profile's rest applies.
        restSec: prescription.perSet?.[setIndex]?.restSec ?? prescription.restSeconds ?? null,
        targetRpe: targetRpeFor(prescription, setIndex),
        tempo: hasTempo(metric) ? tempoToDo(prescription, (repeat ?? latest)?.tempo ?? null, latest?.tempo ?? null, rules.get(prescription.exerciseId)?.method === 'tempo') : null,
        bands: repeat?.bands,
        assistKg: repeat?.assistKg,
        cluster: plannedCluster,
      };
    }));
    // The warm-ups of last time come first, one per warm-up then (not with a total goal).
    const sided = unilateral && sameWarmups.some((set) => set.side === 'left' || set.side === 'right');
    const warmupCount = prescription.totalTarget != null ? 0 : sided ? Math.max(sameWarmups.filter((set) => set.side === 'left').length, sameWarmups.filter((set) => set.side === 'right').length) : sameWarmups.length;
    const warmups = Array.from({ length: warmupCount }, (_, setIndex): PlannedSet => sides.map((side) => {
      const warm = previousForSide(sameWarmups, setIndex, unilateral ? side : undefined, unilateral);
      const values = { ...initialValues(metric) };
      if (warm) {
        if (isTimedMetric(metric) && warm.durationSec != null) values.durationSec = warm.durationSec;
        else if (metric === 'distance' && warm.distanceM != null) values.distanceM = warm.distanceM;
        else if (!isTimedMetric(metric) && metric !== 'distance' && warm.reps != null) values.reps = warm.reps;
      }
      return { side, ...values, addedLoadKg: warm && loads.length > 0 ? warm.addedLoadKg : 0, restSec: null, targetRpe: null, kind: 'warmup', bands: warm?.bands, assistKg: warm?.assistKg };
    }));
    sets.unshift(...warmups);
    if (prescription.everySec && metric !== 'distance') {
      const first = sets[sets.length - 1]?.[0];
      const field = isTimedMetric(metric) ? 'durationSec' : 'reps';
      // The EMOM timer opens with the plan already in it.
      writeEmomConfig(prescription.exerciseId, field, { rounds: sets.length, intervalSec: prescription.everySec, target: Math.max(1, first?.[field] ?? 1) });
    }
    return { exerciseId: prescription.exerciseId, notes: planNote(prescription, metric), totalTarget: prescription.totalTarget ?? null, block: prescription.block ?? null, superset: prescription.superset ?? null, supersetRestSec: prescription.restSeconds ?? 0, supersetFirstRestSec: prescription.perSet?.[0]?.restSec ?? undefined, sets };
  });
  return addPlannedEntries(workoutId, planned);
}
