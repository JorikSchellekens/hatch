// Hatch's own files per app, in <apps>/<id>/.hatch/ (usage.json, improve.json,
// snaps/...). Through HatchRuntime, not expo-file-system's File: that one
// refuses to create new files on shared storage (its write check asks
// File.canWrite(), which is false for a file that does not exist yet).
//
// A failure is logged once per app and kind, to the app's log and to the
// console as "HatchUsage" / "HatchSnaps", and never thrown to the caller.
import HatchRuntime from '../../../modules/hatch-runtime';

const told = new Set<string>();

export function logOnce(tag: string, appId: string, what: string, e: unknown) {
  const key = `${tag}:${appId}:${what}`;
  if (told.has(key)) return;
  told.add(key);
  const msg = `${tag}: ${what} failed for ${appId}: ${e instanceof Error ? e.message : String(e)}`;
  console.warn(msg);
  try {
    HatchRuntime.appendLog(appId, msg);
  } catch {}
}

/** Writes text (or base64 bytes); true when written. */
export function writeHatchFile(tag: string, appId: string, name: string, content: string, base64 = false): boolean {
  try {
    HatchRuntime.writeHatchFile(appId, name, content, base64);
    return true;
  } catch (e) {
    logOnce(tag, appId, `write ${name}`, e);
    return false;
  }
}

export function readHatchFile(tag: string, appId: string, name: string): string | null {
  try {
    return HatchRuntime.readHatchFile(appId, name);
  } catch (e) {
    logOnce(tag, appId, `read ${name}`, e);
    return null;
  }
}

export function hatchFileExists(appId: string, name: string): boolean {
  try {
    return HatchRuntime.hatchFileExists(appId, name);
  } catch {
    return false;
  }
}

export function deleteHatchFile(tag: string, appId: string, name: string) {
  try {
    HatchRuntime.deleteHatchFile(appId, name);
  } catch (e) {
    logOnce(tag, appId, `delete ${name}`, e);
  }
}
