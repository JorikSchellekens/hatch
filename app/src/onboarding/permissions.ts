// Onboarding screen 5 (SPEC 5): every permission behind one "Allow everything".
// Runtime permissions come as back-to-back system dialogs (requestMultiple);
// the special accesses (files, notification access, install apps, battery,
// Samsung "Never sleeping apps") each open a system screen and continue when
// the person comes back to Hatch.
import { AppState, PermissionsAndroid, Platform, type Permission } from 'react-native';
import * as Application from 'expo-application';
import * as Battery from 'expo-battery';
import * as IntentLauncher from 'expo-intent-launcher';
import HatchRuntime from '../../../modules/hatch-runtime';
import HatchLauncher from '../../../modules/hatch-launcher';
import { O } from './strings';

export type PermId = 'mic' | 'notifications' | 'nearby' | 'location' | 'camera' | 'contacts' | 'files' | 'dots' | 'install' | 'sleep';

export type PermItem = { id: PermId; label: string };

export const PERM_ITEMS: PermItem[] = [
  { id: 'mic', label: O.permsMic },
  { id: 'notifications', label: O.permsNotifications },
  { id: 'dots', label: O.permsDots },
  { id: 'nearby', label: O.permsNearby },
  { id: 'location', label: O.permsLocation },
  { id: 'camera', label: O.permsCamera },
  { id: 'contacts', label: O.permsContacts },
  { id: 'files', label: O.permsFiles },
  { id: 'install', label: O.permsInstall },
  { id: 'sleep', label: O.permsSleep },
];

const P = PermissionsAndroid.PERMISSIONS;
const api = typeof Platform.Version === 'number' ? Platform.Version : 0;

const RUNTIME: Partial<Record<PermId, Permission[]>> = {
  mic: [P.RECORD_AUDIO],
  notifications: api >= 33 ? [P.POST_NOTIFICATIONS] : [],
  nearby: [P.BLUETOOTH_SCAN, P.BLUETOOTH_CONNECT, P.BLUETOOTH_ADVERTISE, ...(api >= 33 ? [P.NEARBY_WIFI_DEVICES] : [])],
  location: [P.ACCESS_FINE_LOCATION, P.ACCESS_COARSE_LOCATION],
  camera: [P.CAMERA],
  contacts: [P.READ_CONTACTS, P.READ_CALENDAR],
};

const pkg = () => Application.applicationId ?? 'dev.hatch';

/** Items the person ticked off by coming back from a screen Hatch cannot query. */
const visited = new Set<PermId>();

async function granted(list: Permission[]): Promise<boolean> {
  for (const p of list) if (!(await PermissionsAndroid.check(p))) return false;
  return true;
}

/** Which items are already done. */
export async function checkAll(): Promise<Record<PermId, boolean>> {
  const out = {} as Record<PermId, boolean>;
  for (const item of PERM_ITEMS) {
    const rt = RUNTIME[item.id];
    if (rt) out[item.id] = await granted(rt);
  }
  out.files = safe(() => HatchRuntime.hasAllFilesAccess(), false);
  out.dots = safe(() => !!HatchLauncher?.hasNotificationAccess(), false);
  out.install = visited.has('install');
  out.sleep = (await Battery.isBatteryOptimizationEnabledAsync().then((on) => !on, () => false)) && visited.has('sleep');
  return out;
}

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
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

async function startFirst(candidates: { action: string; params?: IntentLauncher.IntentLauncherParams }[]): Promise<boolean> {
  for (const c of candidates) {
    try {
      await IntentLauncher.startActivityAsync(c.action, c.params);
      return true;
    } catch {}
  }
  return false;
}

export type WalkHooks = {
  /** A short line to show while a system screen is open (e.g. the restricted-settings hint). */
  hint: (text: string | null) => void;
  /** Re-check and redraw the ticks. */
  refresh: () => Promise<Record<PermId, boolean>>;
};

/** "Allow everything": walks every missing item, one system screen after another. */
export async function allowEverything({ hint, refresh }: WalkHooks): Promise<void> {
  let state = await refresh();

  // 1. Runtime permissions: back-to-back system dialogs.
  const ask: Permission[] = [];
  for (const item of PERM_ITEMS) if (!state[item.id]) ask.push(...(RUNTIME[item.id] ?? []));
  if (ask.length) await PermissionsAndroid.requestMultiple(ask).catch(() => null);
  state = await refresh();

  // 2. Files (all files access) for /sdcard/Hatch.
  if (!state.files) {
    safe(() => HatchRuntime.requestAllFilesAccess(), undefined);
    await untilBack();
    state = await refresh();
  }

  // 3. Notification access. Android 13+ blocks it for sideloaded apps until
  //    "Allow restricted settings" is tapped in Hatch's App info.
  if (!state.dots && HatchLauncher) {
    if (api >= 33) {
      hint(O.permsRestricted);
      HatchLauncher.openHatchAppInfo();
      await untilBack();
    }
    hint(null);
    HatchLauncher.openNotificationAccess();
    await untilBack();
    state = await refresh();
  }

  // 4. Install apps (so Hatch can update itself).
  if (!state.install) {
    await startFirst([
      { action: 'android.settings.MANAGE_UNKNOWN_APP_SOURCES', params: { data: `package:${pkg()}` } },
      { action: 'android.settings.MANAGE_UNKNOWN_APP_SOURCES' },
    ]);
    visited.add('install');
    state = await refresh();
  }

  // 5. Battery: not optimised, then Samsung's "Never sleeping apps".
  if (!state.sleep) {
    const optimised = await Battery.isBatteryOptimizationEnabledAsync().catch(() => true);
    if (optimised) {
      await startFirst([
        { action: 'android.settings.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS', params: { data: `package:${pkg()}` } },
        { action: 'android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS' },
      ]);
    }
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
      hint(null);
    }
    visited.add('sleep');
    await refresh();
  }
}

function isSamsung(): boolean {
  const c = (Platform.constants as { Manufacturer?: string; Brand?: string } | undefined) ?? {};
  return /samsung/i.test(`${c.Manufacturer ?? ''} ${c.Brand ?? ''}`);
}

/** Onboarding screen 6: the Google backup settings. */
export async function openBackupSettings(): Promise<void> {
  await startFirst([
    { action: 'android.intent.action.MAIN', params: { packageName: 'com.google.android.gms', className: 'com.google.android.gms.backup.component.BackupSettingsActivity' } },
    { action: 'android.settings.PRIVACY_SETTINGS' },
    { action: 'android.settings.SETTINGS' },
  ]);
}
