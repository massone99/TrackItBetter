import {
  buildHardSetsAnalysis,
  classifyHardSetModality,
  UNCLASSIFIED_KEY,
} from '../hardSetsAnalysis';
import type { CompletedSetRow } from '../summary';

const NOW = new Date('2026-12-30T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

let seq = 0;
function makeRow(over: Partial<CompletedSetRow> & { daysAgo?: number } = {}): CompletedSetRow {
  const { daysAgo = 1, ...rest } = over;
  const startedAt = new Date(NOW.getTime() - daysAgo * DAY);
  seq += 1;
  return {
    workoutId: `w-${daysAgo}`,
    workoutStartedAt: startedAt,
    bodyweightKg: 75,
    exerciseId: 'pull-up',
    exerciseName: 'Pull-up',
    category: 'pull',
    extraCategories: '[]',
    movementPattern: 'vertical-pull',
    movementGroup: null,
    movementTag: 'Shoulder extension',
    movementTags: null,
    metric: 'reps',
    leverageFactor: null,
    setId: `s-${seq}`,
    reps: 8,
    durationSec: null,
    distanceM: null,
    addedLoadKg: 0,
    completedAt: startedAt,
    rpe: 8,
    ...rest,
  };
}

describe('classifyHardSetModality', () => {
  it('classifies mobility (main or extra category), hold (time/time_load), and reps', () => {
    expect(classifyHardSetModality({ category: 'mobility', extraCategories: '[]', metric: 'time' })).toBe('mobility');
    expect(classifyHardSetModality({ category: 'mobility', extraCategories: '[]', metric: 'reps' })).toBe('mobility');
    expect(classifyHardSetModality({ category: 'legs', extraCategories: '["mobility"]', metric: 'reps' })).toBe('mobility');
    expect(classifyHardSetModality({ category: 'skill', extraCategories: '["push"]', metric: 'time' })).toBe('hold');
    expect(classifyHardSetModality({ category: 'core', extraCategories: '[]', metric: 'time_load' })).toBe('hold');
    expect(classifyHardSetModality({ category: 'pull', extraCategories: '[]', metric: 'reps' })).toBe('reps');
    expect(classifyHardSetModality({ category: 'push', extraCategories: '[]', metric: 'reps_load' })).toBe('reps');
  });
});

describe('buildHardSetsAnalysis', () => {
  it('aggregates hard sets, modality split, unrated sets, and L/R pairs using countHardSets', () => {
    const rows: CompletedSetRow[] = [
      // Reps: 2 hard (RPE 8, 7), 1 easy (RPE 5), 1 unrated (null)
      makeRow({ exerciseId: 'pull-up', exerciseName: 'Pull-up', rpe: 8, daysAgo: 1 }),
      makeRow({ exerciseId: 'pull-up', exerciseName: 'Pull-up', rpe: 7, daysAgo: 1 }),
      makeRow({ exerciseId: 'pull-up', exerciseName: 'Pull-up', rpe: 5, daysAgo: 1 }),
      makeRow({ exerciseId: 'pull-up', exerciseName: 'Pull-up', rpe: null, daysAgo: 1 }),
      // Hold: 1 L/R pair averaging RPE 7.5 -> counts as 1 hard set
      makeRow({
        exerciseId: 'side-plank',
        exerciseName: 'Side Plank',
        category: 'core',
        movementPattern: 'core',
        metric: 'time',
        reps: null,
        durationSec: 45,
        pairId: 'pair-1',
        side: 'left',
        rpe: 7,
        daysAgo: 2,
      }),
      makeRow({
        exerciseId: 'side-plank',
        exerciseName: 'Side Plank',
        category: 'core',
        movementPattern: 'core',
        metric: 'time',
        reps: null,
        durationSec: 45,
        pairId: 'pair-1',
        side: 'right',
        rpe: 8,
        daysAgo: 2,
      }),
      // Mobility: 1 hard hold + 1 hard rep set -> 2 mobility hard sets
      makeRow({
        exerciseId: 'front-split',
        exerciseName: 'Front Split',
        category: 'mobility',
        movementPattern: null,
        movementTag: 'Hip flexion',
        metric: 'time',
        reps: null,
        durationSec: 60,
        rpe: 7,
        daysAgo: 3,
      }),
      makeRow({
        exerciseId: 'shoulder-dislocates',
        exerciseName: 'Shoulder Dislocates',
        category: 'mobility',
        movementPattern: null,
        movementTags: '["Shoulder flexion","Shoulder extension"]',
        metric: 'reps',
        reps: 12,
        rpe: 6,
        daysAgo: 3,
      }),
    ];

    const result = buildHardSetsAnalysis(rows, { window: '7d', hardRpe: 6, now: NOW });

    expect(result.summary).toEqual({ hard: 5, rated: 6, total: 7 });
    expect(result.split).toEqual({ reps: 2, hold: 1, mobility: 2 });
    expect(result.sessions).toBe(3);
  });

  it('computes week-over-week deltas and weekly buckets across 7d, 28d, and 12w windows', () => {
    const rows: CompletedSetRow[] = [
      // This week (daysAgo 1, 2): 3 hard sets
      makeRow({ daysAgo: 1, rpe: 8 }),
      makeRow({ daysAgo: 1, rpe: 7 }),
      makeRow({ daysAgo: 2, rpe: 6 }),
      // Previous week (daysAgo 9): 1 hard set
      makeRow({ daysAgo: 9, rpe: 8 }),
      // 3 weeks ago (daysAgo 22): 2 hard sets
      makeRow({ daysAgo: 22, rpe: 9 }),
      makeRow({ daysAgo: 22, rpe: 8 }),
    ];

    const week7 = buildHardSetsAnalysis(rows, { window: '7d', hardRpe: 6, now: NOW });
    expect(week7.summary.hard).toBe(3);
    expect(week7.currentWeekHard).toBe(3);
    expect(week7.previousWeekHard).toBe(1);
    expect(week7.weekDelta).toBe(2);
    expect(week7.weeklyBuckets).toHaveLength(4);
    expect(week7.weeklyBuckets.map((b) => b.count.hard)).toEqual([2, 0, 1, 3]);

    const month28 = buildHardSetsAnalysis(rows, { window: '28d', hardRpe: 6, now: NOW });
    expect(month28.summary.hard).toBe(6);
    expect(month28.avgPerWeek).toBe(1.5);
    expect(month28.weeklyBuckets).toHaveLength(4);

    const quarter12 = buildHardSetsAnalysis(rows, { window: '12w', hardRpe: 6, now: NOW });
    expect(quarter12.weeklyBuckets).toHaveLength(12);
  });

  it('filters breakdown by modality and builds pinned tracker cards with trend and suggestions', () => {
    const rows: CompletedSetRow[] = [
      makeRow({ exerciseId: 'pull-up', exerciseName: 'Pull-up', movementPattern: 'vertical-pull', movementTag: 'Shoulder extension', metric: 'reps', rpe: 8, daysAgo: 1 }),
      makeRow({ exerciseId: 'pull-up', exerciseName: 'Pull-up', movementPattern: 'vertical-pull', movementTag: 'Shoulder extension', metric: 'reps', rpe: 8, daysAgo: 9 }),
      makeRow({ exerciseId: 'front-lever', exerciseName: 'Front Lever', movementPattern: 'horizontal-pull', movementTag: 'Shoulder extension', metric: 'time', reps: null, durationSec: 12, rpe: 9, daysAgo: 2 }),
      makeRow({ exerciseId: 'pancake', exerciseName: 'Pancake', category: 'mobility', movementPattern: null, movementTag: 'Hip flexion', metric: 'time', reps: null, durationSec: 60, rpe: 7, daysAgo: 2 }),
    ];

    const holdOnly = buildHardSetsAnalysis(rows, {
      window: '7d',
      hardRpe: 6,
      modality: 'hold',
      pins: [
        { kind: 'tag', key: 'Shoulder extension' },
        { kind: 'exercise', key: 'pull-up' },
      ],
      now: NOW,
    });

    // Breakdown respects modality filter ('hold')
    expect(holdOnly.breakdowns.exercise.map((e) => e.key)).toEqual(['front-lever']);
    expect(holdOnly.breakdowns.pattern.map((p) => p.key)).toEqual(['horizontal-pull']);

    // Pinned cards always show the full reps/hold/mobility split for that pinned item
    expect(holdOnly.pinned).toHaveLength(2);
    expect(holdOnly.pinned[0].pin).toEqual({ kind: 'tag', key: 'Shoulder extension' });
    expect(holdOnly.pinned[0].count.hard).toBe(2);
    expect(holdOnly.pinned[0].split).toEqual({ reps: 1, hold: 1, mobility: 0 });
    expect(holdOnly.pinned[0].delta).toBe(1); // 2 this week vs 1 last week

    expect(holdOnly.pinned[1].pin).toEqual({ kind: 'exercise', key: 'pull-up' });
    expect(holdOnly.pinned[1].label).toBe('Pull-up');
    expect(holdOnly.pinned[1].delta).toBe(0); // 1 this week vs 1 last week

    // Suggested pins exclude already-pinned items and UNCLASSIFIED_KEY
    expect(holdOnly.suggestedPins.every((item) => item.key !== UNCLASSIFIED_KEY)).toBe(true);
    expect(holdOnly.suggestedPins.some((item) => item.kind === 'exercise' && item.key === 'pull-up')).toBe(false);
  });
});
