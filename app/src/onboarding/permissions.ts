// Onboarding screen 5 (SPEC 5): every permission behind one "Allow everything".
// Runtime permissions come as back-to-back system dialogs (requestMultiple);
// the special accesses (files, notification access, install apps, battery,
// Samsung "Never sleeping apps") each open a system screen and continue when
// the person comes back to Hatch.
import { AppState, PermissionsAndroid, Platform, type Permission } from 'react-native';
import * as Application from 'expo-application';
import * as Battery from 'expo-battery';
import type { IntentLauncherParams } from 'expo-intent-launcher';
import HatchRuntime from '../../../modules/hatch-runtime';
import HatchLauncher from '../../../modules/hatch-launcher';
import { O } from './strings';

export type PermId = 'mic' | 'notifications' | 'nearby' | 'location' | 'camera' | 'contacts' | 'files' | 'dots' | 'install' | 'sleep';

/** `label` is the COPY.md line; `glyph` a Material Community icon name. */
export type PermItem = { id: PermId; label: string; glyph: string };

export const PERM_ITEMS: PermItem[] = [
  { id: 'mic', label: O.permsMic, glyph: 'microphone-outline' },
  { id: 'notifications', label: O.permsNotifications, glyph: 'bell-outline' },
  { id: 'dots', label: O.permsDots, glyph: 'bell-badge-outline' },
  { id: 'nearby', label: O.permsNearby, glyph: 'access-point' },
  { id: 'location', label: O.permsLocation, glyph: 'map-marker-outline' },
  { id: 'camera', label: O.permsCamera, glyph: 'camera-outline' },
  { id: 'contacts', label: O.permsContacts, glyph: 'account-box-outline' },
  { id: 'files', label: O.permsFiles, glyph: 'folder-outline' },
  { id: 'install', label: O.permsInstall, glyph: 'tray-arrow-down' },
  { id: 'sleep', label: O.permsSleep, glyph: 'battery-heart-variant' },
];

/**
 * The tour's extras step (SPEC 5): only what Hatch itself needs and cannot ask
 * for at the moment it is needed. The microphone is asked on the first hold
 * (the practice bar), files before the engine starts, notification access in
 * the rules scene; camera, location and contacts are asked by the app that
 * uses them.
 */
export const EXTRA_IDS: PermId[] = ['notifications', 'nearby', 'install', 'sleep'];
export const EXTRA_ITEMS: PermItem[] = PERM_ITEMS.filter((p) => EXTRA_IDS.includes(p.id));

/** "Microphone: so you can talk to Hatch" -> name "Microphone", reason "So you can talk to Hatch". */
export function splitLabel(label: string): { name: string; reason: string } {
  const at = label.indexOf(': ');
  if (at < 0) return { name: label, reason: '' };
  const reason = label.slice(at + 2);
  return { name: label.slice(0, at), reason: reason.charAt(0).toLocaleUpperCase() + reason.slice(1) };
}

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

export type WalkHooks = {
  /** A short line to show while a system screen is open (e.g. the restricted-settings hint). */
  hint: (text: string | null) => void;
  /** Re-check and redraw the ticks. */
  refresh: () => Promise<Record<PermId, boolean>>;
  /** The items whose system screen or dialog is up now (empty when none). */
  current?: (ids: PermId[]) => void;
  /** Only these (default: every item). */
  only?: PermId[];
};

/** "Allow everything": walks every missing item, one system screen after another. */
export async function allowEverything({ hint, refresh, current = () => {}, only }: WalkHooks): Promise<void> {
  const want = new Set<PermId>(only ?? PERM_ITEMS.map((p) => p.id));
  const wrapped = async () => {
    const r = { ...(await refresh()) };
    // Items not wanted count as done, so the walk passes them by.
    for (const id of Object.keys(r) as PermId[]) if (!want.has(id)) r[id] = true;
    return r;
  };
  try {
    await walk(hint, wrapped, current);
  } finally {
    current([]);
  }
}

async function walk(hint: WalkHooks['hint'], refresh: WalkHooks['refresh'], current: (ids: PermId[]) => void): Promise<void> {
  let state = await refresh();

  // 1. Runtime permissions: back-to-back system dialogs.
  const ask: Permission[] = [];
  const asking: PermId[] = [];
  for (const item of PERM_ITEMS) {
    const rt = RUNTIME[item.id] ?? [];
    if (!state[item.id] && rt.length) {
      ask.push(...rt);
      asking.push(item.id);
    }
  }
  if (ask.length) {
    current(asking);
    await PermissionsAndroid.requestMultiple(ask).catch(() => null);
  }
  state = await refresh();

  // 2. Files (all files access) for /sdcard/Hatch.
  if (!state.files) {
    current(['files']);
    safe(() => HatchRuntime.requestAllFilesAccess(), undefined);
    await untilBack();
    state = await refresh();
  }

  // 3. Notification access. Android 13+ blocks it for sideloaded apps until
  //    "Allow restricted settings" is tapped in Hatch's App info.
  if (!state.dots && HatchLauncher) {
    current(['dots']);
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
    current(['install']);
    await startFirst([
      { action: 'android.settings.MANAGE_UNKNOWN_APP_SOURCES', params: { data: `package:${pkg()}` } },
      { action: 'android.settings.MANAGE_UNKNOWN_APP_SOURCES' },
    ]);
    visited.add('install');
    state = await refresh();
  }

  // 5. Battery: not optimised, then Samsung's "Never sleeping apps".
  if (!state.sleep) {
    current(['sleep']);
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

/**
 * Notification access on its own (the rules scene): Android's own settings
 * screen, after "Allow restricted settings" on Android 13+ for a sideloaded app.
 * Resolves with whether access is on when the person comes back.
 */
export async function askNotificationAccess(hint: (text: string | null) => void): Promise<boolean> {
  if (!HatchLauncher) return false;
  if (safe(() => HatchLauncher!.hasNotificationAccess(), false)) return true;
  if (api >= 33) {
    hint(O.permsRestricted);
    safe(() => HatchLauncher!.openHatchAppInfo(), false);
    await untilBack();
  }
  hint(null);
  safe(() => HatchLauncher!.openNotificationAccess(), false);
  await untilBack();
  return safe(() => HatchLauncher!.hasNotificationAccess(), false);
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
