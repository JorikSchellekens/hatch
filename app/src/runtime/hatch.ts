// The `hatch` API facade (SPEC section 7), built once per mini-app so that
// hatch.app.id and logging are scoped to the app that imports it.
// Implemented: app, apps, device, data, groups, net, ble, launcher, nearby, share, worker, automations, and the
// phone data modules health, calendar, contacts, photos, notifications. The rest
// arrive in later steps and throw until then. sdk/hatch.d.ts must match this file exactly.
import { Linking, Platform, Share } from 'react-native';
import * as Device from 'expo-device';
import * as Application from 'expo-application';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Notifications from 'expo-notifications';
import { data as dataOf, groups as groupsOf } from '../../../packages/kit/src/records';
import { onOpen, openTargetOf, type OpenTarget } from '../../../packages/kit/src/openTarget';
import { appWorker } from '../../../packages/kit/src/worker';
import HatchRuntime from '../../../modules/hatch-runtime';
import { emit, on } from './bus';
import { onRelease, type OnRelease } from './resources';
import { hasSurface } from './errors';
import { createBleFor, createNetFor } from './hardware';
import { createNearby, createShare, isHatchLink } from './nearby';
import { HatchNearby, HatchShare } from '../../../modules/hatch-runtime/sharing';
import { createLauncher, type Launcher } from './launcher';
import { appRules } from '../../../packages/kit/src/rules';
import { createPersonal } from './personal';
import * as PersonalNative from '../../../modules/hatch-personal';
import { testRunApi } from './testRun';
import { createApps } from './appsApi';
import { setExpiry } from '../engine/client';

// Launcher APIs (SPEC 3.1): used by the home app, available to any app. One per runtime.
let launcherApi: Launcher | null = null;

export type AppMessage = { from: string; channel: string; data: unknown };

let channelReady: Promise<void> | null = null;
function ensureChannel() {
  if (!channelReady) {
    channelReady = (async () => {
      await Notifications.setNotificationChannelAsync('apps', {
        name: 'Your apps',
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    })();
  }
  return channelReady;
}

export function createHatch(appId: string, log: (level: string, args: unknown[]) => void, opts?: { dryRun?: boolean; /** Code run with no screen: what it opens ends with the run. */ release?: OnRelease }) {
  const release: OnRelease = opts?.release ?? ((fn) => onRelease(appId, fn));
  /** A listener that goes with the code that added it. */
  const owned = (off: () => void) => {
    const forget = release(off);
    return () => {
      forget();
      off();
    };
  };
  const notYet = (what: string) => () => {
    throw new Error(`hatch.${what} is not available yet in this version of Hatch`);
  };

  const app = {
    id: appId,
    reload: () => emit('app:reload', appId),
    close: () => HatchRuntime.closeApp(appId),
    log: (...args: unknown[]) => log('log', args),
    openApp: (id: string) => HatchRuntime.openApp(id, null, null),
    broadcast: (channel: string, data: unknown) =>
      emit('app:message', { from: appId, channel, data } satisfies AppMessage),
    /** Listen for broadcasts from other running apps. Returns an unsubscribe function. */
    onMessage: (fn: (m: AppMessage) => void) =>
      owned(
        on('app:message', (m: AppMessage) => {
          if (m.from !== appId) fn(m);
        })
      ),
    ask: notYet('app.ask'),
    /** Puts this app away at `at` (ms or Date), like Remove from home; null keeps it. Resolves the saved local time. */
    expire: (at: number | Date | null) => setExpiry(appId, at == null ? null : at instanceof Date ? at.getTime() : at),
    /** What Hatch opened the app for (an invite, a notification tap, a share), or null. */
    openTarget: (): OpenTarget | null => openTargetOf(appId),
    /** Called for every later open (useOpenTarget in components). */
    onOpen: (fn: (t: OpenTarget) => void) => owned(onOpen(appId, fn)),
  };

  const device = {
    info: () => ({
      manufacturer: Device.manufacturer,
      model: Device.modelName,
      osVersion: Device.osVersion,
      sdk: Platform.Version as number,
      hatchVersion: Application.nativeApplicationVersion,
      hatchBuild: Application.nativeBuildVersion,
    }),
    notify: async ({ title, body, id, open }: { title: string; body?: string; id?: string; open?: { group?: string; collection: string; id: string } }) => {
      const perm = await Notifications.getPermissionsAsync();
      if (!perm.granted) {
        const asked = await Notifications.requestPermissionsAsync();
        if (!asked.granted) return false;
      }
      await ensureChannel();
      await Notifications.scheduleNotificationAsync({
        identifier: id ? `${appId}:${id}` : undefined,
        // A tap opens the app on `open` (notifyTaps.ts, app.json "handles.open").
        content: { title, body, data: open ? { appId, open: { group: open.group, collection: open.collection, id: open.id } } : { appId } },
        trigger: { channelId: 'apps' },
      });
      return true;
    },
    keepAwake: async (on: boolean) => {
      if (on) await activateKeepAwakeAsync(`hatch:${appId}`);
      else deactivateKeepAwake(`hatch:${appId}`);
    },
    // A Hatch link (an app or a group invite) opens Hatch's own receive flow, never the browser.
    openUrl: async (url: string) => {
      if (isHatchLink(url) && HatchShare.openLink(url)) return;
      await Linking.openURL(url);
    },
    share: (text: string) => Share.share({ message: text }),
    startIntent: (spec: {
      action?: string;
      data?: string;
      package?: string;
      extras?: Record<string, string | number | boolean>;
    }) => HatchRuntime.startIntent(spec),
    launchApp: (pkg: string) => HatchRuntime.launchApp(pkg),
  };

  // The one data layer (SPEC 6.6): the personal scope (this app's records,
  // synced to the owner's devices), a group, or {app} for another app's (asks).
  const data = (scope?: string | { app: string } | null) => dataOf(appId, scope);
  const groups = groupsOf(appId);

  // Phone to phone (SPEC 7) and sending apps (SPEC 6.5); grants are checked natively.
  const nearby = createNearby(HatchNearby, appId, (_id, fn) => release(fn));
  const share = createShare(HatchShare, appId);

  // Phone data: Health Connect, calendar, contacts, photos, other apps' notifications.
  // Grants are checked natively and asked once per app.
  const personal = createPersonal(
    {
      health: PersonalNative.HatchHealth,
      calendar: PersonalNative.HatchCalendar,
      contacts: PersonalNative.HatchContacts,
      photos: PersonalNative.HatchPhotos,
      notifications: PersonalNative.HatchNotifications,
    },
    appId,
    (_id, fn) => release(fn)
  );

  // The app's own worker (SPEC 6.10); native scopes it to this app.
  // The worker stops when the app closes or reloads (resources.ts). An app has one worker, so an
  // action with no screen stops the one it started, unless the app is open and may be using it.
  const worker = appWorker(appId, release);
  let started = false;
  const { start } = worker;
  worker.start = () => {
    started = true;
    return start();
  };
  release(() => {
    if (opts?.release && (!started || hasSurface(appId))) return;
    try {
      worker.stop();
    } catch {}
  });

  // Rules (SPEC 6.9): live triggers end when the app closes or reloads (resources.ts).
  const automations = appRules(appId, { release });
  const ble = createBleFor(appId, release);

  const api = {
    app,
    apps: createApps(appId),
    device,
    data,
    groups,
    launcher: (launcherApi ??= createLauncher()),
    ble,
    nearby,
    share,
    health: personal.health,
    calendar: personal.calendar,
    contacts: personal.contacts,
    photos: personal.photos,
    notifications: personal.notifications,
    wifiDirect: notYet('wifiDirect'),
    net: createNetFor(release),
    worker,
    automations,
    fs: notYet('fs'),
    shell: notYet('shell'),
  };
  return opts?.dryRun ? testRunApi(api, (line) => log('info', [line])) : api;
}

// A self-test (SPEC 4.4) runs the app for real but must not reach outside it,
// and must not fail because of that: testRun.ts. data stays (a scratch copy:
// reads from the real app, writes in memory, kit records.ts).
export { TEST_RUN_BLOCKED } from './testRun';

export type Hatch = ReturnType<typeof createHatch>;
