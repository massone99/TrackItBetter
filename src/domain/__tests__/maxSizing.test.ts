import { fitPerSet, isMaxSize, ladderRungs, resolveLadder, sizeFromMax, sizeOfSet, suggestTotal } from '../maxSizing';
import { cleanSizing } from '../userProgramSizing';

describe('sets sized from the max', () => {
  it('stops short of the max, never under one rep', () => {
    expect(sizeFromMax({ kind: 'short', by: 3 }, 10, 'reps')).toBe(7);
    expect(sizeFromMax({ kind: 'short', by: 5 }, 3, 'reps')).toBe(1);
  });
  it('takes a share of the max, rounded up', () => {
    expect(sizeFromMax({ kind: 'percent', percent: 70 }, 12, 'reps')).toBe(9);
    expect(sizeFromMax({ kind: 'percent', percent: 50 }, 11, 'reps')).toBe(6);
    expect([5, 10, 15, 20].map((max) => sizeFromMax({ kind: 'percent', percent: 30 }, max, 'reps'))).toEqual([2, 3, 5, 6]);
    // No floating-point surprises: 70 % of 10 is 7, not 8.
    expect(sizeFromMax({ kind: 'percent', percent: 70 }, 10, 'reps')).toBe(7);
  });
  it('reads a step on a hold as 10 % of the longest one', () => {
    expect([1, 2, 3, 4].map((by) => sizeFromMax({ kind: 'short', by }, 100, 'time'))).toEqual([90, 80, 70, 60]);
    expect(sizeFromMax({ kind: 'short', by: 10 }, 100, 'time')).toBe(10);
  });
  it('goes set by set when the plan does', () => {
    const exercise = { fromMax: { kind: 'short' as const, by: 3 }, perSet: [{ value: 2 }, { value: null }, { value: 0 }] };
    expect([0, 1, 2].map((index) => sizeOfSet(exercise, index))).toEqual([{ kind: 'short', by: 2 }, { kind: 'short', by: 3 }, { kind: 'short', by: 0 }]);
    expect(fitPerSet([{ value: 5 }], 3)).toHaveLength(3);
  });
  it('climbs a ladder to about half the max', () => {
    expect(ladderRungs(5)).toEqual([1, 2, 3, 4, 5]);
    expect(resolveLadder({ ladder: 'max', intraRestSec: 30 }, 10).miniSets).toEqual([1, 2, 3, 4, 5]);
    expect(resolveLadder({ ladder: 'max' }, null).miniSets).toEqual([1, 2, 3]);
    expect(resolveLadder({ miniSets: [2, 2] }, 20).miniSets).toEqual([2, 2]);
  });
  it('suggests a daily total from the max', () => {
    // Average max 17, 4 short, 3 sets: 39, rounded to 40. With a max of 22: 54, rounded to 55.
    expect(suggestTotal(17)).toBe(40);
    expect(suggestTotal(22)).toBe(55);
  });
  it('drops sizing that makes no sense and keeps the exercise', () => {
    expect(isMaxSize({ kind: 'percent', percent: 200 })).toBe(false);
    const base = { id: 'a', exerciseId: 'x', sets: 3, target: 8 };
    expect(cleanSizing({ ...base, fromMax: { kind: 'nope' } as never, everySec: 5, perSet: [{ value: 0 }] })).toEqual(base);
    expect(cleanSizing({ ...base, perSet: [{ value: 10, loadPct: 50 }, { value: 5 }] })).toMatchObject({ sets: 2 });
  });
});
