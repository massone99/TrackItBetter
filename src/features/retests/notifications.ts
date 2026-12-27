import * as Notifications from 'expo-notifications';
import { AppState, Platform } from 'react-native';
import i18n from '../../shared/i18n';
import { getReminderPermission, type ReminderPermission } from '../reminders/notifications';
import { onRetestInputsChange } from './changed';
import { loadRetests } from './repository';
import { lastMaxText } from './text';

const CHANNEL_ID = 'max-retests';
const PREFIX = 'retest:';

/** The exercise a notification asks to test; null for any other notification. */
export function retestOf(content: { data?: Record<string, unknown> | null }): string | null {
  const id = content.data?.retestExerciseId;
  return typeof id === 'string' ? id : null;
}

async function ensureChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, { name: i18n.t('retests.title'), importance: Notifications.AndroidImportance.DEFAULT });
}

/** Asks for the permission if it can still be asked. */
export async function requestRetestPermission(): Promise<ReminderPermission> {
  if (Platform.OS === 'web') return 'denied';
  // Android 13 shows the question only once the app has a channel.
  await ensureChannel();
  const current = await getReminderPermission();
  if (current !== 'undetermined') return current;
  await Notifications.requestPermissionsAsync();
  return getReminderPermission();
}

/** Makes the scheduled notifications match the rules: one for each test still to come, none for the others. */
async function sync(): Promise<void> {
  const scheduled = (await Notifications.getAllScheduledNotificationsAsync()).filter(({ content }) => retestOf(content) !== null);
  const now = new Date();
  const allowed = await getReminderPermission() === 'granted';
  const wanted = new Map<string, { title: string; body: string; at: Date; exerciseId: string }>((allowed ? await loadRetests(now) : [])
    .filter(({ rule, paused, state }) => rule.notify && !paused && state.at > now)
    .map(({ rule, name, metric, max, state }) => {
      const title = i18n.t('retests.notificationTitle', { name });
      const body = lastMaxText(max, metric, state.at, i18n.t);
      // The whole content is in the id, so a notification already right is left alone and any other is made again.
      return [`${PREFIX}${rule.exerciseId}:${state.at.getTime()}:${title}:${body}`, { title, body, at: state.at, exerciseId: rule.exerciseId }] as const;
    }));
  const known = new Set(scheduled.map(({ identifier }) => identifier));
  await Promise.all(scheduled.filter(({ identifier }) => !wanted.has(identifier)).map(({ identifier }) => Notifications.cancelScheduledNotificationAsync(identifier)));
  const missing = [...wanted].filter(([identifier]) => !known.has(identifier));
  if (missing.length === 0) return;
  await ensureChannel();
  for (const [identifier, { title, body, at, exerciseId }] of missing) {
    await Notifications.scheduleNotificationAsync({
      identifier,
      content: { title, body, data: { retestExerciseId: exerciseId } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, ...(Platform.OS === 'android' ? { channelId: CHANNEL_ID } : {}) },
    });
  }
}

let running: Promise<void> | null = null;
let again = false;

/** One at a time: a change that comes meanwhile runs it once more at the end. Never fails: the task on Today does not depend on it. */
export function syncRetestNotifications(): Promise<void> {
  if (Platform.OS === 'web') return Promise.resolve();
  if (running) { again = true; return running; }
  running = (async () => {
    do {
      again = false;
      await sync().catch((error: unknown) => console.warn('Retest notifications failed', error));
    } while (again);
  })().finally(() => { running = null; });
  return running;
}

/**
 * Keeps the notifications right while the app is open: at the start (a backup restored, a new install), after each
 * change, and on coming back (the permission or the time zone may have changed).
 */
export function watchRetestNotifications(): () => void {
  const stop = onRetestInputsChange(() => void syncRetestNotifications());
  const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') void syncRetestNotifications(); });
  void syncRetestNotifications();
  return () => { stop(); subscription.remove(); };
}
