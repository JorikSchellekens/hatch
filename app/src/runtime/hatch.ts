// The `hatch` API facade (SPEC section 7), built once per mini-app so that
// hatch.app.id and logging are scoped to the app that imports it.
// Implemented: app, apps, device, store, shared, data, net, ble, launcher, nearby, share, group, worker, automations, and the
// phone data modules health, calendar, contacts, photos, notifications. The rest
// arrive in later steps and throw until then. sdk/hatch.d.ts must match this file exactly.
import { Linking, Platform, Share } from 'react-native';
import * as Device from 'expo-device';
import * as Application from 'expo-application';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Notifications from 'expo-notifications';
import { appDoc, appStore } from '@hatch/kit';
import { appGroups, appWorker } from '../../../packages/kit/src/groups';
import HatchRuntime from '../../../modules/hatch-runtime';
import { emit, on } from './bus';
import { onRelease } from './resources';
import { createBleFor, createNetFor } from './hardware';
import { createNearby, createShare } from './nearby';
import { HatchNearby, HatchShare } from '../../../modules/hatch-runtime/sharing';
import { createLauncher, type Launcher } from './launcher';
import { appData } from '../../../packages/kit/src/data';
import { appRules } from '../../../packages/kit/src/rules';
import { createPersonal } from './personal';
import * as PersonalNative from '../../../modules/hatch-personal';
import { testRunApi } from './testRun';
import { createApps } from './appsApi';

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

export function createHatch(appId: string, log: (level: string, args: unknown[]) => void, opts?: { dryRun?: boolean }) {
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
      on('app:message', (m: AppMessage) => {
        if (m.from !== appId) fn(m);
      }),
    ask: notYet('app.ask'),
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
    notify: async ({ title, body, id }: { title: string; body?: string; id?: string }) => {
      const perm = await Notifications.getPermissionsAsync();
      if (!perm.granted) {
        const asked = await Notifications.requestPermissionsAsync();
        if (!asked.granted) return false;
      }
      await ensureChannel();
      await Notifications.scheduleNotificationAsync({
        identifier: id ? `${appId}:${id}` : undefined,
        content: { title, body, data: { appId } },
        trigger: { channelId: 'apps' },
      });
      return true;
    },
    keepAwake: async (on: boolean) => {
      if (on) await activateKeepAwakeAsync(`hatch:${appId}`);
      else deactivateKeepAwake(`hatch:${appId}`);
    },
    openUrl: (url: string) => Linking.openURL(url),
    share: (text: string) => Share.share({ message: text }),
    startIntent: (spec: {
      action?: string;
      data?: string;
      package?: string;
      extras?: Record<string, string | number | boolean>;
    }) => HatchRuntime.startIntent(spec),
    launchApp: (pkg: string) => HatchRuntime.launchApp(pkg),
  };

  // Same data as the kit's useStore (this phone only, Hatch private storage).
  const kv = appStore(appId);
  const store = {
    get: <T = unknown>(key: string): T | undefined => kv.get<T>(key),
    set: (key: string, value: unknown) => kv.set(key, value),
    delete: (key: string) => kv.delete(key),
    all: () => kv.all(),
  };

  // The app's own Y.Doc, the same one useShared / useSharedList / useSharedText use.
  const shared = { doc: () => appDoc(appId) };

  // The person's data, shared across apps (SPEC 6.7). Other apps' collections ask first.
  const data = appData(appId);

  // Phone to phone (SPEC 7) and sending apps (SPEC 6.5); grants are checked natively.
  const nearby = createNearby(HatchNearby, appId);
  const share = createShare(HatchShare);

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
    appId
  );

  // Groups and the app's own worker (SPEC 6.10); native scopes both to this app.
  // The worker stops when the app closes or reloads (resources.ts).
  const worker = appWorker(appId);
  onRelease(appId, () => {
    try {
      worker.stop();
    } catch {}
  });

  // Rules (SPEC 6.9): live triggers end when the app closes or reloads (resources.ts).
  const automations = appRules(appId, { release: (fn) => onRelease(appId, fn) });

  const api = {
    app,
    apps: createApps(appId),
    device,
    store,
    shared,
    data,
    launcher: (launcherApi ??= createLauncher()),
    ble: createBleFor(appId),
    nearby,
    share,
    health: personal.health,
    calendar: personal.calendar,
    contacts: personal.contacts,
    photos: personal.photos,
    notifications: personal.notifications,
    wifiDirect: notYet('wifiDirect'),
    net: createNetFor(appId),
    group: appGroups(appId),
    worker,
    automations,
    fs: notYet('fs'),
    shell: notYet('shell'),
  };
  return opts?.dryRun ? testRunApi(api, (line) => log('info', [line])) : api;
}

// A self-test (SPEC 4.4) runs the app for real but must not reach outside it,
// and must not fail because of that: testRun.ts. store and shared stay (they
// are scratch copies, kit shared.tsx).
export { TEST_RUN_BLOCKED } from './testRun';

export type Hatch = ReturnType<typeof createHatch>;
