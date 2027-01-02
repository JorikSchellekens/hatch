// A picture of an app after each change, half size, at <apps>/<id>/.hatch/snaps/<commit>.jpg. Side by side they
// are its past (sheet/place/Strip.tsx). They never leave the phone.
//
// The picture is the app's own view (Skia makeImageFromView), drawn at
// half its size into an offscreen surface and saved as JPEG. Size and
// time per picture go to the app's log (HatchRuntime.appendLog) as
// "snap <commit> <bytes> B <ms> ms", so storage per change can be measured
// on the S23; no numbers are assumed here.
import type React from 'react';
import { ImageFormat, Skia, makeImageFromView } from '@shopify/react-native-skia';
import { Dimensions } from 'react-native';
import HatchRuntime from '../../../modules/hatch-runtime';
import { measureTags, type TagRect } from '../../../packages/kit/src/registry';
import { hatchFileExists, logOnce, writeHatchFile } from '../runtime/hatchFiles';
import * as engine from '../engine/client';

const TAG = 'HatchSnaps';

const views = new Map<string, React.RefObject<unknown>>();

/** MiniAppHost registers the view that holds the app (not the bar). */
export function registerSnapView(appId: string, ref: React.RefObject<unknown> | null) {
  if (ref) views.set(appId, ref);
  else views.delete(appId);
}

/** The view that holds the app, if it is open. */
export const snapView = (appId: string): React.RefObject<unknown> | null => views.get(appId) ?? null;

// Bytes per picture go to the app log.
const SCALE = 0.5;
const QUALITY = 80;

function dir(appId: string) {
  return `file://${HatchRuntime.paths().apps}/${appId}/.hatch/snaps`;
}

export function snapUri(appId: string, commit: string) {
  return `${dir(appId)}/${commit}.jpg`;
}

/** One element: source "file:line:col", rectangle in dp. */
export type SnapTag = { s: string; x: number; y: number; w: number; h: number };

/** Every element with its place in the source, kept beside the picture: which part a change touched. */
export function compactTags(rects: TagRect[]): SnapTag[] {
  return rects
    .filter((r) => r.source?.fileName && r.width > 0 && r.height > 0)
    .slice(0, 120)
    .map((r) => ({
      s: `${String(r.source!.fileName).split('/').pop()}:${r.source!.lineNumber ?? 0}:${r.source!.columnNumber ?? 0}`,
      x: Math.round(r.x),
      y: Math.round(r.y),
      w: Math.round(r.width),
      h: Math.round(r.height),
    }));
}

/**
 * Takes the picture for `commit`. Never throws; a failed picture only means no
 * picture in the history. Written through HatchRuntime (hatchFiles.ts): before
 * build 72 expo-file-system refused to create these files on shared storage,
 * and the error was lost because write() was not awaited.
 */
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
    const b64 = small.encodeToBase64(ImageFormat.JPEG, QUALITY);
    if (!writeHatchFile(TAG, appId, `snaps/${commit}.jpg`, b64, true)) return;
    // Where each element is, to know which part a change touched (SPEC 4.4).
    try {
      const { width, height } = Dimensions.get('window');
      const info = { w: width, h: height, tags: compactTags(await measureTags(appId)) };
      writeHatchFile(TAG, appId, `snaps/${commit}.json`, JSON.stringify(info));
    } catch (e) {
      logOnce(TAG, appId, 'measure elements', e);
    }
    HatchRuntime.appendLog(appId, `snap ${commit} ${Math.round((b64.length * 3) / 4)} B ${Date.now() - t0} ms (${w}x${h})`);
  } catch (e) {
    logOnce(TAG, appId, 'take picture', e);
  }
}

/** Whether a picture exists for this commit. */
export function hasSnap(appId: string, commit: string): boolean {
  return hatchFileExists(appId, `snaps/${commit}.jpg`);
}

/**
 * A change that finished while the owner was elsewhere has no picture: the bar
 * only takes one when the turn ends with the app open, so the sheet's "Now"
 * showed an empty frame (device, build 206). MiniAppHost calls this once the
 * app has rendered without an error: if the latest thing in the chat is a
 * finished change without a picture, take it now (the app shows that change).
 */
export async function catchUpSnap(appId: string): Promise<void> {
  try {
    const items = await engine.chat(appId);
    const last = items?.[items.length - 1];
    if (!last || last.kind !== 'turn' || last.status !== 'done' || !last.commit) return;
    if (hasSnap(appId, last.commit)) return;
    await takeSnap(appId, last.commit);
  } catch (e) {
    logOnce(TAG, appId, 'catch up picture', e);
  }
}
