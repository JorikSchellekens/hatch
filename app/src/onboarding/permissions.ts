// Every Android setting Hatch itself uses, one at a time: what it is for, whether
// it is on, and how to ask. Home asks at the moment one matters (asks.ts); the
// "What Hatch may do" screen lists them all (SetupScreen.tsx). Android's own prompt
// or settings page decides, always. Not here: files (the first run, FirstRun.tsx),
// and camera, location, contacts and calendar, which the app that uses them asks for.
import { AppState, Linking, PermissionsAndroid, Platform, type Permission } from 'react-native';
import * as Application from 'expo-application';
import * as Battery from 'expo-battery';
import type { IntentLauncherParams } from 'expo-intent-launcher';
import HatchLauncher from '../../../modules/hatch-launcher';
import HatchUpdate from '../../../modules/hatch-engine/update';
import { S } from '../strings';
import { O } from './strings';

export type PermId = 'home' | 'notifications' | 'battery' | 'updates' | 'rescue' | 'dots' | 'mic' | 'nearby';

/** The list on "What Hatch may do", in order. `glyph`: a Material Community icon name. */
export const PERMS: { id: PermId; name: string; why: string; glyph: string }[] = [
  { id: 'home', ...O.perms.home, glyph: 'home-outline' },
  { id: 'notifications', ...O.perms.notifications, glyph: 'bell-outline' },
  { id: 'battery', ...O.perms.battery, glyph: 'battery-heart-variant' },
  { id: 'updates', ...O.perms.updates, glyph: 'tray-arrow-down' },
  { id: 'rescue', ...O.perms.rescue, glyph: 'lifebuoy' },
  { id: 'dots', ...O.perms.dots, glyph: 'bell-badge-outline' },
  { id: 'mic', ...O.perms.mic, glyph: 'microphone-outline' },
  { id: 'nearby', ...O.perms.nearby, glyph: 'access-point' },
];

const P = PermissionsAndroid.PERMISSIONS;
const api = typeof Platform.Version === 'number' ? Platform.Version : 0;

const RUNTIME: Partial<Record<PermId, Permission[]>> = {
  mic: [P.RECORD_AUDIO],
  notifications: api >= 33 ? [P.POST_NOTIFICATIONS] : [],
  // The same set NearbyHub.kt asks for when an app first looks for phones nearby (approximate location is enough).
  nearby: [P.ACCESS_COARSE_LOCATION, ...(api >= 31 ? [P.BLUETOOTH_SCAN, P.BLUETOOTH_CONNECT, P.BLUETOOTH_ADVERTISE] : []), ...(api >= 33 ? [P.NEARBY_WIFI_DEVICES] : [])],
};

const pkg = () => Application.applicationId ?? 'dev.hatch';

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

/** On now? Read from Android each time, never remembered. */
export async function isOn(id: PermId): Promise<boolean> {
  switch (id) {
    case 'home':
      return safe(() => !!HatchLauncher?.isDefaultHome(), false);
    case 'rescue':
      return safe(() => HatchLauncher?.rescueTileAdded?.() ?? false, false);
    case 'dots':
      return safe(() => !!HatchLauncher?.hasNotificationAccess(), false);
    case 'updates':
      return safe(() => HatchUpdate?.status().canInstall ?? false, false);
    case 'battery':
      return Battery.isBatteryOptimizationEnabledAsync().then((limited) => !limited, () => false);
    default:
      for (const p of RUNTIME[id] ?? []) if (!(await PermissionsAndroid.check(p))) return false;
      return true;
  }
}

/**
 * Asks Android for one, and resolves with whether it is on when the person is back.
 * `hint`: a line to show while a system screen needs explaining.
 */
export async function ask(id: PermId, hint: (text: string | null) => void = () => {}): Promise<boolean> {
  try {
    await show(id, hint);
  } finally {
    if (id !== 'rescue') hint(null);
  }
  return isOn(id);
}

async function show(id: PermId, hint: (text: string | null) => void): Promise<void> {
  switch (id) {
    case 'home':
      safe(() => HatchLauncher?.openHomePicker(), undefined);
      return untilBack();
    case 'rescue': {
      const added = await (HatchLauncher?.addRescueTile?.() ?? Promise.resolve(false)).catch(() => false);
      // Before Android 13 only a person can put a button there: say how.
      hint(added || (await isOn('rescue')) ? null : S.rescueAddTileHint);
      return;
    }
    case 'dots':
      // Android 13+ holds this back for apps from outside the Play Store until
      // "Allow restricted settings" is tapped in Hatch's App info.
      if (api >= 33 && !(await isOn('dots'))) {
        hint(O.permsRestricted);
        safe(() => HatchLauncher?.openHatchAppInfo(), undefined);
        await untilBack();
        hint(null);
      }
      safe(() => HatchLauncher?.openNotificationAccess(), undefined);
      return untilBack();
    case 'updates':
      // SelfUpdate.kt goes on with a waiting update by itself once this is on.
      safe(() => HatchUpdate?.openAllowSettings(), undefined);
      return untilBack();
    case 'battery':
      if (!(await isOn('battery')))
        await startFirst([
          { action: 'android.settings.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS', params: { data: `package:${pkg()}` } },
          { action: 'android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS' },
        ]);
      if (isSamsung()) {
        hint(O.permsSleepGuide);
        // One UI battery screens; the class names differ between One UI versions
        // (needs checking on the S23). The last fallback is the battery settings.
        await startFirst([
          { action: 'android.intent.action.MAIN', params: { packageName: 'com.samsung.android.lool', className: 'com.samsung.android.sm.battery.ui.BatteryActivity' } },
          { action: 'android.intent.action.MAIN', params: { packageName: 'com.samsung.android.sm', className: 'com.samsung.android.sm.battery.ui.BatteryActivity' } },
          { action: 'android.intent.action.MAIN', params: { packageName: 'com.samsung.android.lool', className: 'com.samsung.android.sm.ui.battery.BatteryActivity' } },
          { action: 'android.intent.action.POWER_USAGE_SUMMARY' },
        ]);
      }
      return;
    default: {
      const r = await PermissionsAndroid.requestMultiple(RUNTIME[id] ?? []);
      // Refused twice: Android shows nothing any more, only its settings page can change it.
      if (Object.values(r).includes(PermissionsAndroid.RESULTS.NEVER_ASK_AGAIN)) {
        await Linking.openSettings().catch(() => {});
        await untilBack();
      }
    }
  }
}

/** Resolves when Hatch is in front again after a system screen (or after `ms` if it never left). */
export function untilBack(ms = 1500): Promise<void> {
  return new Promise((resolve) => {
    let left = AppState.currentState !== 'active';
    const timer = setTimeout(() => {
      if (!left) done();
    }, ms);
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') left = true;
      else if (left) done();
    });
    function done() {
      clearTimeout(timer);
      sub.remove();
      resolve();
    }
  });
}

async function startFirst(candidates: { action: string; params?: IntentLauncherParams }[]): Promise<boolean> {
  // Loaded here and not with this file: an app from someone else has no such library (GatedModules.kt).
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const IntentLauncher = require('expo-intent-launcher') as typeof import('expo-intent-launcher');
  for (const c of candidates) {
    try {
      await IntentLauncher.startActivityAsync(c.action, c.params);
      return true;
    } catch {}
  }
  return false;
}

function isSamsung(): boolean {
  const c = (Platform.constants as { Manufacturer?: string; Brand?: string } | undefined) ?? {};
  return /samsung/i.test(`${c.Manufacturer ?? ''} ${c.Brand ?? ''}`);
}

/** Android's storage settings, to make room. */
export const openStorageSettings = () => startFirst([{ action: 'android.settings.INTERNAL_STORAGE_SETTINGS' }, { action: 'android.settings.SETTINGS' }]);

/** Google's backup settings: they save Hatch's own settings, not the apps (withHatchEngine.js). */
export const openBackupSettings = () =>
  startFirst([
    { action: 'android.intent.action.MAIN', params: { packageName: 'com.google.android.gms', className: 'com.google.android.gms.backup.component.BackupSettingsActivity' } },
    { action: 'android.settings.PRIVACY_SETTINGS' },
    { action: 'android.settings.SETTINGS' },
  ]);
