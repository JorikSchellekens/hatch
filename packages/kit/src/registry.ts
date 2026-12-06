// The kit's element registry (SPEC 4.0 point-at, INTERACTION 3.6 afterglow).
//
// Kit components, and a few React Native components a mini-app uses directly
// (Pressable, Image, TextInput, Switch, the Touchables), register themselves
// here while mounted: what they are ("button", "card"), a plain name, their
// key props, and where they are in the app's source. The source location
// comes from the bundler (esbuild jsxDev) through the host's
// react/jsx-dev-runtime as the `hatchSource` prop.
//
// The host reads it in two places, never per frame:
//   - point-at: measure every tagged element once when pointing starts, then
//     every ~100 ms while the finger moves; hit-test on the UI thread;
//   - afterglow: measure before and 320 ms after a new version loads, and
//     outline what is new, moved or restyled.
// Not exported from the kit's index: host code imports this file directly.
import React from 'react';
import { useAppIdOrNull } from './shared';

export type HatchSource = { fileName?: string; lineNumber?: number; columnNumber?: number };

/** What an element is, in the words point-at uses ("this button"). */
export type TagKind = 'button' | 'text' | 'number' | 'circle' | 'row' | 'list' | 'card' | 'picture' | 'switch' | 'field' | 'icon' | 'part';

type Measurable = { measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void };

type Entry = {
  seq: number;
  appId: string;
  kind: TagKind;
  component: string;
  props: Record<string, unknown>;
  source: HatchSource | null;
  style: unknown;
  node: Measurable | null;
};

export type TagRect = {
  /** Stable across reloads: source location (or kind and name) plus an index among equals. */
  hatchId: string;
  kind: TagKind;
  component: string;
  props: Record<string, unknown>;
  source: HatchSource | null;
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  styleHash: string;
};

const apps = new Map<string, Set<Entry>>();

/** StyleSheet.flatten without importing react-native (keeps this file testable on its own). */
function flatten(style: unknown): Record<string, unknown> | null {
  if (!style) return null;
  if (Array.isArray(style)) return style.reduce<Record<string, unknown>>((acc, x) => Object.assign(acc, flatten(x) ?? {}), {});
  return typeof style === 'object' ? (style as Record<string, unknown>) : null;
}
let seq = 0;

function hash(s: string) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

function safeJson(v: unknown) {
  try {
    return JSON.stringify(v, (_k, x) => (typeof x === 'function' ? undefined : x)) ?? '';
  } catch {
    return '';
  }
}

/** Plain props worth telling Claude about: strings, numbers and booleans only. */
export function keyProps(props: Record<string, unknown>, keys?: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys ?? Object.keys(props)) {
    const v = props[k];
    if (k === 'children' && (typeof v === 'string' || typeof v === 'number')) out.text = String(v).slice(0, 80);
    else if (k === 'style' || k === 'hatchSource' || k === 'hatchTagType' || k === 'ref' || k === 'key' || k.startsWith('on') || k.startsWith('accessibility')) continue;
    else if (typeof v === 'string') out[k] = v.slice(0, 80);
    else if (typeof v === 'number' || typeof v === 'boolean') out[k] = v;
  }
  return out;
}

/**
 * Registers the calling component while it is mounted. Returns a ref to put
 * on the element whose bounds count (its root view). `appId` comes from the
 * kit's HatchAppProvider; elements outside an app are not registered.
 */
export function useHatchTag(
  appId: string | null,
  kind: TagKind,
  component: string,
  props: Record<string, unknown>,
  source: HatchSource | null | undefined,
  style?: unknown
): (node: unknown) => void {
  const entry = React.useRef<Entry | null>(null);
  if (!entry.current) {
    entry.current = { seq: ++seq, appId: appId ?? '', kind, component, props, source: source ?? null, style, node: null };
  }
  const e = entry.current;
  e.kind = kind;
  e.component = component;
  e.props = props;
  e.source = source ?? null;
  e.style = style;
  React.useLayoutEffect(() => {
    if (!appId) return;
    e.appId = appId;
    let set = apps.get(appId);
    if (!set) apps.set(appId, (set = new Set()));
    set.add(e);
    return () => {
      set?.delete(e);
    };
  }, [appId, e]);
  return React.useCallback((node: unknown) => {
    e.node = (node as Measurable) ?? null;
  }, [e]);
}

/** Number of tagged elements an app has mounted. */
export function tagCount(appId: string): number {
  return apps.get(appId)?.size ?? 0;
}

function radiusOf(kind: TagKind, style: unknown, h: number): number {
  const flat = (flatten(style) ?? {}) as { borderRadius?: number };
  if (typeof flat.borderRadius === 'number') return Math.min(flat.borderRadius, h / 2);
  switch (kind) {
    case 'button':
    case 'switch':
    case 'circle':
      return h / 2;
    case 'card':
    case 'list':
      return 16;
    case 'field':
    case 'picture':
    case 'icon':
      return 8;
    default:
      return 4;
  }
}

function measureOne(e: Entry): Promise<{ e: Entry; x: number; y: number; w: number; h: number } | null> {
  return new Promise((resolve) => {
    const n = e.node;
    if (!n || typeof n.measureInWindow !== 'function') return resolve(null);
    let done = false;
    const timer = setTimeout(() => {
      if (!done) resolve(null);
    }, 250);
    try {
      n.measureInWindow((x, y, w, h) => {
        done = true;
        clearTimeout(timer);
        resolve(w > 0 && h > 0 ? { e, x, y, w, h } : null);
      });
    } catch {
      done = true;
      clearTimeout(timer);
      resolve(null);
    }
  });
}

/**
 * Measures every tagged element of an app (window coordinates, dp). Ids are
 * the source location plus an index among elements from the same place, in
 * reading order, so a list's rows keep their ids across a reload.
 */
export async function measureTags(appId: string): Promise<TagRect[]> {
  const set = apps.get(appId);
  if (!set || set.size === 0) return [];
  // Only elements from the app's own source: the host's chrome (the bar) uses kit components too.
  const own = [...set].filter((e) => e.source?.fileName);
  const got = (await Promise.all(own.map(measureOne))).filter((m): m is NonNullable<typeof m> => !!m);
  got.sort((a, b) => a.y - b.y || a.x - b.x || a.e.seq - b.e.seq);
  const counts = new Map<string, number>();
  return got.map(({ e, x, y, w, h }) => {
    const src = e.source?.fileName ? `${e.source.fileName}:${e.source.lineNumber ?? 0}:${e.source.columnNumber ?? 0}` : `${e.component}`;
    const base = `${src}|${e.component}`;
    const n = counts.get(base) ?? 0;
    counts.set(base, n + 1);
    return {
      hatchId: `${base}#${n}`,
      kind: e.kind,
      component: e.component,
      props: e.props,
      source: e.source,
      x,
      y,
      width: w,
      height: h,
      radius: radiusOf(e.kind, e.style, h),
      styleHash: hash(safeJson(e.props) + safeJson(flatten(e.style))),
    };
  });
}

/**
 * What changed between two measurements (INTERACTION 3.6): new hatchIds,
 * rects that moved more than `moved` dp, or a changed style hash.
 */
export function changedTags(before: TagRect[], after: TagRect[], moved = 2): TagRect[] {
  const old = new Map(before.map((r) => [r.hatchId, r]));
  return after.filter((r) => {
    const o = old.get(r.hatchId);
    if (!o) return true;
    if (o.styleHash !== r.styleHash) return true;
    return Math.abs(o.x - r.x) > moved || Math.abs(o.y - r.y) > moved || Math.abs(o.width - r.width) > moved || Math.abs(o.height - r.height) > moved;
  });
}

/** Drops elements contained in another changed element, so one change glows once. */
export function outermost(rects: TagRect[]): TagRect[] {
  return rects.filter(
    (r) => !rects.some((o) => o !== r && o.x <= r.x && o.y <= r.y && o.x + o.width >= r.x + r.width && o.y + o.height >= r.y + r.height && o.width * o.height > r.width * r.height)
  );
}

/** useHatchTag with the app id from the kit's HatchAppProvider. */
export function useTag(kind: TagKind, component: string, props: Record<string, unknown>, source: HatchSource | null | undefined, style?: unknown) {
  return useHatchTag(useAppIdOrNull(), kind, component, props, source, style);
}

/** Marks a component so the host's jsx-dev-runtime passes it `hatchSource`. */
export function tagKind<T extends object>(component: T, kind: TagKind): T {
  (component as { hatchKind?: TagKind }).hatchKind = kind;
  return component;
}

/** The point-at words for an element: "this button", "this number"... */
export function kindOf(component: unknown, props: Record<string, unknown>): TagKind {
  const k = (component as { hatchKind?: TagKind } | null)?.hatchKind;
  if (k) return k;
  return 'part';
}

/**
 * Wraps a React Native element a mini-app uses directly (Pressable, Image,
 * TextInput, Switch, Touchables) so it is registered too. The host's
 * jsx-dev-runtime renders <TaggedHost hatchTagType={Pressable} .../>.
 * React 19 passes `ref` as a prop, so the app's own ref still reaches the view.
 */
export function TaggedHost(allProps: Record<string, unknown> & { hatchTagType: React.ElementType; hatchTagKind: TagKind; hatchTagName: string; hatchSource?: HatchSource }) {
  const { hatchTagType, hatchTagKind, hatchTagName, hatchSource, ref: outerRef, ...props } = allProps as any;
  const tagRef = useTag(hatchTagKind, hatchTagName, keyProps(props), hatchSource, props.style);
  const ref = React.useCallback(
    (node: unknown) => {
      tagRef(node);
      if (typeof outerRef === 'function') outerRef(node);
      else if (outerRef && typeof outerRef === 'object') (outerRef as { current: unknown }).current = node;
    },
    [tagRef, outerRef]
  );
  return React.createElement(hatchTagType, { ...props, ref });
}
