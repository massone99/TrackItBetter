import {
  MAX_USAGE_EVENTS,
  clearUsageEvents,
  exportUsageJson,
  getUsageEventCount,
  getUsageEvents,
  getUsageLifetimeRollup,
  isUsageTrackingEnabled,
  resetUsageTrackerForTest,
  setCurrentUsageScreen,
  setUsageTrackingEnabled,
  trackAppStateChange,
  trackUsage,
} from '../tracker';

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
    expect(parsed.schemaVersion).toBe(2);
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
});
