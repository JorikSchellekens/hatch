// "Keep the person's place" (SPEC 6.2 Reloading): the host half. A new version of
// an app comes in under the screen that is already showing.
//
// How. The bundler (hatchd/bundler/keepPlace.mjs) names every component, state,
// ref, memo, effect and top-level value of an app. Here:
//   - a component is a shell: one function object per name that calls the newest
//     code. React sees the same type, so it updates the screen that is there:
//     scroll, focus, keyboard, the navigation stack and native views stay;
//   - an app's own hooks run from numbered slots, found by name, with a few spare:
//     a change can add, remove or reorder them and the component still updates in
//     place. An effect whose code did not change keeps running (a timer, a sound);
//   - a top-level value whose code did not change stays the same object.
//
// When a component cannot update in place (a library's hook was added, or it moved
// in the layout) React builds it new, and the new one takes over what the old one
// held: states, refs, running effects, and for a few host views what useKept saved.
// A component is matched by its name, its key and its place under its parent.
//
// Rules for a state whose code changed: a value the person never touched takes the
// new start value; a touched one stays if it is still the same kind of value; a
// renamed one is found by how it is used. Anything else starts new.
//
// All of it is in memory, per open app, and goes when the app closes. There is no
// development tool behind it: React's own fast refresh is left out of production.
// Not exported from the kit's index. Only `react` is imported, so it runs in tests.
import React from 'react';

type Fn = (...a: any[]) => any;
type Cleanup = (() => void) | void;

/** A state that React has not been told yet: its value is in the cell. */
const UNSET = Symbol('unset');
/** Room for hooks a later version adds, before a component has to be built new. */
const SPARE = { s: 4, e: 2, l: 1 };

type Cell = {
  kind: 's' | 'r' | 'm' | 'e' | 'x';
  value: any;
  /** A state's name, as in its component's cells. */
  name?: string;
  /** The start value, to tell a touched state from an untouched one. */
  init?: any;
  hash: string;
  uses?: string;
  deps?: readonly unknown[];
  owner: Inst;
  slot: number;
  set?: (u: any) => void;
  dispatch?: (a: any) => void;
  reducer?: Fn;
  cleanup?: Cleanup;
  /** An effect whose component went away during a swap: still running, waiting for its new owner. */
  parked?: boolean;
  dispose?: (v: any) => void;
};

export type Inst = {
  id: string;
  key: string | null;
  shell: unknown;
  parent: Inst | null;
  kids: Set<Inst>;
  cells: Map<string, Cell>;
  /** The old component this one took over, while a swap is settling. */
  from: Inst | null;
  taken: boolean;
  gone: boolean;
  gen: number;
  /** Goes up when the cells are replaced: effects of the render before it do not run. */
  rev: number;
  /** The swap it last rendered in. */
  seen: number;
  props: any;
  keeper: Keeper | null;
  sets: Fn[];
  states: (Cell | null)[];
  effects: (string | null)[];
  layouts: (string | null)[];
  tick: Fn;
  restored?: (inst: Inst) => void;
};

type Shell = Fn & { impl: Fn; id: string; real: string; plain: boolean; S: number; E: number; L: number; names: Set<string> };
type Entry =
  | { t: 'c'; shell: Shell; impl: Fn; names: string }
  | { t: 'w'; hash: string; inner: unknown; value: unknown }
  | { t: 'k'; hash: string; value: unknown; get?: () => unknown; owner: object }
  | { t: 'x'; owner: object };

/** One evaluated version of an app. */
export type Version = { n: number; entries: Map<string, Entry> };

type Frame = { inst: Inst; shell: Shell; raws: unknown[]; path: string; effects: Job[]; layouts: Job[]; seen: Map<string, number> };
type Job = { key: string; fn: () => Cleanup; deps?: readonly unknown[]; rev: number };

let frame: Frame | null = null;

const NodeContext = React.createContext<Inst | null>(null);
const VersionContext = React.createContext(0);

/** Where a top-level value or statement of an app opened something (a socket): closed when that code goes. */
export type Owners = { run<T>(owner: object, fn: () => T): T; release(owner: object): void };
const NO_OWNERS: Owners = { run: (_o, fn) => fn(), release: () => {} };

const sameDeps = (a?: readonly unknown[], b?: readonly unknown[]) => !!a && !!b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
const kindOf = (v: unknown) => (v === null || v === undefined ? 'none' : Array.isArray(v) ? 'array' : typeof v === 'object' ? (Object.getPrototypeOf(v) === Object.prototype ? 'object' : Object.prototype.toString.call(v)) : typeof v);
/** Could `v` stand where the new code starts with `start`? */
const fits = (v: unknown, start: unknown) => start === null || start === undefined || v === null || v === undefined ? true : kindOf(v) === kindOf(start);
const attempt = (fn: () => void) => {
  try {
    fn();
  } catch {}
};

// Keys of shell elements: React does not tell a component its own key. The app's jsx runtime does.
const keys = new WeakMap<object, string>();
export function noteKey(type: unknown, element: { props?: object; key?: unknown }) {
  if (element.key != null && element.props && typeof type !== 'string') keys.set(element.props, String(element.key));
}

function makeInst(keeper: Keeper | null, id: string, shell: unknown, parent: Inst | null, props: any): Inst {
  return {
    id, shell, parent, props, keeper,
    key: (props && keys.get(props)) ?? null,
    kids: new Set(), cells: new Map(), from: null, taken: false, gone: false, gen: keeper?.gen ?? 0, seen: 0, rev: 0,
    sets: [], states: [], effects: [], layouts: [], tick: () => {},
  };
}

export class Keeper {
  current: Version | null = null;
  gen = 0;
  /** A swap is settling: what goes away waits for what comes. */
  parking = false;
  adopting = false;
  /** The screen was put away (rest): its components went, what they held waits. */
  resting = false;
  /** The part of the screen that belongs to this app; a new one per clean start. */
  root: Inst;
  private went: Inst[] = [];

  constructor(private owners: Owners = NO_OWNERS) {
    this.root = makeInst(this, '', null, null, null);
  }

  /**
   * Runs a bundle (`run` gets its "@hatch/keep") and returns the version, not yet
   * showing. Throws what the bundle throws; the version on screen is untouched.
   * `fresh`: nothing of the version on screen is used.
   */
  evaluate<T>(run: (api: object) => T, fresh = false): { version: Version; result: T } {
    const was = fresh ? null : this.current;
    const entries = new Map<string, Entry>();
    const made: object[] = [];
    const owned = <R,>(owner: object, fn: () => R): R => {
      made.push(owner);
      return this.owners.run(owner, fn);
    };
    const api = {
      c: (id: string, impl: Fn, real: string, s: number, e: number, l: number, names: string) => {
        const p = was?.entries.get(id);
        const plain = !real && !s && !e && !l && !names;
        const shell = p?.t === 'c' && p.shell.real === real && (plain || !p.shell.plain) && s <= p.shell.S && e <= p.shell.E && l <= p.shell.L ? p.shell : makeShell(this, id, impl, real, s, e, l, plain);
        entries.set(id, { t: 'c', shell, impl, names });
        return shell;
      },
      w: (id: string, hash: string, inner: unknown, wrap: (f: unknown) => unknown) => {
        const p = was?.entries.get(id);
        const value = p?.t === 'w' && p.hash === hash && p.inner === inner ? p.value : wrap(inner);
        entries.set(id, { t: 'w', hash, inner, value });
        return value;
      },
      k: (id: string, hash: string, init: () => unknown, get?: () => unknown) => {
        const p = was?.entries.get(id);
        if (p?.t === 'k' && p.hash === hash) {
          const value = p.get ? p.get() : p.value;
          entries.set(id, { ...p, value, get });
          return value;
        }
        const owner = {};
        const value = owned(owner, init);
        entries.set(id, { t: 'k', hash, value, get, owner });
        return value;
      },
      x: (hash: string, fn: () => void) => {
        const p = was?.entries.get(`x:${hash}`);
        if (p?.t === 'x') return void entries.set(`x:${hash}`, p);
        const owner = {};
        owned(owner, fn);
        entries.set(`x:${hash}`, { t: 'x', owner });
      },
      u: (key: string, fn: () => unknown) => {
        const f = frame;
        if (!f) return fn();
        const at = f.path;
        f.path = `${at}${key}/`;
        try {
          return fn();
        } finally {
          f.path = at;
        }
      },
    };
    try {
      return { version: { n: (this.current?.n ?? 0) + 1, entries }, result: run(api) };
    } catch (e) {
      made.forEach((o) => this.owners.release(o));
      throw e;
    }
  }

  /** True when some component of `v` cannot update in place: React builds those parts of the screen new. */
  rebuilds(v: Version): boolean {
    for (const [id, e] of v.entries) {
      const p = this.current?.entries.get(id);
      if (p && (p.t !== e.t || (e.t === 'c' && p.t === 'c' && e.shell !== p.shell) || (e.t === 'w' && p.t === 'w' && e.value !== p.value))) return true;
    }
    return false;
  }

  /** True when every component's states can be found again: an app that can be put away and come back. */
  whole(): boolean {
    const all = [...(this.current?.entries.values() ?? [])];
    return all.length > 0 && all.every((e) => e.t !== 'c' || e.shell.real[0] !== '!');
  }

  /**
   * The screen goes to save memory; the app stays open. Right after this the host
   * draws nothing: effects and views end as when a screen closes, and the states,
   * refs and kept views' values wait for wake(). A setter called meanwhile is heard.
   */
  rest() {
    this.settle();
    this.resting = true;
  }

  /** The same version again, where the person was. The host renders it under a new key right after, then settles. */
  wake() {
    const old = this.root;
    this.gen += 1;
    this.root = makeInst(this, '', null, null, null);
    this.root.from = old;
    this.adopting = true;
    this.resting = false;
  }

  /** A version that was evaluated and is not shown after all. */
  drop(v: Version) {
    const stay = new Set([...(this.current?.entries.values() ?? [])].map((e) => (e as { owner?: object }).owner));
    for (const e of v.entries.values()) if ('owner' in e && !stay.has(e.owner)) this.owners.release(e.owner);
  }

  /** The version now behind the screen's components. The host renders <KeepPlace> with its number right after. */
  show(v: Version, how: 'keep' | 'clean' | { from: Inst }) {
    this.settle();
    this.gen += 1;
    if (how === 'keep') this.parking = this.adopting = true;
    else {
      this.root = makeInst(this, '', null, null, null);
      if (how !== 'clean') {
        this.adopting = true;
        this.root.from = how.from;
      }
    }
    const was = this.current;
    this.current = v;
    for (const e of v.entries.values()) {
      if (e.t !== 'c') continue;
      e.shell.impl = e.impl;
      e.shell.names = new Set(e.names.split(' '));
    }
    const stay = new Set([...v.entries.values()].map((e) => (e as { owner?: object }).owner));
    for (const e of was?.entries.values() ?? []) if ('owner' in e && !stay.has(e.owner)) this.owners.release(e.owner);
  }

  /** The swap is over: what nobody took over ends now. */
  settle() {
    this.parking = this.adopting = false;
    // What came back from a rest took its cells along; the others end here.
    const rested = this.root.from;
    if (rested) this.walk(rested, (i) => [...i.cells.values()].forEach((c) => c.owner === i && endCell(c)));
    for (const i of this.went) {
      for (const c of i.cells.values()) if (c.owner === i) endCell(c);
      i.parent?.kids.delete(i);
      i.kids.clear();
      i.from = null;
    }
    this.went = [];
    this.walk(this.root, (i) => {
      i.from = null;
      for (const [k, c] of i.cells) {
        // An effect or a player the new code no longer has.
        if (!(c.kind === 'e' && c.parked) && !(c.dispose && i.seen === this.gen && c.slot !== this.gen)) continue;
        endCell(c);
        i.cells.delete(k);
      }
    });
    this.root.from = null;
  }

  /** The app closes. */
  end() {
    this.settle();
    for (const e of this.current?.entries.values() ?? []) if ('owner' in e) this.owners.release(e.owner);
    this.current = null;
  }

  /**
   * What the person has on screen now, as plain copies: states, refs that hold
   * plain values, what host views saved. For going back when the next version breaks.
   */
  picture(): Inst {
    const copy = (i: Inst, parent: Inst | null): Inst => {
      const c: Inst = { ...makeInst(null, i.id, null, parent, i.props), key: i.key, gone: true, gen: -1 };
      for (const [k, cell] of i.cells) {
        if (cell.kind === 'r' && kindOf(cell.value.current).startsWith('[')) continue; // a native view, a timer object
        if (cell.kind === 's' || cell.kind === 'r' || (cell.kind === 'x' && !cell.dispose))
          c.cells.set(k, { ...cell, value: cell.kind === 'r' ? { current: cell.value.current } : cell.value, owner: c, slot: -1, set: undefined, dispatch: undefined });
      }
      for (const kid of i.kids) if (!kid.gone) c.kids.add(copy(kid, c));
      return c;
    };
    return copy(this.root, null);
  }

  left(i: Inst) {
    i.gone = true;
    if (this.resting) return;
    if (this.parking) return void this.went.push(i);
    for (const c of i.cells.values()) if (c.owner === i && c.kind === 'x') endCell(c);
    i.parent?.kids.delete(i);
  }

  private walk(i: Inst, fn: (i: Inst) => void) {
    for (const k of i.kids) {
      fn(k);
      this.walk(k, fn);
    }
  }

  /**
   * Finds the old component `i` stands in for and takes over what it held. While
   * rendering, only when the old one is sure to go (its parent was replaced, or its
   * type was); else right after the commit, when React has said what went.
   */
  adopt(i: Inst, committed: boolean) {
    if (!this.adopting || i.from || i.gen !== this.gen || !i.parent) return;
    const p = i.parent;
    if (committed && !p.from && p !== this.root && p.gen === this.gen) this.adopt(p, true);
    const under = p.from ?? (p.gen === this.gen && p !== this.root ? null : p);
    if (!under) return;
    const open = [...under.kids].filter((c) => c !== i && c.id === i.id && c.key === i.key && !c.taken && c.gen < this.gen && (p.from || c.gone || (!committed && c.shell !== i.shell)));
    const hint = same(i.props);
    const old = open.length > 1 ? open.find((c) => same(c.props) === hint) ?? (hint ? undefined : open[0]) : open[0];
    if (!old) return;
    old.taken = true;
    i.from = old;
    for (const [k, c] of old.cells) {
      c.owner = i;
      c.slot = -1;
      i.cells.set(k, c);
    }
    i.states = [];
    if (!committed) return;
    i.rev += 1;
    i.restored?.(i);
    i.tick();
  }
}

/** What tells two of the same component apart besides their place: a title, a label, an id. */
function same(props: any): string {
  let out = '';
  for (const k of ['id', 'name', 'label', 'title', 'placeholder', 'fieldKey', 'hatchSource']) {
    const v = k === 'hatchSource' ? undefined : props?.[k];
    if (typeof v === 'string' || typeof v === 'number') out += `${k}=${v};`;
  }
  return out;
}

function endCell(c: Cell) {
  c.parked = false;
  const end = c.cleanup;
  c.cleanup = undefined;
  if (typeof end === 'function') attempt(end);
  const dispose = c.dispose;
  c.dispose = undefined;
  // After the app's own clean-up, which may still use it.
  if (dispose) setTimeout(() => attempt(() => dispose(c.value)), 0);
}

/** Hooks every mounted component of a kept tree shares: its place, taking over an old one, and leaving. */
function useInst(keeper: Keeper | null, id: string, shell: unknown, parent: Inst | null, props: any): Inst {
  const [i] = React.useState(() => {
    const n = makeInst(keeper, id, shell, parent, props);
    keeper?.adopt(n, false);
    return n;
  });
  i.props = props;
  i.seen = keeper?.gen ?? 0;
  const [, tick] = React.useReducer(bump, 0);
  i.tick = tick;
  React.useLayoutEffect(() => {
    i.gone = false;
    parent?.kids.add(i);
    i.keeper?.adopt(i, true);
    return () => (i.keeper ? i.keeper.left(i) : undefined);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return i;
}
const bump = (n: number) => n + 1;
const nothing = () => {};
const IDLE = ['-'];

function makeShell(keeper: Keeper, id: string, impl: Fn, real: string, s: number, e: number, l: number, plain: boolean): Shell {
  // Hooks that cannot be told apart (keepPlace.mjs "!"): they run as React's own.
  const raw = real[0] === '!';
  const shell = function (props: any, ...rest: unknown[]) {
    // Called outside of rendering, as a plain function.
    if ((React as any).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE.H == null) return shell.impl(props, ...rest);
    // A new version reaches components React would skip. `use`, not useContext: a list
    // written as a class may call this as its renderItem.
    React.use(VersionContext);
    if (plain) return shell.impl(props, ...rest);
    const parent = React.useContext(NodeContext) ?? keeper.root;
    const inst = useInst(keeper, id, shell, parent, props);
    const raws: unknown[] = [];
    for (let i = 0; i < shell.S; i++) {
      const [raw, set] = React.useState<unknown>(UNSET);
      raws[i] = raw;
      inst.sets[i] = set;
    }
    const f: Frame = { inst, shell, raws, path: '', effects: [], layouts: [], seen: new Map() };
    const before = frame;
    frame = raw ? null : f;
    let out;
    try {
      out = shell.impl(props, ...rest);
    } finally {
      frame = before;
    }
    runSlots(inst, inst.layouts, shell.L, f.layouts, React.useLayoutEffect);
    runSlots(inst, inst.effects, shell.E, f.effects, React.useEffect);
    return <NodeContext.Provider value={inst}>{out}</NodeContext.Provider>;
  } as unknown as Shell;
  // Room to grow only where there is something already: most components have no state at all.
  const none = plain || raw;
  Object.assign(shell, { impl, id, real, plain, S: none ? 0 : s + SPARE.s, E: none ? 0 : e + SPARE.e, L: none ? 0 : l + SPARE.l, names: new Set() });
  return shell;
}

/** Gives each effect its slot (the one it had), then calls React's hook for every slot, used or not. */
function runSlots(inst: Inst, slots: (string | null)[], n: number, jobs: Job[], hook: typeof React.useEffect) {
  const want = new Map(jobs.map((j) => [j.key, j]));
  const out: (Job | undefined)[] = [];
  for (let i = 0; i < n; i++) {
    const k = slots[i];
    if (k != null && want.has(k)) {
      out[i] = want.get(k);
      want.delete(k);
    }
  }
  for (const j of want.values()) {
    const free = out.findIndex((x, i) => !x && i < n);
    const i = free >= 0 ? free : out.length;
    if (i >= n) throw new Error('More effects than this version said it has');
    out[i] = j;
  }
  for (let i = 0; i < n; i++) {
    const j = out[i];
    slots[i] = j?.key ?? null;
    hook(j ? () => start(inst, j) : nothing, j ? (j.deps ? [j.key, j.rev, ...j.deps] : undefined) : IDLE);
  }
}

function start(inst: Inst, j: Job): Cleanup {
  if (j.rev !== inst.rev) return undefined; // rendered before the old values came in: runs after the next render
  let cell = inst.cells.get(j.key);
  if (cell?.parked && sameDeps(cell.deps, j.deps)) cell.parked = false; // it never stopped
  else {
    if (cell) endCell(cell);
    cell = { kind: 'e', value: null, hash: '', owner: inst, slot: -1, deps: j.deps };
    inst.cells.set(j.key, cell);
    cell.cleanup = j.fn();
  }
  const mine = cell;
  return () => {
    if (inst.gone && inst.keeper?.parking) mine.parked = true;
    else if (mine.owner === inst) endCell(mine);
  };
}

/** A key as the bundler writes it: "$name|hash|uses", or null for a call that has none. */
const parsed = new Map<string, { name: string; hash: string; uses: string } | null>();
function keyOf(k: unknown) {
  if (typeof k !== 'string' || k[0] !== '$') return null;
  let p = parsed.get(k);
  if (p === undefined) {
    const [name, hash = '', uses = ''] = k.slice(1).split('|');
    parsed.set(k, (p = { name, hash, uses }));
  }
  return p;
}

function named(f: Frame, name: string) {
  const full = f.path + name;
  const n = f.seen.get(full) ?? 0;
  f.seen.set(full, n + 1);
  return n ? `${full}##${n}` : full; // the same custom hook twice from one place (a loop)
}

/** A renamed state: the only one of this component that is gone, started the same and was used in the same places. */
function renamed(f: Frame, k: { hash: string; uses: string }) {
  if (!k.uses) return null;
  const now = new Set(k.uses.split('.'));
  const hits = [...f.inst.cells].filter(
    ([n, c]) => c.kind === 's' && n.startsWith(f.path) && !n.slice(f.path.length).includes('/') && !f.shell.names.has(n) && c.hash === k.hash && !!c.uses && c.uses.split('.').every((u) => now.has(u))
  );
  return hits.length === 1 ? hits[0] : null;
}

function stateCell(f: Frame, k: { name: string; hash: string; uses: string }, first: () => unknown): [Cell, unknown] {
  const { inst } = f;
  const name = named(f, k.name);
  let cell = inst.cells.get(name);
  if (!cell) {
    const moved = renamed(f, k);
    if (moved) {
      inst.cells.delete(moved[0]);
      inst.cells.set(name, (cell = moved[1]));
    }
  }
  let fresh = false;
  if (!cell || cell.kind !== 's') {
    const value = first();
    const c: Cell = { kind: 's', value, init: value, hash: k.hash, owner: inst, slot: -1 };
    c.set = setter(c);
    inst.cells.set(name, (cell = c));
  } else if (cell.hash !== k.hash) {
    const value = first();
    if (Object.is(cell.value, cell.init) || (kindOf(cell.init) !== 'none' && json(cell.value) === json(cell.init)) || !fits(cell.value, value)) {
      cell.value = value;
      fresh = true;
    }
    cell.init = value;
    cell.hash = k.hash;
  }
  cell.set ??= setter(cell);
  cell.name = name;
  cell.uses = k.uses;
  if (cell.slot < 0 || inst.states[cell.slot] !== cell) {
    // Its slot: an unused one, or one whose state this version no longer has.
    const live = new Set(inst.cells.values());
    let i = 0;
    while (i < f.shell.S && inst.states[i] && live.has(inst.states[i]!) && f.shell.names.has(inst.states[i]!.name!.replace(/##\d+$/, ''))) i++;
    if (i >= f.shell.S) throw new Error('More states than this version said it has');
    cell.slot = i;
    inst.states[i] = cell;
    fresh = true;
  }
  if (fresh && f.raws[cell.slot] !== UNSET) {
    inst.sets[cell.slot](UNSET); // React renders again at once, reading the value from the cell
    f.raws[cell.slot] = UNSET;
  }
  const raw = f.raws[cell.slot];
  if (raw !== UNSET) cell.value = raw;
  return [cell, cell.value];
}
function json(v: unknown) {
  try {
    return typeof v === 'object' ? JSON.stringify(v) : v;
  } catch {
    return NaN;
  }
}

/** One setter per state for as long as the app is open: an old timer's setter reaches the new screen. */
const setter = (cell: Cell) => (u: unknown) => {
  const set = cell.owner.sets[cell.slot];
  if (!set || cell.owner.keeper?.resting) {
    cell.value = typeof u === 'function' ? (u as Fn)(cell.value) : u;
    return;
  }
  set((raw: unknown) => {
    const was = raw === UNSET ? cell.value : raw;
    const next = typeof u === 'function' ? (u as Fn)(was) : u;
    return Object.is(next, was) ? raw : next;
  });
};

const call = (init: unknown) => (typeof init === 'function' ? (init as Fn)() : init);

/**
 * The app's `react`: its hooks run from the component's slots when the bundler
 * gave them a key, and are React's own in every other case.
 */
export function keptReact(R: any) {
  const effect = (list: 'effects' | 'layouts', real: Fn) => (fn: () => Cleanup, deps?: readonly unknown[], key?: unknown) => {
    const k = frame && keyOf(key);
    if (!frame || !k) return real(fn, deps);
    frame[list].push({ key: `${list}:${named(frame, k.name)}`, fn, deps, rev: frame.inst.rev });
  };
  const memo = (make: () => unknown, deps: readonly unknown[] | undefined, k: { name: string; hash: string }) => {
    const { inst } = frame!;
    const name = `m:${named(frame!, k.name)}`;
    const cell = inst.cells.get(name);
    if (cell && cell.hash === k.hash && sameDeps(cell.deps, deps)) return cell.value;
    const value = make();
    inst.cells.set(name, { kind: 'm', value, hash: k.hash, deps, owner: inst, slot: -1 });
    return value;
  };
  return {
    ...R,
    useState(init: unknown, key?: unknown) {
      const k = frame && keyOf(key);
      if (!frame || !k) return R.useState(init);
      const [cell, value] = stateCell(frame, k, () => call(init));
      return [value, cell.set];
    },
    useReducer(reducer: Fn, arg: unknown, init?: Fn, key?: unknown) {
      const k = frame && keyOf(key);
      if (!frame || !k) return R.useReducer(reducer, arg, init);
      const [cell, value] = stateCell(frame, k, () => (init ? init(arg) : arg));
      cell.reducer = reducer;
      cell.dispatch ??= (a: unknown) => cell.set!((s: unknown) => cell.reducer!(s, a));
      return [value, cell.dispatch];
    },
    useRef(init: unknown, key?: unknown) {
      const k = frame && keyOf(key);
      if (!frame || !k) return R.useRef(init);
      const name = `r:${named(frame, k.name)}`;
      const cell = frame.inst.cells.get(name);
      if (cell) {
        if (cell.hash !== k.hash) {
          if (Object.is(cell.value.current, cell.init) || !fits(cell.value.current, init)) cell.value.current = init;
          cell.init = init;
          cell.hash = k.hash;
        }
        return cell.value;
      }
      const ref = { current: init };
      frame.inst.cells.set(name, { kind: 'r', value: ref, init, hash: k.hash, owner: frame.inst, slot: -1 });
      return ref;
    },
    useMemo(fn: () => unknown, deps?: readonly unknown[], key?: unknown) {
      const k = frame && keyOf(key);
      return frame && k ? memo(fn, deps, k) : R.useMemo(fn, deps);
    },
    useCallback(fn: Fn, deps?: readonly unknown[], key?: unknown) {
      const k = frame && keyOf(key);
      return frame && k ? memo(() => fn, deps, k) : R.useCallback(fn, deps);
    },
    useEffect: effect('effects', R.useEffect),
    useLayoutEffect: effect('layouts', R.useLayoutEffect),
  };
}

/**
 * For a library hook that only makes one object and lets go of it at the end (a
 * player, a shared value): the object stays through a swap. Undefined when the
 * call has no key, or no component here: use the library's own hook then.
 */
export function keptObject<T>(key: unknown, source: string, make: () => T, dispose: (v: T) => void, replace?: (v: T) => void): T | undefined {
  const k = frame && keyOf(key);
  if (!frame || !k) return undefined;
  const { inst } = frame;
  const name = `x:${named(frame, k.name)}`;
  const cell = inst.cells.get(name);
  if (cell) {
    cell.slot = inst.keeper!.gen;
    if (cell.init === source) return cell.value;
    cell.init = source;
    if (replace) {
      replace(cell.value);
      return cell.value;
    }
    const was = cell.value;
    setTimeout(() => attempt(() => dispose(was)), 0);
    return (cell.value = make());
  }
  const value = make();
  inst.cells.set(name, { kind: 'x', value, init: source, hash: '', owner: inst, slot: inst.keeper!.gen, dispose: dispose as (v: unknown) => void });
  return value;
}

/**
 * For host and kit views: a small value (a scroll offset, half-typed text) that a
 * view built new by a swap gets back. `restore` runs when the value came too late
 * for the first render. `name` tells two of them under one component apart.
 */
export function useKept<T>(name: string, restore?: (v: T) => void): { value: T | undefined; save(v: T): void } {
  const parent = React.useContext(NodeContext);
  const i = useInst(parent?.keeper ?? null, name, name, parent, null);
  i.restored = () => {
    const c = i.cells.get('v');
    if (c && restore) restore(c.value);
  };
  const [api] = React.useState(() => ({
    get value() {
      return i.cells.get('v')?.value as T | undefined;
    },
    save(v: T) {
      if (i.gone) return; // the old view's last events
      i.cells.set('v', { kind: 'x', value: v, hash: '', owner: i, slot: -1 });
    },
  }));
  return api;
}

/** Around the app's root: which version is showing. `epoch` changes only for a clean start. */
export function KeepPlace({ keeper, version, children }: { keeper: Keeper; version: number; children: React.ReactNode }) {
  return (
    <VersionContext.Provider value={version}>
      <NodeContext.Provider value={keeper.root}>{children}</NodeContext.Provider>
    </VersionContext.Provider>
  );
}
