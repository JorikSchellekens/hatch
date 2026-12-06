// What Hatch learns from each app (SPEC 4.4 "Usage"): the host glue around
// usageCore.ts. Recorded with no work from the app's author:
//   - taps per element: the host's jsx-dev-runtime (jsxDev.ts) wraps
//     onPress / onLongPress / onSubmitEditing / onValueChange of every element
//     that has a source location, and onChangeText for text length only;
//   - dead taps: a short touch on the app's root view after which no handler
//     ran, on a tagged element (registry.ts) that is not a field;
//   - sessions, quick exits, first render time and errors (MiniAppHost);
//   - screens (kit AppBar titles) and scroll depth (kit Screen), via the kit's
//     usage sink.
// Never during a self-test and never for apps from someone else. Off when the
// app's "Let Hatch improve this app" is off (<id>/.hatch/improve.json).
//
// Stored in <apps>/<id>/.hatch/usage.json, on the phone only. It leaves the
// phone only as a short digest inside that app's own improve prompt (hatchd
// usage.mjs).
import { File } from 'expo-file-system';
import HatchRuntime from '../../../modules/hatch-runtime';
import { measureTags, type TagRect } from '../../../packages/kit/src/registry';
import { setUsageSink } from '../../../packages/kit/src/usage';
import { keyOf, makeTracker as makeTrackerFor, mergeInto, Recorder, type UsageFile } from './usageCore';

const FLUSH_EVERY_MS = 30_000;
const DEAD_TAP_MS = 400;
const DEAD_TAP_MOVE = 12;
const DEAD_TAP_WAIT_MS = 350;

const recorders = new Map<string, Recorder>();
const enabled = new Map<string, boolean>();

function appsDir() {
  return HatchRuntime.paths().apps;
}

function fileOf(appId: string, name: string) {
  return new File(`file://${appsDir()}/${appId}/.hatch/${name}`);
}

/** "Let Hatch improve this app": off also stops recording. Read once per session start. */
function readEnabled(appId: string): boolean {
  try {
    const f = fileOf(appId, 'improve.json');
    if (!f.exists) return true;
    return JSON.parse(f.textSync())?.enabled !== false;
  } catch {
    return true;
  }
}

/** The recorder for an app, or null when recording is off for it. */
export function recorder(appId: string): Recorder | null {
  // Only apps whose session MiniAppHost started (not self-tests, not received apps).
  if (enabled.get(appId) !== true) return null;
  let r = recorders.get(appId);
  if (!r) {
    r = new Recorder();
    recorders.set(appId, r);
  }
  return r;
}

export function flush(appId: string) {
  const r = recorders.get(appId);
  if (!r || !r.dirty) return;
  const delta = r.take();
  try {
    const f = fileOf(appId, 'usage.json');
    let file: UsageFile | null = null;
    if (f.exists) {
      try {
        file = JSON.parse(f.textSync());
      } catch {}
    } else f.create({ intermediates: true });
    const merged = mergeInto(file as UsageFile, delta, Date.now());
    f.write(JSON.stringify(merged));
  } catch {
    // Usage must never take an app down (no storage access, disk full, ...).
  }
}

let timer: ReturnType<typeof setInterval> | null = null;

export function sessionStart(appId: string) {
  enabled.set(appId, readEnabled(appId));
  recorder(appId)?.start();
  if (!timer) timer = setInterval(() => recorders.forEach((_r, id) => flush(id)), FLUSH_EVERY_MS);
}

export function sessionEnd(appId: string) {
  recorder(appId)?.end();
  flush(appId);
}

/** "Clear" in What Hatch learns: forgets everything, here and on disk. */
export function clearUsage(appId: string) {
  recorders.get(appId)?.take();
  try {
    const f = fileOf(appId, 'usage.json');
    if (f.exists) f.delete();
  } catch {}
}

/** The switch changed: start or stop recording at once. */
export function setRecording(appId: string, on: boolean) {
  enabled.set(appId, on);
  if (!on) recorders.delete(appId);
}

// ---- handler tracking (jsxDev.ts) ----------------------------------------

/** The props transform jsxDev applies for one app (usageCore.makeTracker). */
export function makeTracker(appId: string) {
  return makeTrackerFor(() => recorder(appId));
}

// ---- dead taps (MiniAppHost's root view) ----------------------------------

const touches = new Map<string, { x: number; y: number; t: number }>();

export function touchStart(appId: string, x: number, y: number) {
  if (enabled.get(appId) !== true) return;
  touches.set(appId, { x, y, t: Date.now() });
}

export function touchEnd(appId: string, x: number, y: number) {
  const s = touches.get(appId);
  touches.delete(appId);
  const r = recorder(appId);
  if (!s || !r) return;
  if (Date.now() - s.t > DEAD_TAP_MS || Math.hypot(x - s.x, y - s.y) > DEAD_TAP_MOVE) return;
  setTimeout(() => {
    if (r.lastHandlerAt >= s.t) return;
    measureTags(appId)
      .then((rects) => {
        const hit = smallestAt(rects, x, y);
        if (!hit || hit.kind === 'field' || hit.kind === 'list') return;
        const key = hit.source?.fileName ? keyOf(hit.source) : hit.hatchId;
        r.dead(key, deadLabel(hit, key));
      })
      .catch(() => {});
  }, DEAD_TAP_WAIT_MS);
}

function smallestAt(rects: TagRect[], x: number, y: number): TagRect | null {
  let best: TagRect | null = null;
  for (const r of rects) {
    if (x < r.x || y < r.y || x > r.x + r.width || y > r.y + r.height) continue;
    if (!best || r.width * r.height < best.width * best.height) best = r;
  }
  return best;
}

function deadLabel(r: TagRect, key: string) {
  const p = r.props || {};
  for (const k of ['title', 'label', 'text', 'children', 'accessibilityLabel']) {
    const v = p[k];
    if (typeof v === 'string' && v.trim()) return `${v.trim().slice(0, 40)} (${r.kind})`;
  }
  return `${r.component} (${r.kind}) at ${key.replace(/:\d+$/, '')}`;
}

// ---- the kit's sink: screens, scroll depth, AppBar actions ---------------

setUsageSink({
  screen: (appId, name) => recorder(appId)?.setScreen(name),
  scroll: (appId, depth) => recorder(appId)?.scroll(depth),
  tap: (appId, key, label) => recorder(appId)?.tap(key, label),
});
