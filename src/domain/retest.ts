import { dateFromKey, dateKey } from '../shared/utils/date';

/** When to test again: every few weeks from the last test, or once on a chosen day (`YYYY-MM-DD`). */
export type RetestWhen = { kind: 'every'; weeks: number } | { kind: 'once'; date: string };

/** The user's plan to test the max of one exercise again. There is at most one for each exercise. */
export interface RetestRule {
  exerciseId: string;
  when: RetestWhen;
  /** Time of day of the notification. */
  hour: number;
  minute: number;
  /** Without it the task still shows on Today. */
  notify: boolean;
  /** The rule rests while this program is not active or no longer has the exercise; null: it always counts. */
  programId: string | null;
  /** When the plan was made, or its `when` last changed (ISO): a test is never late from before that day. */
  since: string;
  /** The day it was put off to, and when that was asked (ISO): a later test makes it void. */
  postponed: { to: string; at: string } | null;
  /** The last time a test was skipped (ISO): the interval starts again from there. */
  skippedAt: string | null;
}

export const RETEST_WEEKS = { min: 1, max: 12 } as const;
export const RETEST_WEEK_PRESETS: readonly number[] = [2, 3, 4, 6, 8];
export const DEFAULT_RETEST = { when: { kind: 'every', weeks: 3 } as RetestWhen, hour: 18, minute: 0, notify: true } as const;
/** A test this many days before the chosen day already counts as that test. */
const ONCE_EARLY_DAYS = 7;

export interface RetestState {
  /** Local midnight of the day of the test. */
  day: Date;
  /** The day of the test at the time chosen for the notification. */
  at: Date;
  isDue: boolean;
  /** Whole days since the day of the test; 0 until it has passed. */
  lateDays: number;
}

/** Calendar days, so the time of day stays the same when the clocks change. */
const plusDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
const midnight = (date: Date) => plusDays(date, 0);
/** Calendar days between two midnights; a day can last 23 or 25 hours. */
const daysBetween = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / 86_400_000);

/** Only reps and seconds have a max to test. */
export const canRetest = (metric: string | undefined): boolean => metric !== undefined && metric !== 'distance';

/** When the next test is, from the date (ISO) of the last max; null once a one-time test is done. */
export function retestState(rule: RetestRule, lastMaxAt: string | null, now: Date): RetestState | null {
  const done = [lastMaxAt, rule.skippedAt].flatMap((iso) => (iso ? [Date.parse(iso)] : [])).filter(Number.isFinite);
  const last = done.length > 0 ? Math.max(...done) : null;
  const since = new Date(rule.since);
  let day: Date;
  if (rule.when.kind === 'once') {
    day = dateFromKey(rule.when.date);
    if (last !== null && last > since.getTime() && last >= plusDays(day, -ONCE_EARLY_DAYS).getTime()) return null;
  } else {
    // With no max yet the first test is due at once.
    const next = last === null ? midnight(since) : plusDays(new Date(last), rule.when.weeks * 7);
    day = next < midnight(since) ? midnight(since) : next;
  }
  if (rule.postponed && (last === null || Date.parse(rule.postponed.at) > last)) day = dateFromKey(rule.postponed.to);
  const late = daysBetween(day, midnight(now));
  return {
    day,
    at: new Date(day.getFullYear(), day.getMonth(), day.getDate(), rule.hour, rule.minute),
    isDue: late >= 0,
    lateDays: Math.max(0, late),
  };
}

/** Puts the test off to `days` from today. */
export const postponed = (rule: RetestRule, days: number, now: Date): RetestRule => ({ ...rule, postponed: { to: dateKey(plusDays(now, days)), at: now.toISOString() } });

/** Lets this test go: the interval starts again from today. Null for a one-time test, which is over. */
export const skipped = (rule: RetestRule, now: Date): RetestRule | null => (rule.when.kind === 'once' ? null : { ...rule, skippedAt: now.toISOString(), postponed: null });

const sameWhen = (a: RetestWhen, b: RetestWhen) => (a.kind === 'every' ? b.kind === 'every' && a.weeks === b.weeks : b.kind === 'once' && a.date === b.date);

/** What was chosen in the sheet, over the rule there was: a new `when` starts from today and forgets a test put off. */
export function editedRule(before: RetestRule | null, choice: Pick<RetestRule, 'exerciseId' | 'when' | 'hour' | 'minute' | 'notify' | 'programId'>, now: Date): RetestRule {
  const same = before !== null && sameWhen(before.when, choice.when);
  return { ...choice, since: same ? before.since : now.toISOString(), postponed: same ? before.postponed : null, skippedAt: before?.skippedAt ?? null };
}

/**
 * The rule of an exercise passes to the one that takes its place, or goes with it (`to` null). The one the new
 * exercise already has wins. `only` limits it to some rules, for example those of one program.
 */
export function passRule(rules: readonly RetestRule[], from: string, to: string | null, only: (rule: RetestRule) => boolean = () => true): RetestRule[] {
  const taken = rules.some((rule) => rule.exerciseId === to);
  return rules.flatMap((rule) => {
    if (rule.exerciseId !== from || !only(rule)) return [rule];
    // What was skipped or put off was the other exercise's test.
    return to === null || taken ? [] : [{ ...rule, exerciseId: to, postponed: null, skippedAt: null }];
  });
}

const isDate = (value: unknown): value is string => typeof value === 'string' && Number.isFinite(Date.parse(value));
const isDay = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && isDate(value);
const within = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

function parseWhen(value: unknown): RetestWhen | null {
  const item = value as { kind?: unknown; weeks?: unknown; date?: unknown } | null | undefined;
  if (item?.kind === 'every' && within(item.weeks, RETEST_WEEKS.min, RETEST_WEEKS.max)) return { kind: 'every', weeks: item.weeks };
  return item?.kind === 'once' && isDay(item.date) ? { kind: 'once', date: item.date } : null;
}

/** Rules read from storage: damaged ones are dropped, and so is a second one for the same exercise. */
export function parseRetestRules(value: string | null | undefined): RetestRule[] {
  let stored: unknown;
  try { stored = JSON.parse(value ?? '[]'); } catch { return []; }
  const found = new Map<string, RetestRule>();
  for (const item of Array.isArray(stored) ? stored as (Partial<RetestRule> | null)[] : []) {
    const when = parseWhen(item?.when);
    if (!item || !when || typeof item.exerciseId !== 'string' || !item.exerciseId || found.has(item.exerciseId)) continue;
    found.set(item.exerciseId, {
      exerciseId: item.exerciseId,
      when,
      hour: within(item.hour, 0, 23) ? item.hour : DEFAULT_RETEST.hour,
      minute: within(item.minute, 0, 59) ? item.minute : DEFAULT_RETEST.minute,
      notify: item.notify !== false,
      programId: typeof item.programId === 'string' ? item.programId : null,
      since: isDate(item.since) ? item.since : new Date(0).toISOString(),
      postponed: item.postponed && isDay(item.postponed.to) && isDate(item.postponed.at) ? { to: item.postponed.to, at: item.postponed.at } : null,
      skippedAt: isDate(item.skippedAt) ? item.skippedAt : null,
    });
  }
  return [...found.values()];
}
