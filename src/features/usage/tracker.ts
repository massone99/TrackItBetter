import Constants from 'expo-constants';
import { Platform, type AppStateStatus } from 'react-native';
import {
  USAGE_EVENTS_KEY,
  USAGE_ROLLUP_KEY,
  USAGE_TRACKING_KEY,
  readBooleanPreference,
  readPreference,
  writePreference,
} from '../../shared/settings/preferences';

export type UsageEventKind = 'screen' | 'press' | 'toggle' | 'sheet' | 'search' | 'error' | 'session';

export interface UsageEvent {
  t: number;
  k: UsageEventKind;
  name: string;
  screen?: string;
  meta?: Record<string, string | number | boolean>;
}

export interface UsageLifetimeRollup {
  firstSeenAt: number | null;
  lastSeenAt: number | null;
  sessions: number;
  activeMs: number;
  totalEventsLogged: number;
  screenVisits: Record<string, number>;
  screenDwellMs: Record<string, number>;
  actionCounts: Record<string, number>;
  sheetCounts: Record<string, number>;
  errorCounts: Record<string, number>;
}

export interface UsageSummary {
  totalEvents: number;
  screenVisits: Record<string, number>;
  screenDwellMs: Record<string, number>;
  topActions: { name: string; count: number }[];
  topSheets: { name: string; count: number }[];
}

export interface UsageExportPayload {
  schemaVersion: 2;
  exportedAt: string;
  appVersion: string;
  platform: string;
  storageBytes: number;
  lifetime: UsageLifetimeRollup;
  summary: UsageSummary;
  events: UsageEvent[];
}

export const MAX_USAGE_EVENTS = 1000;
const FLUSH_DEBOUNCE_MS = 1500;

const emptyRollup = (): UsageLifetimeRollup => ({
  firstSeenAt: null,
  lastSeenAt: null,
  sessions: 0,
  activeMs: 0,
  totalEventsLogged: 0,
  screenVisits: {},
  screenDwellMs: {},
  actionCounts: {},
  sheetCounts: {},
  errorCounts: {},
});

let loaded = false;
let eventsBuffer: UsageEvent[] = [];
let rollup: UsageLifetimeRollup = emptyRollup();
let currentScreen: string | undefined;
let screenEnteredAt = 0;
let sessionStartedAt = 0;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function ensureLoaded(): void {
  if (loaded) return;
  loaded = true;
  try {
    const rawEvents = readPreference(USAGE_EVENTS_KEY);
    if (rawEvents) {
      const parsed: unknown = JSON.parse(rawEvents);
      if (Array.isArray(parsed)) {
        eventsBuffer = parsed.slice(-MAX_USAGE_EVENTS) as UsageEvent[];
      }
    }
  } catch {
    eventsBuffer = [];
  }
  try {
    const rawRollup = readPreference(USAGE_ROLLUP_KEY);
    if (rawRollup) {
      const parsed = JSON.parse(rawRollup) as Partial<UsageLifetimeRollup>;
      rollup = {
        ...emptyRollup(),
        ...parsed,
        screenVisits: parsed.screenVisits ?? {},
        screenDwellMs: parsed.screenDwellMs ?? {},
        actionCounts: parsed.actionCounts ?? {},
        sheetCounts: parsed.sheetCounts ?? {},
        errorCounts: parsed.errorCounts ?? {},
      };
    }
  } catch {
    rollup = emptyRollup();
  }
}

function flushNow(): void {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  try {
    writePreference(USAGE_EVENTS_KEY, JSON.stringify(eventsBuffer));
    writePreference(USAGE_ROLLUP_KEY, JSON.stringify(rollup));
  } catch {
    // Ignore storage errors so tracking never interrupts user actions.
  }
}

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushNow();
  }, FLUSH_DEBOUNCE_MS);
}

function updateRollup(event: UsageEvent): void {
  if (rollup.firstSeenAt === null) rollup.firstSeenAt = event.t;
  rollup.lastSeenAt = event.t;
  rollup.totalEventsLogged += 1;
  if (event.k === 'screen') {
    rollup.screenVisits[event.name] = (rollup.screenVisits[event.name] ?? 0) + 1;
    const prevScreen = typeof event.meta?.prevScreen === 'string' ? event.meta.prevScreen : null;
    const prevMs = typeof event.meta?.prevMs === 'number' ? event.meta.prevMs : null;
    if (prevScreen && prevMs !== null) {
      rollup.screenDwellMs[prevScreen] = (rollup.screenDwellMs[prevScreen] ?? 0) + prevMs;
    }
  } else if (event.k === 'sheet') {
    rollup.sheetCounts[event.name] = (rollup.sheetCounts[event.name] ?? 0) + 1;
  } else if (event.k === 'error') {
    rollup.errorCounts[event.name] = (rollup.errorCounts[event.name] ?? 0) + 1;
  } else if (event.k === 'press' || event.k === 'toggle') {
    const label = event.screen ? `${event.screen} · ${event.name}` : event.name;
    rollup.actionCounts[label] = (rollup.actionCounts[label] ?? 0) + 1;
  }
}

function appendEvent(event: UsageEvent): void {
  ensureLoaded();
  updateRollup(event);
  eventsBuffer.push(event);
  if (eventsBuffer.length > MAX_USAGE_EVENTS) {
    eventsBuffer = eventsBuffer.slice(eventsBuffer.length - MAX_USAGE_EVENTS);
  }
  scheduleFlush();
}

export function isUsageTrackingEnabled(): boolean {
  return readBooleanPreference(USAGE_TRACKING_KEY, true);
}

export function setUsageTrackingEnabled(enabled: boolean): void {
  writePreference(USAGE_TRACKING_KEY, String(enabled));
}

/**
 * Records navigation transitions and computes dwell time on the previous screen.
 */
export function setCurrentUsageScreen(pathname: string): void {
  try {
    if (!isUsageTrackingEnabled()) {
      currentScreen = pathname;
      screenEnteredAt = Date.now();
      return;
    }
    const now = Date.now();
    if (currentScreen === pathname) return;
    const prevScreen = currentScreen;
    const prevMs = prevScreen && screenEnteredAt > 0 ? Math.max(0, now - screenEnteredAt) : undefined;
    currentScreen = pathname;
    screenEnteredAt = now;
    const meta: Record<string, string | number | boolean> | undefined =
      prevScreen !== undefined && prevMs !== undefined
        ? { prevScreen, prevMs }
        : undefined;
    appendEvent({
      t: now,
      k: 'screen',
      name: pathname,
      screen: pathname,
      ...(meta ? { meta } : {}),
    });
  } catch {
    // Never throw from analytics.
  }
}

/**
 * Tracks app foreground/background sessions and flushes pending events on backgrounding.
 */
export function trackAppStateChange(nextState: AppStateStatus): void {
  try {
    if (!isUsageTrackingEnabled()) return;
    ensureLoaded();
    const now = Date.now();
    if (nextState === 'active') {
      if (sessionStartedAt === 0) {
        sessionStartedAt = now;
        rollup.sessions += 1;
        appendEvent({ t: now, k: 'session', name: 'foreground', ...(currentScreen ? { screen: currentScreen } : {}) });
      }
    } else if (nextState === 'background' || nextState === 'inactive') {
      if (sessionStartedAt > 0) {
        const activeMs = Math.max(0, now - sessionStartedAt);
        rollup.activeMs += activeMs;
        sessionStartedAt = 0;
        appendEvent({ t: now, k: 'session', name: nextState, meta: { activeMs } });
      }
      flushNow();
    }
  } catch {
    // Never throw from analytics.
  }
}

/**
 * Records a user interaction event locally in a bounded ring buffer + lifetime rollup.
 */
export function trackUsage(
  kind: UsageEventKind,
  name: string,
  meta?: Record<string, string | number | boolean>,
): void {
  try {
    if (!isUsageTrackingEnabled()) return;
    appendEvent({
      t: Date.now(),
      k: kind,
      name,
      ...(currentScreen ? { screen: currentScreen } : {}),
      ...(meta ? { meta } : {}),
    });
  } catch {
    // Never throw from analytics.
  }
}

export function getUsageEvents(): readonly UsageEvent[] {
  ensureLoaded();
  return [...eventsBuffer];
}

export function getUsageLifetimeRollup(): UsageLifetimeRollup {
  ensureLoaded();
  return {
    ...rollup,
    screenVisits: { ...rollup.screenVisits },
    screenDwellMs: { ...rollup.screenDwellMs },
    actionCounts: { ...rollup.actionCounts },
    sheetCounts: { ...rollup.sheetCounts },
    errorCounts: { ...rollup.errorCounts },
  };
}

export function getUsageEventCount(): number {
  ensureLoaded();
  return rollup.totalEventsLogged > 0 ? rollup.totalEventsLogged : eventsBuffer.length;
}

export function clearUsageEvents(): void {
  loaded = true;
  eventsBuffer = [];
  rollup = emptyRollup();
  sessionStartedAt = 0;
  flushNow();
}

/** Resets in-memory state for unit tests. */
export function resetUsageTrackerForTest(): void {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  loaded = false;
  eventsBuffer = [];
  rollup = emptyRollup();
  currentScreen = undefined;
  screenEnteredAt = 0;
  sessionStartedAt = 0;
}

function topCounts(counts: Map<string, number>, limit = 25): { name: string; count: number }[] {
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([name, count]) => ({ name, count }));
}

export function buildUsageSummary(events: readonly UsageEvent[]): UsageSummary {
  const screenVisits: Record<string, number> = {};
  const screenDwellMs: Record<string, number> = {};
  const actionCounts = new Map<string, number>();
  const sheetCounts = new Map<string, number>();

  for (const event of events) {
    if (event.k === 'screen') {
      screenVisits[event.name] = (screenVisits[event.name] ?? 0) + 1;
      const prevScreen = typeof event.meta?.prevScreen === 'string' ? event.meta.prevScreen : null;
      const prevMs = typeof event.meta?.prevMs === 'number' ? event.meta.prevMs : null;
      if (prevScreen && prevMs !== null) {
        screenDwellMs[prevScreen] = (screenDwellMs[prevScreen] ?? 0) + prevMs;
      }
    } else if (event.k === 'sheet') {
      sheetCounts.set(event.name, (sheetCounts.get(event.name) ?? 0) + 1);
    } else if (event.k === 'press' || event.k === 'toggle') {
      const label = event.screen ? `${event.screen} · ${event.name}` : event.name;
      actionCounts.set(label, (actionCounts.get(label) ?? 0) + 1);
    }
  }

  return {
    totalEvents: events.length,
    screenVisits,
    screenDwellMs,
    topActions: topCounts(actionCounts),
    topSheets: topCounts(sheetCounts),
  };
}

/**
 * Flushes pending events and returns a formatted JSON export with lifetime rollups and recent events.
 */
export function exportUsageJson(): string {
  ensureLoaded();
  flushNow();
  const appVersion = Constants.expoConfig?.version ?? 'unknown';
  const eventsRaw = JSON.stringify(eventsBuffer);
  const rollupRaw = JSON.stringify(rollup);
  const payload: UsageExportPayload = {
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    appVersion,
    platform: Platform.OS,
    storageBytes: eventsRaw.length + rollupRaw.length,
    lifetime: getUsageLifetimeRollup(),
    summary: buildUsageSummary(eventsBuffer),
    events: [...eventsBuffer],
  };
  return JSON.stringify(payload, null, 2);
}
