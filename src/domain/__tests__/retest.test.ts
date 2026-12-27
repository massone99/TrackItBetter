import { dateKey } from '../../shared/utils/date';
import { editedRule, parseRetestRules, passRule, postponed, retestState, skipped, type RetestRule } from '../retest';

const at = (year: number, month: number, day: number, hour = 12, minute = 0) => new Date(year, month - 1, day, hour, minute);
const iso = (...parts: Parameters<typeof at>) => at(...parts).toISOString();
const rule = (patch: Partial<RetestRule> = {}): RetestRule => ({
  exerciseId: 'dead-hang', when: { kind: 'every', weeks: 3 }, hour: 18, minute: 0, notify: true, programId: null, since: iso(2027, 1, 1), postponed: null, skippedAt: null, ...patch,
});

describe('a test every few weeks', () => {
  it('comes the chosen weeks after the last max, at the chosen time', () => {
    const state = retestState(rule(), iso(2027, 1, 6, 9), at(2027, 1, 10))!;
    expect(state.at).toEqual(at(2027, 1, 27, 18));
    expect(state.isDue).toBe(false);
    expect(state.lateDays).toBe(0);
  });

  it('is due from the start of its day, and counts the days it is late', () => {
    expect(retestState(rule(), iso(2027, 1, 6), at(2027, 1, 26, 23, 59))!.isDue).toBe(false);
    expect(retestState(rule(), iso(2027, 1, 6), at(2027, 1, 27, 0, 1))).toMatchObject({ isDue: true, lateDays: 0 });
    expect(retestState(rule(), iso(2027, 1, 6), at(2027, 1, 30, 8))).toMatchObject({ isDue: true, lateDays: 3 });
  });

  it('is due at once with no max yet', () => {
    expect(retestState(rule({ since: iso(2027, 1, 10, 9) }), null, at(2027, 1, 10))).toMatchObject({ isDue: true, lateDays: 0 });
  });

  it('is never late from before the plan was made', () => {
    expect(retestState(rule({ since: iso(2027, 1, 10) }), iso(2026, 6, 1), at(2027, 1, 10, 20))).toMatchObject({ isDue: true, lateDays: 0 });
  });

  it('starts again from a newer max', () => {
    expect(dateKey(retestState(rule(), iso(2027, 2, 1), at(2027, 2, 1))!.day)).toBe('2027-02-22');
  });
});

describe('a test on one day', () => {
  const once = rule({ when: { kind: 'once', date: '2027-02-10' } });
  it('waits for that day, whatever the last max', () => {
    expect(dateKey(retestState(once, iso(2026, 1, 1), at(2027, 1, 20))!.day)).toBe('2027-02-10');
    expect(retestState(once, null, at(2027, 2, 12))).toMatchObject({ isDue: true, lateDays: 2 });
  });
  it('is over once tested, up to a week early', () => {
    expect(retestState(once, iso(2027, 1, 20), at(2027, 1, 21))).not.toBeNull();
    expect(retestState(once, iso(2027, 2, 5), at(2027, 2, 5))).toBeNull();
    expect(retestState(once, iso(2027, 2, 15), at(2027, 2, 15))).toBeNull();
  });
  it('is not over because of a max from before it was planned', () => {
    const soon = rule({ when: { kind: 'once', date: '2027-01-12' }, since: iso(2027, 1, 10) });
    expect(retestState(soon, iso(2027, 1, 9), at(2027, 1, 10))).not.toBeNull();
  });
});

describe('putting a test off or skipping it', () => {
  it('moves it to days from today until a newer max comes', () => {
    const late = postponed(rule(), 3, at(2027, 1, 30));
    expect(dateKey(retestState(late, iso(2027, 1, 6), at(2027, 1, 30))!.day)).toBe('2027-02-02');
    expect(retestState(late, iso(2027, 1, 6), at(2027, 2, 2))!.isDue).toBe(true);
    expect(dateKey(retestState(late, iso(2027, 1, 31), at(2027, 1, 31))!.day)).toBe('2027-02-21');
  });
  it('skips to the next interval, and ends a one-time test', () => {
    const next = skipped(rule(), at(2027, 1, 28))!;
    expect(dateKey(retestState(next, iso(2027, 1, 6), at(2027, 1, 28))!.day)).toBe('2027-02-18');
    expect(skipped(rule({ when: { kind: 'once', date: '2027-01-28' } }), at(2027, 1, 28))).toBeNull();
  });
});

it('keeps the day and the time over a change of the clocks, in any time zone', () => {
  // Three weeks over the last Sundays of March and October, when the clocks change in Italy.
  for (const [month, day] of [[3, 10], [10, 15]] as const) {
    const state = retestState(rule(), iso(2027, month, day, 23, 30), at(2027, month, day + 21, 0, 5))!;
    expect(state.at).toEqual(at(2027, month, day + 21, 18));
    expect(state).toMatchObject({ isDue: true, lateDays: 0 });
    expect(retestState(rule(), iso(2027, month, day, 23, 30), at(2027, month, day + 20, 23, 55))!.isDue).toBe(false);
  }
});

describe('editing', () => {
  const choice = { exerciseId: 'dead-hang', hour: 8, minute: 30, notify: false, programId: null };
  it('of the time only keeps where the test stands', () => {
    const before = postponed(rule(), 3, at(2027, 1, 30));
    expect(editedRule(before, { ...choice, when: before.when }, at(2027, 1, 31))).toMatchObject({ since: before.since, postponed: before.postponed, hour: 8 });
  });
  it('of when it comes starts from now', () => {
    expect(editedRule(postponed(rule(), 3, at(2027, 1, 30)), { ...choice, when: { kind: 'every', weeks: 6 } }, at(2027, 1, 31))).toMatchObject({ since: iso(2027, 1, 31), postponed: null });
  });
});

describe('passing a rule to another exercise', () => {
  const rules = [rule({ programId: 'p', skippedAt: iso(2027, 1, 2) }), rule({ exerciseId: 'plank' })];
  it('moves it, drops it, or leaves the one the other already has', () => {
    expect(passRule(rules, 'dead-hang', 'towel-hang')[0]).toMatchObject({ exerciseId: 'towel-hang', programId: 'p', skippedAt: null });
    expect(passRule(rules, 'dead-hang', null)).toEqual([rules[1]]);
    expect(passRule(rules, 'dead-hang', 'plank')).toEqual([rules[1]]);
    expect(passRule(rules, 'dead-hang', 'towel-hang', ({ programId }) => programId === 'other')).toEqual(rules);
  });
});

it('reads stored rules back, dropping the damaged ones', () => {
  expect(parseRetestRules(JSON.stringify([rule()]))).toEqual([rule()]);
  expect(parseRetestRules('nope')).toEqual([]);
  expect(parseRetestRules(null)).toEqual([]);
  expect(parseRetestRules(JSON.stringify([null, {}, { ...rule(), when: { kind: 'every', weeks: 0 } }, { ...rule(), when: { kind: 'once', date: '2027-1-1' } }, { ...rule(), hour: 99 }, rule()]))).toEqual([rule()]);
});
