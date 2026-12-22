import {
  MAX_USAGE_EVENTS,
  clearUsageEvents,
  exportUsageJson,
  flushUsage,
  getUsageEventCount,
  getUsageEvents,
  getUsageLifetimeRollup,
  isUsageTrackingEnabled,
  resetUsageTrackerForTest,
  restartUsageTrackerForTest,
  setCurrentUsageScreen,
  setUsageTrackingEnabled,
  trackAppStateChange,
  trackUsage,
  trackUsageError,
  usageScreenName,
} from '../tracker';
import { USAGE_ROLLUP_KEY, writePreference } from '../../../shared/settings/preferences';

const mockStore = new Map<string, string>();

jest.mock('../../../shared/settings/preferences', () => ({
  USAGE_TRACKING_KEY: 'usage.tracking',
  USAGE_EVENTS_KEY: 'usage.events',
  USAGE_ROLLUP_KEY: 'usage.rollup',
  readPreference: (key: string) => mockStore.get(key) ?? null,
  writePreference: (key: string, value: string) => {
    mockStore.set(key, value);
  },
  readBooleanPreference: (key: string, fallback: boolean) => {
    const val = mockStore.get(key);
    return val === undefined ? fallback : val === 'true';
  },
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { version: '0.84.8' } },
}));

beforeEach(() => {
  mockStore.clear();
  resetUsageTrackerForTest();
});

describe('usage tracker', () => {
  it('records screen transitions with dwell time, sessions, and lifetime rollups', () => {
    const nowSpy = jest.spyOn(Date, 'now');
    nowSpy.mockReturnValueOnce(1000);
    trackAppStateChange('active');

    nowSpy.mockReturnValueOnce(1200);
    setCurrentUsageScreen('/(tabs)/today');

    nowSpy.mockReturnValueOnce(1500);
    trackUsage('press', 'Start workout', { variant: 'primary' });

    nowSpy.mockReturnValueOnce(4500);
    setCurrentUsageScreen('/workout/[id]');

    nowSpy.mockReturnValueOnce(5000);
    trackUsage('sheet', 'Finish workout');

    nowSpy.mockReturnValueOnce(7000);
    trackAppStateChange('background');

    const events = getUsageEvents();
    expect(events.length).toBeGreaterThanOrEqual(5);
    expect(events[2]).toMatchObject({ k: 'press', name: 'Start workout', screen: '/(tabs)/today', meta: { variant: 'primary' } });
    expect(events[3]).toMatchObject({ k: 'screen', name: '/workout/[id]', meta: { prevScreen: '/(tabs)/today', prevMs: 3300 } });

    const parsed = JSON.parse(exportUsageJson());
    expect(parsed.schemaVersion).toBe(3);
    expect(parsed.appVersion).toBe('0.84.8');
    expect(parsed.storageBytes).toBeGreaterThan(0);
    expect(parsed.lifetime.sessions).toBe(1);
    expect(parsed.lifetime.activeMs).toBe(6000);
    expect(parsed.lifetime.screenDwellMs['/(tabs)/today']).toBe(3300);
    expect(parsed.summary.topActions[0]).toEqual({ name: '/(tabs)/today · Start workout', count: 1 });
    expect(parsed.summary.topSheets[0]).toEqual({ name: 'Finish workout', count: 1 });
    nowSpy.mockRestore();
  });

  it('keeps lifetime rollup counts even after the recent ring buffer rolls over', () => {
    expect(isUsageTrackingEnabled()).toBe(true);
    setUsageTrackingEnabled(false);
    expect(isUsageTrackingEnabled()).toBe(false);

    trackUsage('press', 'Ignored');
    expect(getUsageEventCount()).toBe(0);

    setUsageTrackingEnabled(true);
    for (let i = 0; i < MAX_USAGE_EVENTS + 25; i += 1) {
      trackUsage('press', `Action ${i}`);
    }
    expect(getUsageEvents()).toHaveLength(MAX_USAGE_EVENTS);
    expect(getUsageEvents()[0].name).toBe('Action 25');
    expect(getUsageLifetimeRollup().totalEventsLogged).toBe(MAX_USAGE_EVENTS + 25);
    expect(getUsageEventCount()).toBe(MAX_USAGE_EVENTS + 25);

    clearUsageEvents();
    expect(getUsageEvents()).toHaveLength(0);
    expect(getUsageEventCount()).toBe(0);
  });

  it('counts only the time the app is in front on a screen', () => {
    const clock = jest.spyOn(Date, 'now');
    clock.mockReturnValue(1_000);
    trackAppStateChange('active');
    setCurrentUsageScreen('/stats');
    clock.mockReturnValue(11_000);
    trackAppStateChange('background');
    clock.mockReturnValue(43_000_000);
    trackAppStateChange('active');
    clock.mockReturnValue(43_005_000);
    setCurrentUsageScreen('/today');
    expect(getUsageLifetimeRollup().screenDwellMs['/stats']).toBe(15_000);
    clock.mockRestore();
  });

  it('groups screens that show one item, and tells the items apart by a short reference', () => {
    expect(usageScreenName('/workout/9148d1a2-1a58-4579-a12e-1f54bab4f835')).toBe('/workout/[id]');
    expect(usageScreenName('/workout/entry/9148d1a2-1a58-4579-a12e-1f54bab4f835')).toBe('/workout/entry/[id]');
    expect(usageScreenName('/exercise/pull-up')).toBe('/exercise/[id]');
    expect(usageScreenName('/exercise/new')).toBe('/exercise/new');
    expect(usageScreenName('/today')).toBe('/today');
    setCurrentUsageScreen('/exercise/pull-up');
    setCurrentUsageScreen('/exercise/tuck-planche');
    expect(getUsageLifetimeRollup().screenVisits).toEqual({ '/exercise/[id]': 2 });
    expect(getUsageEvents().map((event) => event.meta?.ref)).toEqual(['pull-up', 'tuck-planche']);
  });

  it('records errors at once, shortened', () => {
    trackUsageError('render', new Error('x'.repeat(500)));
    expect(getUsageLifetimeRollup().errorCounts).toEqual({ render: 1 });
    expect(String(getUsageEvents()[0].meta?.message).length).toBe(160);
  });

  it('notices that the app closed while it was in use, and not after a normal exit', () => {
    trackAppStateChange('active');
    setCurrentUsageScreen('/vbt/live');
    flushUsage();
    restartUsageTrackerForTest();
    trackAppStateChange('active');
    expect(getUsageLifetimeRollup().errorCounts).toEqual({ 'closed while in use': 1 });
    expect(getUsageEvents().find((event) => event.k === 'error')?.screen).toBe('/vbt/live');
    trackAppStateChange('background');
    restartUsageTrackerForTest();
    trackAppStateChange('active');
    expect(getUsageLifetimeRollup().errorCounts).toEqual({ 'closed while in use': 1 });
  });

  it('folds the ids of an older log and drops its screen times, which counted the background', () => {
    trackAppStateChange('active');
    trackAppStateChange('background');
    const id = '9148d1a2-1a58-4579-a12e-1f54bab4f835';
    const old = { ...getUsageLifetimeRollup(), version: undefined, screenVisits: { [`/workout/${id}`]: 2, '/workout/new': 1, '/today': 3 }, screenDwellMs: { '/stats': 43_000_000 }, actionCounts: { [`/workout/${id} · Done`]: 4 } };
    writePreference(USAGE_ROLLUP_KEY, JSON.stringify(old));
    restartUsageTrackerForTest();
    expect(getUsageLifetimeRollup()).toMatchObject({ screenVisits: { '/workout/[id]': 2, '/workout/new': 1, '/today': 3 }, screenDwellMs: {}, actionCounts: { '/workout/[id] · Done': 4 }, sessions: 1 });
  });
});
