// What Hatch learns from each app (SPEC 4.4 "Usage"): the pure part, with no
// React Native imports so it can be tested and benchmarked with bun.
//
// The recorder keeps only deltas in memory; a flush merges them into the
// app's usage file (read, merge, write), so another Hatch window clearing the
// file is respected. The file holds per-day aggregates for DAYS_KEPT days and
// raw events for RAW_MS (at most RAW_MAX). Text the person types is never
// seen: inputs record a count and a length only.

export type HatchSource = { fileName?: string; lineNumber?: number; columnNumber?: number };

export const DAYS_KEPT = 30;
export const RAW_MS = 24 * 60 * 60 * 1000;
export const RAW_MAX = 200;
export const QUICK_EXIT_MS = 5000;
export const SLOW_HANDLER_MS = 100;
const MAX_LENS = 60;
const VALUE_CHANGE_GAP_MS = 600;
const MAX_KEYS = 120;

export type Day = {
  /** sessions, total ms in app */
  s: number;
  ms: number;
  /** session lengths in ms (capped list) */
  lens: number[];
  /** sessions under QUICK_EXIT_MS with no tap */
  quick: number;
  taps: Record<string, number>;
  dead: Record<string, number>;
  /** screen name -> [opens, ms] */
  screens: Record<string, [number, number]>;
  /** screen name ("main" if none) -> [sum of deepest scroll 0..1, count] */
  scroll: Record<string, [number, number]>;
  /** field key -> [uses, total characters at the end of each use] */
  input: Record<string, [number, number]>;
  /** first line of the error -> count */
  err: Record<string, number>;
  /** element key -> handler runs over SLOW_HANDLER_MS */
  slow: Record<string, number>;
  /** first render time per open, ms (capped list) */
  open: number[];
};

export type RawEvent = [number, string, string];

export type UsageFile = { v: 1; days: Record<string, Day>; labels: Record<string, string>; raw: RawEvent[] };

export const emptyFile = (): UsageFile => ({ v: 1, days: {}, labels: {}, raw: [] });
export const emptyDay = (): Day => ({ s: 0, ms: 0, lens: [], quick: 0, taps: {}, dead: {}, screens: {}, scroll: {}, input: {}, err: {}, slow: {}, open: [] });

export function dayKey(t: number) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const bump = (m: Record<string, number>, k: string, n = 1) => {
  if (k in m || Object.keys(m).length < MAX_KEYS) m[k] = (m[k] ?? 0) + n;
};
const pair = (m: Record<string, [number, number]>, k: string, a: number, b: number) => {
  const v = m[k];
  if (v) {
    v[0] += a;
    v[1] += b;
  } else if (Object.keys(m).length < MAX_KEYS) m[k] = [a, b];
};
const capPush = (list: number[], xs: number[]) => {
  list.push(...xs);
  if (list.length > MAX_LENS) list.splice(0, list.length - MAX_LENS);
};

/** Adds `d` into `into` (both one day's aggregates). */
export function mergeDay(into: Day, d: Day) {
  into.s += d.s;
  into.ms += d.ms;
  into.quick += d.quick;
  capPush(into.lens, d.lens);
  capPush(into.open, d.open);
  for (const [k, n] of Object.entries(d.taps)) bump(into.taps, k, n);
  for (const [k, n] of Object.entries(d.dead)) bump(into.dead, k, n);
  for (const [k, n] of Object.entries(d.err)) bump(into.err, k, n);
  for (const [k, n] of Object.entries(d.slow)) bump(into.slow, k, n);
  for (const [k, [a, b]] of Object.entries(d.screens)) pair(into.screens, k, a, b);
  for (const [k, [a, b]] of Object.entries(d.scroll)) pair(into.scroll, k, a, b);
  for (const [k, [a, b]] of Object.entries(d.input)) pair(into.input, k, a, b);
}

/** Merges deltas into a file and drops what is too old. Returns the file. */
export function mergeInto(file: UsageFile, delta: { days: Record<string, Day>; labels: Record<string, string>; raw: RawEvent[] }, now: number): UsageFile {
  const f = file && file.v === 1 ? file : emptyFile();
  for (const [k, d] of Object.entries(delta.days)) mergeDay((f.days[k] ??= emptyDay()), d);
  Object.assign(f.labels, delta.labels);
  f.raw.push(...delta.raw);
  const oldest = dayKey(now - (DAYS_KEPT - 1) * 24 * 60 * 60 * 1000);
  for (const k of Object.keys(f.days)) if (k < oldest) delete f.days[k];
  f.raw = f.raw.filter((e) => now - e[0] < RAW_MS).slice(-RAW_MAX);
  // Labels only for keys still mentioned somewhere.
  const used = new Set<string>();
  for (const d of Object.values(f.days)) for (const m of [d.taps, d.dead, d.slow, d.input]) for (const k of Object.keys(m)) used.add(k);
  for (const k of Object.keys(f.labels)) if (!used.has(k)) delete f.labels[k];
  return f;
}

/**
 * A flush: read the file, merge the deltas, write it back. `io.write` returns
 * false when the write failed (it logs that itself); the deltas are then
 * handed back so the next flush tries again. Never throws.
 */
export function flushTo(
  io: { read(): string | null; write(text: string): boolean },
  delta: { days: Record<string, Day>; labels: Record<string, string>; raw: RawEvent[] },
  now: number
): boolean {
  let file: UsageFile | null = null;
  try {
    const text = io.read();
    if (text) file = JSON.parse(text);
  } catch {
    file = null; // unreadable: start again rather than stop recording
  }
  const merged = mergeInto(file ? structuredCloneSafe(file) : emptyFile(), delta, now);
  return io.write(JSON.stringify(merged));
}

const structuredCloneSafe = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

/** Puts deltas back into a recorder after a failed write. */
export function giveBack(r: Recorder, delta: { days: Record<string, Day>; labels: Record<string, string>; raw: RawEvent[] }) {
  for (const [k, d] of Object.entries(delta.days)) mergeDay((r.days[k] ??= emptyDay()), d);
  for (const [k, v] of Object.entries(delta.labels)) if (!(k in r.labels)) r.labels[k] = v;
  r.raw = [...delta.raw, ...r.raw].slice(-RAW_MAX);
  r.dirty = true;
}

/**
 * One app's recorder. Everything is O(1) per event: a counter bump and, for
 * the raw log, one small array push.
 */
export class Recorder {
  days: Record<string, Day> = {};
  labels: Record<string, string> = {};
  raw: RawEvent[] = [];
  dirty = false;
  sessionStart = 0;
  sessionTaps = 0;
  screen = 'main';
  screenSince = 0;
  lastHandlerAt = 0;
  /** field key -> characters now (in memory only; never the text) */
  fields = new Map<string, number>();
  private now: () => number;

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  private day() {
    const k = dayKey(this.now());
    this.dirty = true;
    return (this.days[k] ??= emptyDay());
  }

  private ev(kind: string, key: string) {
    if (this.raw.length < RAW_MAX) this.raw.push([this.now(), kind, key]);
  }

  start() {
    if (this.sessionStart) return;
    this.sessionStart = this.now();
    this.sessionTaps = 0;
    this.screenSince = this.sessionStart;
    this.ev('open', '');
  }

  end() {
    if (!this.sessionStart) return;
    const now = this.now();
    const len = now - this.sessionStart;
    const d = this.day();
    d.s += 1;
    d.ms += len;
    d.lens.push(len);
    if (len < QUICK_EXIT_MS && this.sessionTaps === 0) d.quick += 1;
    this.closeScreen(now);
    for (const [k, chars] of this.fields) pair(d.input, k, 1, chars);
    this.fields.clear();
    this.ev('close', String(len));
    this.sessionStart = 0;
  }

  private closeScreen(now: number) {
    if (this.screen !== 'main' && this.screenSince) pair(this.day().screens, this.screen, 0, now - this.screenSince);
    this.screenSince = now;
  }

  tap(key: string, label: string, ms = 0) {
    this.lastHandlerAt = this.now();
    this.sessionTaps += 1;
    const d = this.day();
    bump(d.taps, key);
    if (ms > SLOW_HANDLER_MS) bump(d.slow, key);
    if (!(key in this.labels)) this.labels[key] = label;
    this.ev('tap', key);
  }

  /** A handler ran that is not a tap (onValueChange, onChangeText): not dead, not counted. */
  touched() {
    this.lastHandlerAt = this.now();
  }

  dead(key: string, label: string) {
    bump(this.day().dead, key);
    if (!(key in this.labels)) this.labels[key] = label;
    this.ev('dead', key);
  }

  input(key: string, label: string, chars: number) {
    this.lastHandlerAt = this.now();
    this.fields.set(key, chars);
    if (!(key in this.labels)) this.labels[key] = label;
  }

  setScreen(name: string) {
    const now = this.now();
    if (name === this.screen) return;
    this.closeScreen(now);
    this.screen = name;
    if (name !== 'main') pair(this.day().screens, name, 1, 0);
    this.ev('screen', name);
  }

  scroll(depth: number) {
    pair(this.day().scroll, this.screen, Math.max(0, Math.min(1, depth)), 1);
  }

  error(message: string) {
    const line = String(message).split('\n')[0].slice(0, 160);
    bump(this.day().err, line);
    this.ev('error', line);
  }

  opened(ms: number) {
    this.day().open.push(Math.round(ms));
  }

  /** Takes the deltas (and clears them) for a flush. In-progress session time stays. */
  take() {
    const out = { days: this.days, labels: this.labels, raw: this.raw };
    this.days = {};
    this.labels = {};
    this.raw = [];
    this.dirty = false;
    return out;
  }
}

// ---- handler tracking (the host's jsx-dev-runtime) -------------------------

const TAP = new Set(['onPress', 'onLongPress', 'onSubmitEditing']);
const VALUE = 'onValueChange';
const TEXT = 'onChangeText';

export function keyOf(source: HatchSource) {
  const file = String(source.fileName ?? '').split('/').pop() || 'app';
  return `${file}:${source.lineNumber ?? 0}:${source.columnNumber ?? 0}`;
}

function nameOf(type: unknown): string {
  const t = type as { displayName?: string; name?: string } | null;
  return (t && (t.displayName || t.name)) || 'element';
}

/** A readable label: the element's title or label, else its text, else what it is and where. */
export function labelFor(type: unknown, props: Record<string, unknown>, key: string): string {
  for (const k of ['title', 'label', 'accessibilityLabel', 'placeholder', 'icon']) {
    const v = props[k];
    if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 40);
  }
  const c = props.children;
  if (typeof c === 'string' && c.trim()) return c.trim().slice(0, 40);
  return `${nameOf(type)} at ${key.replace(/:\d+$/, '')}`;
}

type Fn = (...a: any[]) => any;

/**
 * The props transform jsxDev applies for one app. Wrappers are cached per
 * (function, element key), so memoised children keep their props. A tap costs
 * two Date.now() calls, one counter bump and one raw-event push (measured in
 * app/src/runtime/test/usage.test.ts).
 */
export function makeTracker(recorderFor: () => Recorder | null) {
  const cache = new WeakMap<Fn, Map<string, Fn>>();
  const lastValue = new Map<string, number>();
  const wrap = (fn: Fn, prop: string, key: string, label: () => string): Fn => {
    let m = cache.get(fn);
    const ck = `${prop}|${key}`;
    const hit = m?.get(ck);
    if (hit) return hit;
    const w = function (this: unknown, ...args: unknown[]) {
      const r = recorderFor();
      if (!r) return fn.apply(this, args);
      if (prop === TEXT) {
        r.input(key, label(), typeof args[0] === 'string' ? args[0].length : 0);
        return fn.apply(this, args);
      }
      if (prop === VALUE) {
        const now = Date.now();
        const last = lastValue.get(key) ?? 0;
        lastValue.set(key, now);
        if (now - last < VALUE_CHANGE_GAP_MS) {
          r.touched();
          return fn.apply(this, args);
        }
      }
      const t0 = Date.now();
      try {
        return fn.apply(this, args);
      } finally {
        r.tap(key, label(), Date.now() - t0);
      }
    };
    if (!m) cache.set(fn, (m = new Map()));
    m.set(ck, w);
    return w;
  };
  return (type: unknown, props: Record<string, unknown>, source: HatchSource): Record<string, unknown> => {
    let out: Record<string, unknown> | null = null;
    let key: string | null = null;
    for (const p in props) {
      const v = props[p];
      if (typeof v !== 'function' || !(TAP.has(p) || p === VALUE || p === TEXT)) continue;
      if ((v as any).__workletHash) continue;
      key ??= keyOf(source);
      const k = key;
      if (!out) out = { ...props };
      out[p] = wrap(v as Fn, p, k, () => labelFor(type, props, k));
    }
    return out ?? props;
  };
}
