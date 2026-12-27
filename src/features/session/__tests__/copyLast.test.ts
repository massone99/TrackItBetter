import { matchesLastTime } from '../copyLast';
import type { PreviousSetValues, SessionSet } from '../repository';

const values = (patch: Partial<PreviousSetValues> = {}): PreviousSetValues => ({ reps: 6, durationSec: null, distanceM: null, addedLoadKg: 0, rpe: 8, note: null, side: 'both', pairId: null, ...patch });
const set = (patch: Partial<SessionSet> = {}) => ({ id: 's1', index: 0, kind: 'working', completedAt: null, reps: 6, durationSec: null, distanceM: null, addedLoadKg: 0, rpe: null, note: null, bands: [], assistKg: null, cluster: null, ...patch }) as unknown as SessionSet;
const band = [{ id: 'red', count: 1 }] as unknown as SessionSet['bands'];

describe('matchesLastTime: is there anything left to copy', () => {
  it('is true for a set filled in from last time, whatever the effort was', () => {
    expect(matchesLastTime(set(), values())).toBe(true);
  });
  it('treats no note and an empty one as the same', () => {
    expect(matchesLastTime(set({ note: '' }), values())).toBe(true);
    expect(matchesLastTime(set({ tempo: '30X0' }), values({ tempo: '40X0' }))).toBe(false);
    expect(matchesLastTime(set({ tempo: '30X0' }), values({ tempo: null }))).toBe(true);
  });
  it.each([
    ['reps', { reps: 7 }], ['seconds', { reps: null, durationSec: 20 }], ['load', { addedLoadKg: 5 }], ['note', { note: 'slow' }], ['bands', { bands: band }],
  ] as [string, Partial<PreviousSetValues>][])('is false when last time had other %s', (_, patch) => {
    expect(matchesLastTime(set(), values(patch))).toBe(false);
  });
  it('compares bands with their assistance', () => {
    expect(matchesLastTime(set({ bands: band, assistKg: 12 }), values({ bands: band, assistKg: 12 }))).toBe(true);
    expect(matchesLastTime(set({ bands: band, assistKg: 10 }), values({ bands: band, assistKg: 12 }))).toBe(false);
  });
});
