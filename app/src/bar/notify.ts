// "Tell me when it's back" (INTERACTION 4.12, owner decision 9): one local
// notification at the time Claude's limit resets. Uses the notification
// permission onboarding already asks for (asked again here if missing).
import * as Notifications from 'expo-notifications';

const ID = 'hatch-limit-back';
const CHANNEL = 'hatch';
const TITLE = 'Claude is back'; // notify.limitBack.title
const BODY = 'You can make changes again.'; // notify.limitBack.body

async function allowed(): Promise<boolean> {
  try {
    const now = await Notifications.getPermissionsAsync();
    if (now.granted) return true;
    if (!now.canAskAgain) return false;
    return (await Notifications.requestPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

/** Schedules the "Claude is back" notification for `atMs`. False when it could not be scheduled. */
export async function scheduleLimitBack(atMs: number): Promise<boolean> {
  if (!Number.isFinite(atMs) || atMs <= Date.now()) return false;
  if (!(await allowed())) return false;
  try {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'Hatch', // PLACEHOLDER: no COPY.md key for the channel name yet
      importance: Notifications.AndroidImportance.DEFAULT,
    });
    await Notifications.cancelScheduledNotificationAsync(ID).catch(() => {});
    await Notifications.scheduleNotificationAsync({
      identifier: ID,
      content: { title: TITLE, body: BODY },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(atMs), channelId: CHANNEL },
    });
    return true;
  } catch {
    return false;
  }
}

export async function cancelLimitBack() {
  await Notifications.cancelScheduledNotificationAsync(ID).catch(() => {});
}
