import {
  buildClusterSet,
  clusterCompletedCount,
  clusterTotalReps,
  formatClusterNotation,
  formatClusterWithTotal,
  isClusterComplete,
  logClusterMiniSet,
  nextPendingMiniSetIndex,
  parseClusterSet,
  serializeClusterSet,
  unlogClusterMiniSet,
} from '../clusterSet';

describe('clusterSet domain', () => {
  it('builds, serializes, and parses a cluster set prescription', () => {
    const c = buildClusterSet({ count: 3, reps: 2, intraRestSec: 10 }, 'reps');
    expect(c.intraRestSec).toBe(10);
    expect(c.miniSets).toHaveLength(3);
    expect(formatClusterNotation(c)).toBe('2+2+2 · 10s');

    const roundTrip = parseClusterSet(serializeClusterSet(c));
    expect(roundTrip).toEqual(c);
  });

  it('logs asymmetric mini-sets into a single set total', () => {
    let c = buildClusterSet({ miniSets: [2, 2, 2], intraRestSec: 10 }, 'reps');
    expect(nextPendingMiniSetIndex(c)).toBe(0);
    expect(isClusterComplete(c)).toBe(false);

    c = logClusterMiniSet(c, 0, 2, 'reps', 1000);
    c = logClusterMiniSet(c, 1, 2, 'reps', 12000);
    expect(clusterCompletedCount(c)).toBe(2);
    expect(nextPendingMiniSetIndex(c)).toBe(2);

    c = logClusterMiniSet(c, 2, 1, 'reps', 24000);
    expect(isClusterComplete(c)).toBe(true);
    expect(clusterTotalReps(c)).toBe(5);
    expect(formatClusterNotation(c)).toBe('2+2+1 · 10s');
    expect(formatClusterWithTotal(c)).toBe('5 (2+2+1 · 10s)');

    c = unlogClusterMiniSet(c, 2);
    expect(isClusterComplete(c)).toBe(false);
    expect(clusterTotalReps(c)).toBe(4);
  });

  it('returns null for invalid JSON', () => {
    expect(parseClusterSet(null)).toBeNull();
    expect(parseClusterSet('not-json')).toBeNull();
    expect(parseClusterSet('{}')).toBeNull();
  });
});
