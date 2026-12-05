// The `hatch` API facade (SPEC section 7), built once per mini-app so that
// hatch.app.id and logging are scoped to the app that imports it.
// A1 implements hatch.app and hatch.device; the rest arrive in later steps.
import { Linking, Platform, Share } from 'react-native';
import * as Device from 'expo-device';
import * as Application from 'expo-application';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Notifications from 'expo-notifications';
import HatchRuntime from '../../../modules/hatch-runtime';
import { emit, on } from './bus';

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

export function createHatch(appId: string, log: (level: string, args: unknown[]) => void) {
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

  return {
    app,
    device,
    ble: notYet('ble'),
    nearby: notYet('nearby'),
    wifiDirect: notYet('wifiDirect'),
    net: notYet('net'),
    fs: notYet('fs'),
    store: notYet('store'),
    shell: notYet('shell'),
  };
}

export type Hatch = ReturnType<typeof createHatch>;
