import { act, render } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import i18n from '../../../shared/i18n';
import { retestInputsChanged } from '../changed';
import { requestRetestPermission, syncRetestNotifications } from '../notifications';
import { RetestWatcher } from '../RetestWatcher';

type Scheduled = { identifier: string; content: { title: string; body: string; data: Record<string, unknown> }; trigger: { date?: Date } };
const mockScheduled: Scheduled[] = [];
const mockState = { permission: 'granted' as 'granted' | 'denied' | 'undetermined', response: null as unknown };
const mockNavigate = jest.fn();
let mockRetests: unknown[] = [];

jest.mock('expo-router', () => ({ router: { navigate: (...args: unknown[]) => mockNavigate(...args) } }));
jest.mock('../repository', () => ({ loadRetests: jest.fn(async () => mockRetests) }));
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => undefined),
  AndroidImportance: { DEFAULT: 3 },
  IosAuthorizationStatus: { PROVISIONAL: 3 },
  SchedulableTriggerInputTypes: { DATE: 'date', WEEKLY: 'weekly' },
  getPermissionsAsync: jest.fn(async () => ({ granted: mockState.permission === 'granted', canAskAgain: mockState.permission === 'undetermined' })),
  requestPermissionsAsync: jest.fn(async () => { mockState.permission = 'granted'; return { granted: true }; }),
  getAllScheduledNotificationsAsync: jest.fn(async () => [...mockScheduled]),
  scheduleNotificationAsync: jest.fn(async (request: Scheduled) => { mockScheduled.push(request); return request.identifier; }),
  cancelScheduledNotificationAsync: jest.fn(async (id: string) => { mockScheduled.splice(mockScheduled.findIndex((item) => item.identifier === id), 1); }),
  useLastNotificationResponse: () => mockState.response,
  clearLastNotificationResponse: jest.fn(),
}));

const WEEKLY = { identifier: 'weekly', content: { title: 'Time to train', body: '', data: { reminderId: 'workout-reminder' } }, trigger: {} };
const inDays = (days: number) => { const date = new Date(); date.setDate(date.getDate() + days); date.setHours(18, 0, 0, 0); return date; };
const retest = (exerciseId: string, at: Date, patch: { notify?: boolean; paused?: string | null } = {}) => ({
  rule: { exerciseId, notify: patch.notify ?? true }, name: exerciseId, metric: 'time', paused: patch.paused ?? null, state: { at },
  max: { value: 45, loadKg: null, at: new Date(at.getTime() - 21 * 86_400_000).toISOString() },
});
const ours = () => mockScheduled.filter((item) => item.content.data.retestExerciseId);

beforeAll(async () => { await i18n.changeLanguage('en'); });
beforeEach(() => {
  mockScheduled.splice(0, mockScheduled.length, WEEKLY);
  mockState.permission = 'granted';
  mockState.response = null;
  mockRetests = [];
  jest.clearAllMocks();
});
afterEach(() => { expect(mockScheduled).toContain(WEEKLY); });

describe('scheduled notifications', () => {
  it('are one for each test to come, saying what to beat', async () => {
    mockRetests = [retest('Dead Hang', inDays(4)), retest('Plank', inDays(9))];
    await syncRetestNotifications();
    expect(ours().map(({ content, trigger }) => [content.title, content.body, trigger.date])).toEqual([
      ['Time to test: Dead Hang', 'Last max 45 s, 3 weeks ago', inDays(4)], ['Time to test: Plank', 'Last max 45 s, 3 weeks ago', inDays(9)],
    ]);
  });

  it('are left alone when nothing changed, and made again when the day did', async () => {
    mockRetests = [retest('Dead Hang', inDays(4))];
    await syncRetestNotifications();
    await syncRetestNotifications();
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    mockRetests = [retest('Dead Hang', inDays(25))];
    await syncRetestNotifications();
    expect(ours().map(({ trigger }) => trigger.date)).toEqual([inDays(25)]);
  });

  it('are none for a test already due, resting, silent or removed', async () => {
    mockRetests = [retest('Dead Hang', inDays(4))];
    await syncRetestNotifications();
    mockRetests = [retest('Dead Hang', inDays(-1)), retest('Plank', inDays(3), { notify: false }), retest('L-sit', inDays(3), { paused: 'program' })];
    await syncRetestNotifications();
    expect(ours()).toEqual([]);
  });

  it('are none without the permission, which is not asked', async () => {
    mockState.permission = 'denied';
    mockRetests = [retest('Dead Hang', inDays(4))];
    await syncRetestNotifications();
    expect(ours()).toEqual([]);
    expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  });

  it('never fail the change that asked for them', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    (Notifications.getAllScheduledNotificationsAsync as jest.Mock).mockRejectedValueOnce(new Error('no'));
    await expect(syncRetestNotifications()).resolves.toBeUndefined();
    warn.mockRestore();
  });
});

it('asks for the permission only while it can be asked', async () => {
  mockState.permission = 'denied';
  expect(await requestRetestPermission()).toBe('denied');
  expect(Notifications.requestPermissionsAsync).not.toHaveBeenCalled();
  mockState.permission = 'undetermined';
  expect(await requestRetestPermission()).toBe('granted');
});

describe('while the app runs', () => {
  const flush = () => act(async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); });

  it('schedules at the start and after each change', async () => {
    mockRetests = [retest('Dead Hang', inDays(4))];
    render(<RetestWatcher />);
    await flush();
    expect(ours()).toHaveLength(1);
    mockRetests = [];
    retestInputsChanged();
    await flush();
    expect(ours()).toEqual([]);
  });

  it('opens the task of the notification that started the app, once', async () => {
    mockState.response = { notification: { date: 5, request: { content: { data: { retestExerciseId: 'dead-hang' } } } } };
    render(<RetestWatcher />);
    await flush();
    expect(mockNavigate).toHaveBeenCalledTimes(1);
    expect(mockNavigate).toHaveBeenCalledWith({ pathname: '/today', params: { retest: 'dead-hang', tap: '5' } });
    expect(Notifications.clearLastNotificationResponse).toHaveBeenCalled();
  });

  it('leaves the taps on other notifications alone', async () => {
    mockState.response = { notification: { date: 5, request: { content: { data: { reminderId: 'workout-reminder' } } } } };
    render(<RetestWatcher />);
    await flush();
    expect(mockNavigate).not.toHaveBeenCalled();
  });
});
