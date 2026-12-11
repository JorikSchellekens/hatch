// How apps go up and come down: Hatch's own sharing, nothing of Swapshop's.
//
// Putting up: hatch.share.link(appId) gives the app's share link (Hatch asks
// the owner once, "Swapshop wants to share your apps as links"), and the link
// goes in the group's `shelf` record with the name, colour and icon.
// Getting: hatch.device.openUrl(link) opens Hatch's own "Sam shared Chores.
// Add it?". The friend decides there; the app arrives locked and follows
// the owner's changes.
//
// The seam for sending inside Hatch (design/SHARE_TO_GROUP.md, not built yet):
// when hatch.share.toGroup(appId, groupId) exists, call it in putUp after the
// record is written, so every friend also gets Hatch's "Sam shared Chores. Add
// it?" notification. The plank stays the place to browse, and getApp keeps
// using the link (it works for people who join the shop later).
import hatch from 'hatch';
import { File } from 'expo-file-system';
import { COLLECTION, ICON_CAP, recordId, type LocalApp, type Shelved } from './logic';

type Db = { put(c: string, id: string, v: object): Promise<unknown>; update(c: string, id: string, v: object): Promise<unknown>; del(c: string, id: string): Promise<unknown> };

/**
 * The app's icon as a data URI for other phones, or null. Tries 144 px, then
 * 96 px when that is over ICON_CAP. Logs the size: needs measuring on the S23.
 */
export async function iconData(appId: string): Promise<string | null> {
  for (const px of [144, 96]) {
    const uri = hatch.launcher.miniApps.icon(appId, px);
    if (!uri) return null;
    try {
      const b64 = await new File(uri).base64();
      hatch.app.log('icon', appId, px, b64.length);
      if (b64.length <= ICON_CAP) return `data:image/png;base64,${b64}`;
    } catch {
      return null;
    }
  }
  return null;
}

/** Puts one of your apps on your plank in this shop. Rejects with Hatch's error codes. */
export async function putUp(db: Db, me: string, app: LocalApp): Promise<void> {
  const link = await hatch.share.link(app.id);
  const icon = await iconData(app.id);
  const rec: Shelved = { app: app.id, name: app.name, color: app.color, icon, link, owner: me, stamp: app.iconStamp };
  await db.put(COLLECTION, recordId(me, app.id), rec);
  // toGroup seam: await hatch.share.toGroup(app.id, groupId) once it exists.
}

/** Takes it down. People who got it keep their copy. */
export async function takeDown(db: Db, me: string, appId: string): Promise<void> {
  await db.del(COLLECTION, recordId(me, appId));
}

/** Brings your record up to date with the app (name, colour, a new icon). */
export async function refresh(db: Db, me: string, r: Shelved, app: LocalApp, fields: Partial<Shelved> | null): Promise<void> {
  const next: Partial<Shelved> = { ...(fields ?? {}) };
  if ((app.iconStamp ?? null) !== (r.stamp ?? null)) {
    next.icon = await iconData(app.id);
    next.stamp = app.iconStamp;
  }
  if (Object.keys(next).length) await db.update(COLLECTION, recordId(me, app.id), next);
}

/** Opens Hatch's own "Add it?" for an app on a friend's plank. */
export const getApp = (link: string) => hatch.device.openUrl(link);

/** Writes what went wrong to the app's log (logcat), with Hatch's code, so a failure is never silent. */
export function logProblem(what: string, appId: string, e: unknown): void {
  const err = e as { code?: string; message?: string } | null;
  hatch.app.log('problem', what, appId, err?.code ?? 'no code', err?.message ?? String(e));
}

/** A plain line for what went wrong putting an app up (or taking it down), with the reason. */
export function upProblem(e: unknown, name: string): string {
  const err = e as { code?: string; message?: string } | null;
  const code = err?.code;
  if (code === 'ERR_HATCH_NOT_ALLOWED') return 'Swapshop needs your OK to share your apps. Open Swapshop again and Hatch asks once more.';
  if (code === 'ERR_NO_BUNDLE') return `${name} is still being made. Try again once it opens.`;
  if (code === 'TOO_BIG') return `${name} is too big to put up.`;
  if (code === 'NOT_YET') return `Still joining this shop. Try again in a moment.`;
  const why = String(err?.message ?? '').trim();
  return why ? `Could not put ${name} up: ${why}` : `Could not put ${name} up. Try again in a moment.`;
}
