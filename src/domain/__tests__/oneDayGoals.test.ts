import { deriveWeeklyGoals, fitsGoalLimit, goalsForDay, isValidDailyGoal, liveGoals, MAX_DAILY_GOALS, parseDailyGoals, type DailyGoal, type DaySet } from '../dailyGoals';
import { periodResults, periodStarts, streaks } from '../goalHistory';
import { applyGoalChange, goalToChange, relinkTagRows, tagRowsFor, tagRowsToChange } from '../tagGoals';

const now = new Date(2026, 9, 14, 20); // Wednesday
const today = '2026-10-14';
const tomorrow = new Date(2026, 9, 15, 0, 5);
const every: DailyGoal = { id: 'every', scope: 'exercise', key: 'pull-up', measure: 'reps', target: 30 };
const once: DailyGoal = { ...every, id: 'once', target: 50, onDate: today };
const other: DailyGoal = { id: 'other', scope: 'category', key: 'push', measure: 'reps', target: 10 };
const ids = (goals: readonly DailyGoal[]) => goals.map((goal) => goal.id);
const set = (day: number, reps: number): DaySet => ({
  workoutId: `w${day}`, workoutName: 'W', exerciseId: 'pull-up', exerciseName: 'Pull-up', completedAt: new Date(2026, 9, day, 9),
  reps, durationSec: null, categories: ['pull'], group: null, tags: [],
});

describe('goals for one day only', () => {
  it('take the place of the every-day goal on their day, which is back the next day', () => {
    const goals = [every, other, once];
    expect(ids(goalsForDay(goals, now))).toEqual(['other', 'once']);
    expect(ids(liveGoals(goals, now))).toEqual(['every', 'other', 'once']);
    expect(ids(goalsForDay(goals, tomorrow))).toEqual(['every', 'other']);
    expect(ids(goalsForDay([every, { ...once, measure: 'minutes' }], now))).toEqual(['every', 'once']);
  });

  it('are valid with a real day, and never on weekly goals', () => {
    expect(isValidDailyGoal(once)).toBe(true);
    expect(isValidDailyGoal(once, 'week')).toBe(false);
    for (const onDate of ['2026-02-30', '14/10/2026', '', 5]) expect(isValidDailyGoal({ ...once, onDate })).toBe(false);
  });

  it('reads goals stored before they existed as every-day goals', () => {
    expect(parseDailyGoals(JSON.stringify([every, other]))).toEqual([every, other]);
  });

  it('do not use up the limit once their day is over', () => {
    const past = Array.from({ length: 60 }, (_, i): DailyGoal => ({ ...once, id: `p${i}`, onDate: `2026-09-${String(1 + (i % 30)).padStart(2, '0')}` }));
    const standing = Array.from({ length: MAX_DAILY_GOALS }, (_, i): DailyGoal => ({ ...other, id: `s${i}`, key: `k${i}` }));
    const stored = [...past, ...standing];
    expect(parseDailyGoals(JSON.stringify(stored))).toHaveLength(stored.length);
    expect(fitsGoalLimit(stored, stored.slice(1), now)).toBe(true);
    // Replacing one of twenty goals for today fits; one more goal does not, for today or for every day.
    const replaced = [...stored, { ...standing[0], id: 'r', onDate: today }];
    expect(fitsGoalLimit(replaced, stored, now)).toBe(true);
    expect(fitsGoalLimit([...stored, once], stored, now)).toBe(false);
    expect(fitsGoalLimit([...replaced, every], replaced, now)).toBe(false);
    expect(() => applyGoalChange(stored, { drafts: [every], removeIds: [] }, () => 'n', now)).toThrow(RangeError);
  });

  it('are judged in the history on their own day only', () => {
    const sets = [set(12, 30), set(13, 30), set(14, 30)];
    const starts = periodStarts(now, 3, 'day');
    const results = periodResults([every, once], sets, starts, 'day', now);
    expect(results.map((result) => [result.total, result.status])).toEqual([[1, 'all'], [1, 'all'], [1, 'partial']]);
    // Tomorrow, the day that asked for 50 is a missed day and the run starts over.
    const later = periodResults([every, once], [...sets, set(15, 30)], periodStarts(tomorrow, 4, 'day'), 'day', tomorrow);
    expect(streaks(later)).toEqual({ current: 1, best: 2 });
  });

  it('leave days without goals out of a streak', () => {
    const goals = [{ ...once, id: 'a', onDate: '2026-10-11', target: 5 }, { ...once, target: 5 }];
    const results = periodResults(goals, [set(11, 5), set(14, 5)], periodStarts(now, 5, 'day'), 'day', now);
    expect(results.map((result) => result.total)).toEqual([0, 1, 0, 0, 1]);
    expect(streaks(results)).toEqual({ current: 2, best: 2 });
  });

  it('are left out of the weekly goals made from the daily ones', () => {
    const result = deriveWeeklyGoals([other, once], [], 5, () => 'w');
    expect(result).toMatchObject({ existing: 0, dropped: 0 });
    expect(result.add.map((goal) => [goal.key, goal.target])).toEqual([['push', 50]]);
    expect(result.add[0]).not.toHaveProperty('onDate');
  });
});

describe('switching a goal between every day and only today', () => {
  const draft = { scope: 'exercise', key: 'pull-up', measure: 'reps', target: 50 } as const;

  it('adds a one-day goal and leaves the every-day one alone', () => {
    const change = goalToChange(draft, today, [every], every);
    expect(change).toEqual({ drafts: [{ ...draft, id: undefined, onDate: today }], removeIds: [] });
    expect(applyGoalChange([every], change, () => 'new', now)).toEqual([every, { ...draft, id: 'new', onDate: today }]);
  });

  it('makes a one-day goal permanent, updating the every-day goal on the same thing', () => {
    const [alone] = applyGoalChange([once], goalToChange(draft, undefined, [once], once), () => 'new', now);
    expect(alone).toEqual({ ...draft, id: 'once' });
    expect(applyGoalChange([every, once], goalToChange(draft, undefined, [every, once], once), () => 'new', now)).toEqual([{ ...every, target: 50 }]);
    const push = { ...other, id: 'push-today', target: 99, onDate: today };
    expect(applyGoalChange([other, push], goalToChange({ scope: 'category', key: 'push', measure: 'reps', target: 99 }, undefined, [other, push], push), () => 'new', now)).toEqual([{ ...other, target: 99 }]);
  });

  it('never rewrites the goal of a day that is over', () => {
    const yesterday = { ...once, onDate: '2026-10-13' };
    expect(goalToChange(draft, today, [yesterday], yesterday)).toEqual({ drafts: [{ ...draft, id: undefined, onDate: today }], removeIds: [] });
  });

  const defaults = { minutes: 60, reps: 30, hardSets: 5 };
  const tag = (id: string, extra: Partial<DailyGoal> = {}): DailyGoal => ({ id, scope: 'tag', key: 'Hip', measure: 'minutes', target: 60, ...extra });

  it('keeps the every-day goals of a tag saved for today only', () => {
    const goals = [tag('all'), tag('active', { mobilityMode: 'active' })];
    const rows = relinkTagRows(tagRowsFor(goals, 'Hip', defaults), [], 'Hip', defaults);
    rows.all.target = 300;
    const next = applyGoalChange(goals, tagRowsToChange('Hip', rows, goals, 'Hip', { onDate: today }), () => 'new', now);
    expect(next.slice(0, 2)).toEqual(goals);
    expect(next.slice(2).map((goal) => [goal.target, goal.onDate, goal.mobilityMode])).toEqual([[300, today, undefined], [60, today, 'active']]);
  });

  it('makes the goals of a tag permanent without removing one the sheet did not show', () => {
    const goals = [tag('all'), tag('active', { mobilityMode: 'active', target: 90 }), tag('today', { target: 300, onDate: today })];
    const rows = relinkTagRows(tagRowsFor([goals[2]], 'Hip', defaults), goals.slice(0, 2), 'Hip', defaults);
    expect(rows.active.on).toBe(true);
    const next = applyGoalChange(goals, tagRowsToChange('Hip', rows, goals, 'Hip', { fromDate: today }), () => 'new', now);
    expect(next).toEqual([tag('all', { target: 300 }), goals[1]]);
    // With no every-day goal, the same goal stays and only loses its day.
    const alone = tagRowsToChange('Hip', relinkTagRows(tagRowsFor([goals[2]], 'Hip', defaults), [], 'Hip', defaults), [goals[2]], 'Hip', { fromDate: today });
    expect(applyGoalChange([goals[2]], alone, () => 'new', now)).toEqual([tag('today', { target: 300 })]);
  });
});
