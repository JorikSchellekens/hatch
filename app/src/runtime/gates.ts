// Which preinstalled libraries a received app must be allowed to use (SPEC 13).

/**
 * Preinstalled libraries that reach locked capabilities (SPEC 13). The native
 * side is what closes them: a received app's React instance is built without
 * them until the owner allows it (modules/hatch-runtime GatedModules.kt; the
 * same list by native name, gates.test.ts compares them). Here the host only
 * asks before the bundle runs, and a "No" swaps the library for one whose
 * functions throw (denied.ts).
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
 * Never given to a received app by name: it reaches Bluetooth through hatch.ble,
 * which checks the ble grant natively and needs this library's native side.
 */
export const BLOCKED_FOR_RECEIVED = ['react-native-ble-plx'];
