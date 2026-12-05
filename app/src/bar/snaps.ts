// The timeline's pictures (owner decision 6, INTERACTION 4.11): after each
// change, a small local picture of the app as it now looks, at
// <apps>/<id>/.hatch/snaps/<commit>.jpg. The sheet shows it on the timeline
// rail (34 x 70 dp). It never leaves the phone.
//
// The picture is the app's own view (Skia makeImageFromView), drawn at a
// quarter of its size into an offscreen surface and saved as JPEG. Size and
// time per picture go to the app's log (HatchRuntime.appendLog) as
// "snap <commit> <bytes> B <ms> ms", so storage per change can be measured
// on the S23; no numbers are assumed here.
import type React from 'react';
import { Directory, File } from 'expo-file-system';
import { ImageFormat, Skia, makeImageFromView } from '@shopify/react-native-skia';
import HatchRuntime from '../../../modules/hatch-runtime';

const views = new Map<string, React.RefObject<unknown>>();

/** MiniAppHost registers the view that holds the app (not the bar). */
export function registerSnapView(appId: string, ref: React.RefObject<unknown> | null) {
  if (ref) views.set(appId, ref);
  else views.delete(appId);
}

const SCALE = 0.25;
const QUALITY = 80;

function dir(appId: string) {
  return `file://${HatchRuntime.paths().apps}/${appId}/.hatch/snaps`;
}

export function snapUri(appId: string, commit: string) {
  return `${dir(appId)}/${commit}.jpg`;
}

/** Takes the picture for `commit`. Never throws; a failed picture only means no picture on the rail. */
export async function takeSnap(appId: string, commit: string): Promise<void> {
  const ref = views.get(appId);
  if (!ref?.current) return;
  const t0 = Date.now();
  try {
    const full = await makeImageFromView(ref as React.RefObject<any>);
    if (!full) return;
    const w = Math.max(1, Math.round(full.width() * SCALE));
    const h = Math.max(1, Math.round(full.height() * SCALE));
    const surface = Skia.Surface.MakeOffscreen(w, h) ?? Skia.Surface.Make(w, h);
    if (!surface) return;
    surface.getCanvas().drawImageRect(full, Skia.XYWHRect(0, 0, full.width(), full.height()), Skia.XYWHRect(0, 0, w, h), Skia.Paint());
    surface.flush();
    const small = surface.makeImageSnapshot();
    const bytes = small.encodeToBytes(ImageFormat.JPEG, QUALITY);
    const d = new Directory(dir(appId));
    if (!d.exists) d.create({ intermediates: true, idempotent: true });
    const f = new File(snapUri(appId, commit));
    if (f.exists) f.delete();
    f.create();
    f.write(bytes);
    HatchRuntime.appendLog(appId, `snap ${commit} ${bytes.length} B ${Date.now() - t0} ms (${w}x${h})`);
  } catch (e) {
    HatchRuntime.appendLog(appId, `snap ${commit} failed: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Whether a picture exists for this commit. */
export function hasSnap(appId: string, commit: string): boolean {
  try {
    return new File(snapUri(appId, commit)).exists;
  } catch {
    return false;
  }
}
