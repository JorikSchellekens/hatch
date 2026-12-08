// A tap on an app's notification opens that app (SPEC 6.6, intents). When the
// app passed `open` to hatch.device.notify, the app gets it as its open target
// (useOpenTarget: {group?, collection, id}). Installed once, in home's
// instance, so a tap opens the app once.
import * as Notifications from 'expo-notifications';
import HatchRuntime from '../../../modules/hatch-runtime';

const ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
let installed = false;

function opened(r: Notifications.NotificationResponse | null) {
  const d = r?.notification.request.content.data as { appId?: unknown; open?: unknown } | undefined;
  if (!d || typeof d.appId !== 'string' || !ID_RE.test(d.appId)) return;
  const open = d.open && typeof d.open === 'object' ? JSON.stringify(d.open) : null;
  try {
    HatchRuntime.openAppWith(d.appId, { open });
  } catch {}
}

export function installNotifyTaps() {
  if (installed) return;
  installed = true;
  Notifications.addNotificationResponseReceivedListener(opened);
  // Hatch was started by the tap.
  Notifications.getLastNotificationResponseAsync().then(
    (r) => {
      if (r && Date.now() - r.notification.date < 60_000) opened(r);
    },
    () => {}
  );
}
