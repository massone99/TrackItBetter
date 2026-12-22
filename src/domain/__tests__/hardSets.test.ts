import { countHardSets, DEFAULT_HARD_RPE, parseHardRpe } from '../hardSets';
import { aggregatePairs } from '../setPairs';

const done = new Date(2026, 11, 20);
const set = (rpe: number | null, extra: object = {}) => ({ kind: 'working', completedAt: done, rpe, ...extra });

describe('hard sets', () => {
  it('counts working sets from RPE 6, and keeps the unrated ones apart', () => {
    expect(DEFAULT_HARD_RPE).toBe(6);
    expect(countHardSets([set(5), set(6), set(8.5), set(10), set(null)])).toEqual({ hard: 3, rated: 4, total: 5 });
  });

  it('follows the threshold the user picked', () => {
    const sets = [set(6), set(7.5), set(8), set(9)];
    expect(countHardSets(sets, 8).hard).toBe(2);
    expect(countHardSets(sets, 7.5).hard).toBe(3);
  });

  it('leaves out warm-ups and sets still to do', () => {
    expect(countHardSets([set(9, { kind: 'warmup' }), set(9, { completedAt: null }), set(9)])).toEqual({ hard: 1, rated: 1, total: 1 });
  });

  it('counts a pair once, by the average of its sides, and only when both have an RPE', () => {
    const pair = (left: number | null, right: number | null) => [set(left, { pairId: 'p', side: 'left' }), set(right, { pairId: 'p', side: 'right' })];
    expect(countHardSets(pair(5, 7))).toEqual({ hard: 1, rated: 1, total: 1 });
    expect(countHardSets(pair(5, 6))).toEqual({ hard: 0, rated: 1, total: 1 });
    expect(countHardSets(pair(null, 7))).toEqual({ hard: 0, rated: 0, total: 1 });
    // The same answers once the pair has been averaged for the statistics.
    expect(countHardSets(aggregatePairs(pair(5, 7)))).toEqual({ hard: 1, rated: 1, total: 1 });
    expect(countHardSets(aggregatePairs(pair(null, 7)))).toEqual({ hard: 0, rated: 0, total: 1 });
    expect(countHardSets([set(9, { pairId: 'q', side: 'left' }), set(null, { pairId: 'q', side: 'right', completedAt: null })]).total).toBe(0);
  });

  it('falls back to 6 on a missing or broken setting', () => {
    expect([null, '', 'x', '5', '11', '7.25'].map(parseHardRpe)).toEqual([6, 6, 6, 6, 6, 6]);
    expect([parseHardRpe('8'), parseHardRpe('7.5'), parseHardRpe('10')]).toEqual([8, 7.5, 10]);
  });
});
