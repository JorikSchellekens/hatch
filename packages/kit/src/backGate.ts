// Should a mini-app's own Back handler take this Back press? Every local app
// shares one React instance, so a hardwareBackPress listener of an app left
// open in Recents also hears Back pressed in another app. Only the app whose
// window is in front takes it, and never while one of its kit dialogs is open
// (the dialog closes first). Pure (no react-native), so it runs under `bun test`.

/**
 * `appId` null: outside a mini-app (host chrome), always takes it. `inFront`
 * throws or is missing on older shells and in received apps' own instances
 * (one app per instance there): treated as in front.
 */
export function takesBack(appId: string | null, inFront: ((id: string) => boolean) | undefined, overlayOpen: (id: string) => boolean): boolean {
  if (!appId) return true;
  if (overlayOpen(appId)) return false;
  if (!inFront) return true;
  try {
    return inFront(appId);
  } catch {
    return true;
  }
}
