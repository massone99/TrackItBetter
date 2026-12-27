import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { retestOf, watchRetestNotifications } from './notifications';

/** Keeps the retest notifications right, and opens the task of the one tapped, also when the tap started the app. Not for the web. */
export function RetestWatcher() {
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => watchRetestNotifications(), []);
  useEffect(() => {
    if (!response) return;
    const exerciseId = retestOf(response.notification.request.content);
    if (!exerciseId) return;
    // Otherwise the next start of the app would open it again.
    Notifications.clearLastNotificationResponse();
    router.navigate({ pathname: '/today', params: { retest: exerciseId, tap: String(response.notification.date) } });
  }, [response]);
  return null;
}
