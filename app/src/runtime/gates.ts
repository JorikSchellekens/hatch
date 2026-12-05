// Which preinstalled libraries a received app must be allowed to use (SPEC 13).

/**
 * Preinstalled libraries that reach locked capabilities (SPEC 13). In a
 * received app's instance the host asks for the grant before the bundle runs,
 * and a "No" swaps the library for one whose functions throw.
 * This is a JS-level gate: the native grants check covers Hatch's own modules
 * (nearby, intents, app data, the engine); these Expo libraries are not
 * checked natively yet (PROGRESS.md, known issues).
 */
export const GATED_MODULES: Record<string, string> = {
  'expo-location': 'location',
  'expo-camera': 'camera',
  'expo-audio': 'mic',
  'expo-contacts': 'contacts',
  'expo-calendar': 'calendar',
  'expo-file-system': 'files',
  'expo-media-library': 'files',
  'expo-intent-launcher': 'startIntent',
};

/** Gated libraries a bundle requires, from esbuild's literal require("...") calls. */
export function gatedRequires(code: string): string[] {
  const found = new Set<string>();
  for (const m of code.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g)) {
    if (m[1] in GATED_MODULES) found.add(m[1]);
  }
  return [...found];
}

/**
 * Never given to a received app, whatever it was allowed: it reaches Bluetooth
 * through hatch.ble, which checks the ble grant natively.
 */
export const BLOCKED_FOR_RECEIVED = ['react-native-ble-plx'];
