import { compareWithLast } from '../lastTime';
import { evaluateExerciseRule, sanitizeExerciseRule } from '../progressionMethods';
import { cleanTempo, nextTempo, parseTempo, repSeconds, sharedTempo, TEMPO_PRESETS, tempoLadder } from '../tempo';
import { estimateSessionSeconds, replaceExercise } from '../userProgram';

describe('reading and writing a tempo', () => {
  it('takes the usual ways of writing it and writes it one way', () => {
    for (const text of ['30x0', '3-0-X-0', ' 3/0/0/0 ', '3 0 x 0', '3000']) expect(cleanTempo(text)).toBe('30X0');
    expect(cleanTempo('10-0-X-0')).toBe('10-0-X-0');
    expect(parseTempo('2121')).toEqual({ down: 2, bottom: 1, up: 2, top: 1 });
    for (const { tempo } of TEMPO_PRESETS) expect(cleanTempo(tempo)).toBe(tempo);
  });
  it('refuses what is not one', () => {
    for (const value of ['', '30X', 'X0X0', '30X00', '30-0-X-0', 'slow', null, 3010]) expect(cleanTempo(value)).toBeNull();
  });
  it('knows how long a rep takes, an explosive lift being a second', () => {
    expect(repSeconds('30X0')).toBe(4);
    expect(repSeconds('2020')).toBe(4);
    expect(repSeconds(null)).toBeNull();
  });
  it('shares a tempo only when every set has the same', () => {
    expect(sharedTempo([{ tempo: '30X0' }, { tempo: '30X0' }])).toBe('30X0');
    expect(sharedTempo([{ tempo: '30X0' }, { tempo: null }])).toBeNull();
    expect(sharedTempo([])).toBeNull();
  });
});

describe('progressing by tempo', () => {
  const rule = { phase: 'down', stepSec: 1, maxSec: 5 } as const;
  it('slows the chosen part from the fastest set of last time, up to the limit', () => {
    expect(nextTempo(['41X0', '31X0', null], rule)).toEqual({ kind: 'slow_tempo', nextTempo: '41X0' });
    expect(nextTempo(['40X0'], { ...rule, stepSec: 3 })).toMatchObject({ nextTempo: '50X0' });
    expect(nextTempo(['50X0'], rule)).toEqual({ kind: 'tempo_at_cap', tempo: '50X0', maxSec: 5 });
    expect(nextTempo(['30X0'], { ...rule, phase: 'up' })).toMatchObject({ nextTempo: '3020' });
    expect(nextTempo([null], { ...rule, phase: 'bottom' })).toEqual({ kind: 'slow_tempo', nextTempo: '11X0' });
  });
  it('lists its steps', () => {
    expect(tempoLadder(rule)).toEqual(['20X0', '30X0', '40X0', '50X0']);
    expect(tempoLadder({ phase: 'up', stepSec: 2, maxSec: 4 })).toEqual(['1030', '1040']);
  });
  it('is for reps only, and waits while form is poor', () => {
    expect(evaluateExerciseRule({ method: 'tempo' }, { metric: 'time', sets: [{ durationSec: 30 }] })).toBeNull();
    expect(evaluateExerciseRule({ method: 'tempo' }, { metric: 'reps', sets: [{ reps: 8, tempo: '30X0', formRating: 2 }] })).toMatchObject({ kind: 'consolidate_form' });
  });
  it('keeps its settings and drops wrong ones', () => {
    expect(sanitizeExerciseRule({ method: 'tempo', tempoPhase: 'bottom', tempoStepSec: 2, tempoMaxSec: 99 })).toEqual({ method: 'tempo', tempoPhase: 'bottom', tempoStepSec: 2, tempoMaxSec: 20 });
    expect(sanitizeExerciseRule({ method: 'tempo', tempoPhase: 'sideways' })).toEqual({ method: 'tempo' });
  });
});

describe('tempo against last time', () => {
  const set = (tempo: string | null, reps = 8, rpe = 8) => ({ kind: 'working', completedAt: new Date(), reps, durationSec: null, distanceM: null, tempo, rpe });
  const compare = (now: ReturnType<typeof set>[], last: ReturnType<typeof set>[]) => compareWithLast(now, last, 'reps', { defaultRest: 90 });
  it('counts slower reps as better only for the same work', () => {
    expect(compare([set('40X0')], [set('30X0')])).toMatchObject({ tempo: { now: 5, last: 4 }, improved: { tempo: true } });
    expect(compare([set('40X0', 6)], [set('30X0')]).improved.tempo).toBe(false);
  });
  it('does not call an easier set better when it was done faster', () => {
    expect(compare([set('20X0', 8, 7)], [set('30X0')]).improved.rpe).toBe(false);
    expect(compare([set('30X0', 8, 7)], [set('30X0')]).improved.rpe).toBe(true);
    expect(compare([set(null)], [set(null)]).tempo).toBeNull();
  });
});

it('counts in the length of a workout, and goes with the reps it describes', () => {
  const exercise = { id: 'a', exerciseId: 'x', sets: 1, target: 10, restSeconds: 0, tempo: '40X0' };
  expect(estimateSessionSeconds({ exercises: [exercise] }, new Map([['x', 'reps']]))).toBe(50);
  expect(replaceExercise(exercise, 'y', 'reps', 'reps_load').tempo).toBe('40X0');
  expect(replaceExercise(exercise, 'y', 'reps', 'time').tempo).toBeNull();
});
