import { applyWorkoutToPrescription, comparableExercises, exerciseSwaps, findNameClash, findPrescribedWorkout, hasStructureChange, prescriptionChanges, trainedExercises, uniqueSessionName, withSwaps } from '../prescriptionSync';
import type { UserProgram, UserProgramSession, WorkoutExerciseLike } from '../userProgram';

const set = (reps: number, over = {}) => ({ id: `s${reps}`, kind: 'working', side: 'both', pairId: null, reps, durationSec: null, distanceM: null, addedLoadKg: 0, restSec: 90, completedAt: new Date(), ...over });
const ex = (exerciseId: string, sets: ReturnType<typeof set>[]) => ({ exerciseId, metric: 'reps', notes: null, sets }) as unknown as WorkoutExerciseLike & { sets: ReturnType<typeof set>[] };
const session: UserProgramSession = {
  id: 'a', name: 'Push', exercises: [
    { id: 'p1', exerciseId: 'pushup', sets: 3, target: 10, restSeconds: 60, rpe: 8 },
    { id: 'p2', exerciseId: 'dip', sets: 3, target: 8 },
  ],
};
const program: UserProgram = { id: 'prog', name: 'PPL', sessions: [session], updatedAt: '2026-01-01' };
let n = 0;
const newId = () => `n${++n}`;

describe('prescription sync', () => {
  it('finds the prescribed workout by the workout name', () => {
    expect(findPrescribedWorkout([program], 'PPL · Push')?.session.id).toBe('a');
    expect(findPrescribedWorkout([program], 'Workout')).toBeNull();
  });

  it('sees no structure change when the workout matches', () => {
    const done = [ex('pushup', [set(10), set(10), set(10)]), ex('dip', [set(8), set(8), set(8)])];
    expect(hasStructureChange(prescriptionChanges(session, done))).toBe(false);
  });

  it('sees added, removed, reordered and set count changes', () => {
    const done = [ex('dip', [set(8), set(8)]), ex('pushup', [set(10), set(10), set(10)]), ex('row', [set(5)])];
    const changes = prescriptionChanges(session, done);
    expect(changes.added).toEqual(['row']);
    expect(changes.reordered).toBe(true);
    expect(changes.setsChanged).toEqual(['dip']);
    expect(prescriptionChanges(session, [ex('pushup', [set(10), set(10), set(10)])]).removed).toEqual(['dip']);
  });

  it('structure mode keeps what was planned, values mode takes what was done', () => {
    const done = [ex('pushup', [set(12), set(12)]), ex('row', [set(6)])];
    const structure = applyWorkoutToPrescription(session, done, 'structure', newId);
    expect(structure.exercises.map((e) => [e.exerciseId, e.sets])).toEqual([['pushup', 2], ['row', 1]]);
    expect(structure.exercises[0]).toMatchObject({ id: 'p1', target: 10, restSeconds: 60, rpe: 8 });
    const values = applyWorkoutToPrescription(session, done, 'values', newId);
    expect(values.exercises[0]).toMatchObject({ id: 'p1', target: 12, sets: 2 });
    expect(values.name).toBe('Push');
  });

  it('drops exercises with no completed set', () => {
    const skipped = ex('dip', [set(8, { completedAt: null })]);
    expect(trainedExercises([ex('pushup', [set(10)]), skipped]).map((e) => e.exerciseId)).toEqual(['pushup']);
  });
});

describe('saving a workout under a name that already exists', () => {
  const source = { program, session };
  const other: UserProgram = { id: 'other', name: 'Legs', updatedAt: '2026-01-02', sessions: [{ id: 'l', name: 'Squat day', exercises: [{ id: 'l1', exerciseId: 'squat', sets: 3, target: 5 }] }] };

  it('clashes with the workout it was started from when the name is the same, however it is written', () => {
    const clash = (name: string) => findNameClash([program, other], { name, programId: null, source, workoutName: 'PPL · Push' });
    expect(clash('PPL · Push')?.session.id).toBe('a');
    expect(clash('push')?.session.id).toBe('a');
    expect(clash(' PPL · push ')?.session.id).toBe('a');
    expect(clash('Push B')).toBeNull();
  });

  it('clashes with a workout of that name in the program it goes into, and only there', () => {
    expect(findNameClash([program, other], { name: 'Squat day', programId: 'other', source: null, workoutName: 'Workout' })?.session.id).toBe('l');
    expect(findNameClash([program, other], { name: 'Squat day', programId: 'prog', source: null, workoutName: 'Workout' })).toBeNull();
    expect(findNameClash([program, other], { name: 'Squat day', programId: null, source: null, workoutName: 'Workout' })).toBeNull();
  });

  it('gives a free name next to the original', () => {
    expect(uniqueSessionName(['Push'], 'Push')).toBe('Push (2)');
    expect(uniqueSessionName(['Push', 'Push (2)'], 'push')).toBe('push (3)');
    expect(uniqueSessionName(['Pull'], 'Push')).toBe('Push');
    expect(uniqueSessionName([], '  Push ')).toBe('Push');
  });

  describe('which exercise took the place of another', () => {
    const known: Record<string, { category: string; metric: string }> = {
      ring: { category: 'push', metric: 'reps' }, bar: { category: 'push', metric: 'reps' }, pike: { category: 'push', metric: 'reps' }, pull: { category: 'pull', metric: 'reps' },
      chin: { category: 'pull', metric: 'reps' }, squat: { category: 'legs', metric: 'reps' }, hang: { category: 'pull', metric: 'time' }, bridge: { category: 'mobility', metric: 'reps' },
    };
    const find = (id: string) => known[id];
    const plan = (...ids: string[]): UserProgramSession => ({ id: 's', name: 'Day', exercises: ids.map((exerciseId, index) => ({ id: `${index}`, exerciseId, sets: 3, target: 8 })) });
    /** "bar<ring": bar took the place of ring in the workout; "ring:1": one set done. */
    const did = (...items: string[]) => items.map((item) => {
      const [, id, count, from] = /^(\w+)(?::(\d))?(?:<(\w+))?$/.exec(item)!;
      return { ...ex(id, Array.from({ length: Number(count ?? 3) }, () => set(8))), switchedFrom: from ?? null };
    });

    it('takes a replacement made in the workout as it is, also with another group or measure', () => {
      expect(exerciseSwaps(plan('ring', 'pull', 'squat'), did('bar<ring', 'pull', 'squat'), find)).toEqual([{ from: 'ring', to: 'bar' }]);
      expect(exerciseSwaps(plan('ring', 'pull', 'squat'), did('ring', 'pull', 'bridge<squat'), find)).toEqual([{ from: 'squat', to: 'bridge' }]);
      expect(exerciseSwaps(plan('ring', 'pull'), did('pull<ring', 'ring<pull'), find)).toEqual([{ from: 'ring', to: 'pull' }, { from: 'pull', to: 'ring' }]);
      // The one replaced was an extra: the planned one is still there. Or the program has the new one already.
      expect(exerciseSwaps(plan('ring', 'pull'), did('ring', 'pull', 'bar<ring'), find)).toEqual([]);
      expect(exerciseSwaps(plan('bar', 'pull'), did('bar<ring', 'pull'), find)).toEqual([]);
    });

    it('reads one removed and one added by place, muscle group and measure', () => {
      expect(exerciseSwaps(plan('ring', 'pull', 'squat'), did('chin', 'bar', 'squat'), find)).toEqual([{ from: 'ring', to: 'bar' }, { from: 'pull', to: 'chin' }]);
      expect(exerciseSwaps(plan('ring', 'pull', 'squat'), did('pull', 'squat', 'bar'), find)).toEqual([{ from: 'ring', to: 'bar' }]);
    });

    it('does not take a skipped exercise and an extra one for a swap', () => {
      expect(exerciseSwaps(plan('ring', 'pull', 'hang'), did('ring', 'pull', 'chin'), find)).toEqual([]);
      expect(exerciseSwaps(plan('ring', 'pull', 'hang'), did('ring', 'chin'), find)).toEqual([{ from: 'pull', to: 'chin' }]);
      expect(exerciseSwaps(plan('ring', 'pull', 'squat'), did('ring', 'pull', 'bridge'), find)).toEqual([]);
      expect(exerciseSwaps(plan('ring', 'pull'), did('ring', 'pull', 'bar'), find)).toEqual([]);
      expect(exerciseSwaps(plan('ring', 'pull'), did('pull', 'ring'), find)).toEqual([]);
    });

    it('leaves out an exercise given up halfway for another, not one done in full', () => {
      const ids = (session: UserProgramSession, items: ReturnType<typeof did>) => comparableExercises(session, items.map((item) => ({ ...item, sets: item.sets.map((one) => ({ ...one, completedAt: new Date() })) }))).map((item) => item.exerciseId);
      expect(ids(plan('ring', 'pull'), did('ring:1', 'bar:2<ring', 'pull'))).toEqual(['bar', 'pull']);
      expect(ids(plan('ring', 'pull'), did('ring:1', 'bar:1<ring', 'pike:1<ring', 'pull'))).toEqual(['pike', 'pull']);
      // Once the program has the new one, the old sets are still no change to it.
      expect(ids(plan('bar', 'pull'), did('ring:1', 'bar:2<ring', 'pull'))).toEqual(['bar', 'pull']);
      expect(ids(plan('ring', 'pull'), did('ring:3', 'bar<ring', 'pull'))).toEqual(['ring', 'bar', 'pull']);
    });

    it('hands on numbers worked out from the max, not the load and note of the old exercise', () => {
      const sized: UserProgramSession = { ...plan('ring', 'pull'), exercises: [{ id: '0', exerciseId: 'ring', sets: 3, target: null, fromMax: { kind: 'short', by: 3 }, restSeconds: 90, loadKg: 10, note: 'Elbows in' }] };
      const [next] = applyWorkoutToPrescription(withSwaps(sized, [{ from: 'ring', to: 'bar' }], () => 'reps_load'), did('bar'), 'values', newId).exercises;
      expect(next).toMatchObject({ exerciseId: 'bar', sets: 3, target: null, fromMax: { kind: 'short', by: 3 }, restSeconds: 90, loadKg: null, note: null });
    });
  });
});

describe('the tempo of a workout done', () => {
  const plan = (tempo?: string | null) => ({ id: 's', name: 'Day', exercises: [{ id: 'e', exerciseId: 'dip', sets: 1, target: 5, restSeconds: null, loadKg: null, ...(tempo === undefined ? {} : { tempo }) }] });
  const done = (tempo: string | null) => [{ exerciseId: 'dip', metric: 'reps', notes: null, sets: [{ kind: 'working', side: 'both', completedAt: new Date(), reps: 5, durationSec: null, distanceM: null, addedLoadKg: 0, restSec: null, tempo }] }] as unknown as Parameters<typeof prescriptionChanges>[1];
  it('alone never asks to update the program', () => {
    for (const tempo of [undefined, null, '30X0']) expect(prescriptionChanges(plan(tempo), done('40X0')).valuesChanged).toEqual([]);
  });
  it('goes into the plan with the rest, "free" included', () => {
    const after = (tempo: string | null | undefined, did: string | null) => applyWorkoutToPrescription(plan(tempo), done(did), 'values', () => 'x').exercises[0].tempo;
    expect(after('30X0', '40X0')).toBe('40X0');
    expect(after(null, null)).toBeNull();
    expect(after('30X0', null)).toBeNull();
    expect(after(undefined, null)).toBeUndefined();
  });
});
