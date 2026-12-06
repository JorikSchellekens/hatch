// The `hatch` API facade (SPEC section 7), built once per mini-app so that
// hatch.app.id and logging are scoped to the app that imports it.
// Implemented: app, device, store, shared, data, net, ble, launcher, nearby, share, and the
// phone data modules health, calendar, contacts, photos, notifications. The rest
// arrive in later steps and throw until then. sdk/hatch.d.ts must match this file exactly.
import { Linking, Platform, Share } from 'react-native';
import * as Device from 'expo-device';
import * as Application from 'expo-application';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Notifications from 'expo-notifications';
import { appDoc, appStore } from '@hatch/kit';
import HatchRuntime from '../../../modules/hatch-runtime';
import { emit, on } from './bus';
import { createBleFor, createNetFor } from './hardware';
import { createNearby, createShare } from './nearby';
import { HatchNearby, HatchShare } from '../../../modules/hatch-runtime/sharing';
import { createLauncher, type Launcher } from './launcher';
import { appData } from '../../../packages/kit/src/data';
import { createPersonal } from './personal';
import * as PersonalNative from '../../../modules/hatch-personal';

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

  const api = {
    app,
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
    fs: notYet('fs'),
    shell: notYet('shell'),
  };
  return opts?.dryRun ? dryRun(api) : api;
}

/** What a blocked call throws in a self-test; the report lists these apart from real errors. */
export const TEST_RUN_BLOCKED = 'Not used in a test run';

/**
 * A self-test (SPEC 4.4) runs the app for real but must not reach outside it:
 * no notifications, intents, other apps, links, sockets, Bluetooth, Nearby,
 * shell, or phone data (health, calendar, contacts, photos, notifications).
 * store and shared stay (they are scratch copies, kit shared.tsx).
 */
function dryRun<T extends Record<string, any>>(api: T): T {
  const blocked = (what: string) => () => {
    throw new Error(`${TEST_RUN_BLOCKED}: ${what}`);
  };
  const blockAll = (name: string, obj: unknown): unknown =>
    new Proxy({}, {
      get: (_t, k) => {
        const v = (obj as any)?.[k];
        if (typeof k !== 'string') return v;
        if (typeof v === 'function') return blocked(`${name}.${k}`);
        return v && typeof v === 'object' ? blockAll(`${name}.${k}`, v) : v;
      },
    });
  const keep = (name: string, obj: Record<string, any>, safe: string[]) => {
    const out: Record<string, any> = {};
    for (const k of Object.keys(obj)) out[k] = typeof obj[k] === 'function' && !safe.includes(k) ? blocked(`${name}.${k}`) : obj[k];
    return out;
  };
  return {
    ...api,
    app: keep('app', api.app, ['log', 'onMessage']),
    device: keep('device', api.device, ['info']),
    launcher: blockAll('launcher', api.launcher),
    ble: blockAll('ble', api.ble),
    nearby: blockAll('nearby', api.nearby),
    share: blockAll('share', api.share),
    net: blockAll('net', api.net),
    // Phone data would ask the person for grants from an off-screen test run.
    health: blockAll('health', api.health),
    calendar: blockAll('calendar', api.calendar),
    contacts: blockAll('contacts', api.contacts),
    photos: blockAll('photos', api.photos),
    notifications: blockAll('notifications', api.notifications),
  } as T;
}

export type Hatch = ReturnType<typeof createHatch>;
