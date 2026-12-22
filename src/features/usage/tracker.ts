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

/** 3: ids folded to `[id]`, screen time counted only with the app in front, errors recorded. */
const ROLLUP_VERSION = 3;

export interface UsageLifetimeRollup {
  version: number;
  /** The screen in front right now, null in the background: still set at the next start, the app closed on its own. */
  inUse: string | null;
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
  schemaVersion: 3;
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

const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const ITEM_ID = new RegExp(`${ID}`, 'g');
/** Screens whose last part is the item's own name (the exercise library, programs, skills), not another screen. */
const NAMED_ITEM = /^(\/(?:exercise(?:\/history)?|program|skill|vbt\/exercise|pose|chain))\/(?!new$|user$|history$)([^/]+)$/;

/** The screen without the item it shows: "/workout/9148…" is "/workout/[id]", so visits to it add up. */
export function usageScreenName(pathname: string): string {
  return pathname.replace(ITEM_ID, '[id]').replace(NAMED_ITEM, '$1/[id]');
}

/** A short name for the item a screen shows, to follow one workout through the log. */
function itemRef(pathname: string): string | undefined {
  const id = pathname.match(ITEM_ID)?.[0];
  return id ? id.slice(0, 8) : pathname.match(NAMED_ITEM)?.[2];
}

/** Adds up the counts of an older log whose keys start with a screen that still has its id. */
function foldKeys(counts: Record<string, number>): Record<string, number> {
  const folded: Record<string, number> = {};
  for (const [key, value] of Object.entries(counts)) {
    const [screen, ...rest] = key.split(' · ');
    const name = [usageScreenName(screen), ...rest].join(' · ');
    folded[name] = (folded[name] ?? 0) + value;
  }
  return folded;
}

const emptyRollup = (): UsageLifetimeRollup => ({
  version: ROLLUP_VERSION,
  inUse: null,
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
/** The path with its item, to tell two workouts apart; `currentScreen` is the folded name. */
let currentPath: string | undefined;
/** When the screen came to the front; 0 while the app is in the background. */
let screenEnteredAt = 0;
/** Time already spent on the current screen before the app last went to the background. */
let screenDwellMs = 0;
/** Where the app was when it closed on its own last time; reported with the first session. */
let closedOn: string | null = null;
let sessionStartedAt = 0;
let inBackground = false;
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
      const current = parsed.version === ROLLUP_VERSION;
      closedOn = parsed.inUse ?? null;
      rollup = {
        ...emptyRollup(),
        ...parsed,
        version: ROLLUP_VERSION,
        inUse: null,
        screenVisits: current ? parsed.screenVisits ?? {} : foldKeys(parsed.screenVisits ?? {}),
        // Older logs counted hours in the background as time on the screen: that cannot be told apart, so it starts over.
        screenDwellMs: current ? parsed.screenDwellMs ?? {} : {},
        actionCounts: current ? parsed.actionCounts ?? {} : foldKeys(parsed.actionCounts ?? {}),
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
    const name = usageScreenName(pathname);
    if (!isUsageTrackingEnabled()) {
      currentScreen = name;
      currentPath = pathname;
      screenEnteredAt = Date.now();
      screenDwellMs = 0;
      return;
    }
    if (currentPath === pathname) return;
    ensureLoaded();
    const now = Date.now();
    const prevScreen = currentScreen;
    const prevMs = screenDwellMs + (screenEnteredAt > 0 ? Math.max(0, now - screenEnteredAt) : 0);
    currentScreen = name;
    currentPath = pathname;
    screenEnteredAt = inBackground ? 0 : now;
    screenDwellMs = 0;
    if (!inBackground) rollup.inUse = name;
    const ref = itemRef(pathname);
    const meta = { ...(prevScreen !== undefined ? { prevScreen, prevMs } : {}), ...(ref ? { ref } : {}) };
    appendEvent({
      t: now,
      k: 'screen',
      name,
      screen: name,
      ...(Object.keys(meta).length > 0 ? { meta } : {}),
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
        if (inBackground) screenEnteredAt = now;
        inBackground = false;
        if (closedOn) {
          appendEvent({ t: now, k: 'error', name: 'closed while in use', screen: closedOn });
          closedOn = null;
        }
        rollup.sessions += 1;
        rollup.inUse = currentScreen ?? null;
        const version = Constants.expoConfig?.version;
        appendEvent({ t: now, k: 'session', name: 'foreground', ...(currentScreen ? { screen: currentScreen } : {}), ...(version ? { meta: { version } } : {}) });
      }
    } else if (nextState === 'background' || nextState === 'inactive') {
      if (screenEnteredAt > 0) screenDwellMs += Math.max(0, now - screenEnteredAt);
      screenEnteredAt = 0;
      inBackground = true;
      rollup.inUse = null;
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

/** An error the user met: a screen that failed to render, or one nobody caught. Saved at once: the app may be closing. */
export function trackUsageError(name: string, error: unknown): void {
  trackUsage('error', name, { message: String(error instanceof Error ? error.message : error).slice(0, 160) });
  try {
    if (isUsageTrackingEnabled()) flushNow();
  } catch {
    // Never throw from analytics.
  }
}

let errorsInstalled = false;

/** Records JavaScript errors nobody caught, then lets React Native handle them as before. */
export function installUsageErrorTracking(): void {
  type Handler = (error: unknown, isFatal?: boolean) => void;
  const utils = (globalThis as { ErrorUtils?: { getGlobalHandler: () => Handler; setGlobalHandler: (handler: Handler) => void } }).ErrorUtils;
  if (errorsInstalled || !utils) return;
  errorsInstalled = true;
  const previous = utils.getGlobalHandler();
  utils.setGlobalHandler((error, isFatal) => {
    trackUsageError(isFatal ? 'fatal' : 'uncaught', error);
    previous?.(error, isFatal);
  });
}

/** Writes what is still waiting to be saved. */
export function flushUsage(): void {
  flushNow();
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

/** Forgets everything in memory, as a new start of the app does. For tests. */
export function restartUsageTrackerForTest(): void {
  resetUsageTrackerForTest();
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
  currentPath = undefined;
  screenEnteredAt = 0;
  screenDwellMs = 0;
  closedOn = null;
  inBackground = false;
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
    schemaVersion: 3,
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
