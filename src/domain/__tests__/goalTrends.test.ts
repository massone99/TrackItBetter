import type { DailyGoal, DaySet } from '../dailyGoals';
import { periodResults, periodStarts } from '../goalHistory';
import { buildGoalTrends, defaultWindowForPeriod, windowsForPeriod } from '../goalTrends';

const NOW = new Date(2026, 11, 30, 12, 0, 0);

const goalPush: DailyGoal = { id: 'g-push', scope: 'category', key: 'push', measure: 'reps', target: 20 };
const goalPull: DailyGoal = { id: 'g-pull', scope: 'category', key: 'pull', measure: 'reps', target: 15 };
const goalTodayOnly: DailyGoal = {
  id: 'g-once',
  scope: 'category',
  key: 'push',
  measure: 'reps',
  target: 40,
  onDate: '2026-12-30',
};

function makeSet(daysAgo: number, category: string, reps: number): DaySet {
  const completedAt = new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() - daysAgo, 10, 0, 0);
  return {
    workoutId: `w-${daysAgo}`,
    workoutName: 'Workout',
    exerciseId: `${category}-ex`,
    exerciseName: category,
    completedAt,
    reps,
    durationSec: null,
    rpe: 8,
    categories: [category],
    group: null,
    tags: [],
    mobilityMode: null,
  };
}

describe('buildGoalTrends', () => {
  it('exposes the expected windows for daily and weekly periods', () => {
    expect(windowsForPeriod('day')).toEqual(['14d', '30d', '90d', '26w']);
    expect(windowsForPeriod('week')).toEqual(['4w', '12w', '26w']);
    expect(defaultWindowForPeriod('day')).toBe('30d');
    expect(defaultWindowForPeriod('week')).toBe('12w');
  });

  it('computes rising consistency and per-goal hit rates for daily goals (14d and 30d)', () => {
    const goals = [goalPush, goalPull, goalTodayOnly];
    const sets: DaySet[] = [];
    // Recent 7 days: hit both goals every day
    for (let d = 0; d < 7; d += 1) {
      sets.push(makeSet(d, 'push', 40));
      sets.push(makeSet(d, 'pull', 15));
    }
    // Earlier 7 days: only hit pull on 2 days
    sets.push(makeSet(10, 'pull', 15));
    sets.push(makeSet(12, 'pull', 15));

    const starts = periodStarts(NOW, 30, 'day');
    const results = periodResults(goals, sets, starts, 'day', NOW, 6);

    const trend14 = buildGoalTrends(results, goals, 'day', '14d');
    expect(trend14.activePeriods).toBe(14);
    expect(trend14.allReachedCount).toBe(7);
    expect(trend14.allReachedPct).toBe(50);
    expect(trend14.direction).toBe('rising');
    expect(trend14.deltaPct).toBeGreaterThan(0);
    expect(trend14.buckets).toHaveLength(14);
    // One-day goal is excluded from recurring per-goal trend items
    expect(trend14.items.map((item) => item.goal.id)).toEqual(['g-push', 'g-pull']);
    expect(trend14.items[1].reachedCount).toBe(9);

    // 30d groups days into weekly buckets
    const trend30 = buildGoalTrends(results, goals, 'day', '30d');
    expect(trend30.buckets.length).toBeLessThanOrEqual(5);
  });

  it('supports focusing the trend chart and summary on a single weekly goal', () => {
    const weeklyPush: DailyGoal = { id: 'w-push', scope: 'category', key: 'push', measure: 'reps', target: 50 };
    const weeklyPull: DailyGoal = { id: 'w-pull', scope: 'category', key: 'pull', measure: 'reps', target: 50 };
    const goals = [weeklyPush, weeklyPull];
    // 4 weeks: push hit in all 4 weeks, pull never hit
    const sets: DaySet[] = [
      makeSet(1, 'push', 60),
      makeSet(8, 'push', 55),
      makeSet(15, 'push', 50),
      makeSet(22, 'push', 70),
    ];
    const starts = periodStarts(NOW, 12, 'week');
    const results = periodResults(goals, sets, starts, 'week', NOW, 6);

    const overall = buildGoalTrends(results, goals, 'week', '4w');
    expect(overall.allReachedCount).toBe(0);
    expect(overall.avgCompletionPct).toBe(50);

    const focused = buildGoalTrends(results, goals, 'week', '4w', 'w-push');
    expect(focused.selectedGoalId).toBe('w-push');
    expect(focused.allReachedCount).toBe(4);
    expect(focused.allReachedPct).toBe(100);
    expect(focused.avgCompletionPct).toBe(100);
    expect(focused.buckets).toHaveLength(4);
    expect(focused.buckets.every((b) => b.allReached)).toBe(true);
  });
});
