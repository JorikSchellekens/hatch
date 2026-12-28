// What each app is waiting on, for when the owner asked and moved away (owner
// request 2026-12-06). Built from the turn events hatchd already sends, kept
// in a small private file so it survives Hatch and hatchd restarts.
//
// One entry per app at most:
//   working  a turn runs for it (a new app: being made)
//   ready    the turn finished while the app was not on screen; clears when
//            the app is opened once (any route: icon, drawer, notification,
//            Recents), when the owner swipes its line away, or READY_FOR_MS
//            after it finished
//   needs    the turn failed, stopped halfway (hatchd restarted), waits for
//            sign-in or Claude's limit, or has a question (choose: "Also
//            change Home?"); clears when the app is opened or
//            the line is swiped away (no time limit: a failure waits to be seen)
// An app on screen when its turn ends gets no entry: the bar there showed it.
//
// Unasked work (the after-update fix turn, SPEC 3.3; started.afterUpdate) is
// quiet (design/READY_PILL_AUDIT.md): while it runs the entry is "working" with
// unasked: true (the icon's ring shows it, the bar's line does not), and when it
// ends the entry goes: no ready, no needs, no notification. The change is in the
// app's Changes list; a fix that failed is the Getting fixed screen's to show.
//
// Windows report what is on screen with {type:"visible", appId, visible}
// ("home" for the home screen). "Hatch is on screen" = any window shows
// anything; only when it is not does a ready or needs entry post an Android
// notification (index.mjs prints it for the v2 engine, EngineV2.kt posts it).
//
// Pure apart from the file: index.mjs wires broadcast and notices.
import fs from 'node:fs';
import path from 'node:path';
import { S } from './strings.mjs';

/** Turns for these are not apps on the grid: no entry. Quick rules from the bar (started.quick, SPEC 6.9) neither. */
export const NOT_APPS = new Set(['home', 'theme']);

const MAX = 40;

/**
 * How long a ready entry (and so the bar's line, the icon's dot and the
 * notification) lasts when the app is not opened: 12 hours. A design choice,
 * not a measurement: long enough that a change asked for in the evening still
 * greets the owner in the morning, short enough that it never becomes
 * yesterday's news on the home screen (build 241: "Nearby Chat is ready" a day
 * later). The change itself stays in the app's Changes list.
 */
export const READY_FOR_MS = Number(process.env.HATCH_READY_FOR_MS || 12 * 60 * 60 * 1000);

export class AppStatus {
  /**
   * @param {object} o
   * @param {string|null} [o.file] where to keep the entries (null: memory only)
   * @param {() => number} [o.now]
   * @param {(items: object[]) => void} [o.onChange] the list changed (broadcast it)
   * @param {(notice: object) => void} [o.onNotice] {op:"post", appId, state, title, body} | {op:"cancel", appId} | {op:"working", text}
   * @param {() => boolean} [o.notify] home/ui.json status.notify (default on)
   * @param {(appId: string) => boolean} [o.exists] the app is still on the phone
   * @param {number} [o.readyFor] how long a ready entry lasts (READY_FOR_MS)
   * @param {{set: Function, clear: Function}|null} [o.timers] for the expiry timer (null: none; tests call expire())
   */
  constructor({ file = null, now = Date.now, onChange = () => {}, onNotice = () => {}, notify = () => true, exists = () => true, readyFor = READY_FOR_MS, timers = { set: setTimeout, clear: clearTimeout } } = {}) {
    this.file = file;
    this.readyFor = readyFor;
    this.timers = timers;
    this.timer = null;
    /** requestIds of unasked turns (after-update fixes): quiet, see the top of this file */
    this.unasked = new Set();
    this.now = now;
    this.onChange = onChange;
    this.onNotice = onNotice;
    this.notify = notify;
    this.exists = exists;
    /** appId -> {appId, name, state, isNew, why, removed, text, requestId, t} */
    this.items = new Map();
    /** requestId -> appId, for turns this tracks */
    this.reqs = new Map();
    /** requestId -> Set of other apps the turn is changing too (a home button for the app asked in) */
    this.also = new Map();
    /** window -> Set of appIds on screen */
    this.views = new Map();
    this.workingText = null;
  }

  // ---- persistence --------------------------------------------------------

  /** Reads the file. Entries still "working" lost their turn when hatchd stopped: they need you now. */
  load() {
    if (!this.file) return this;
    let list = [];
    try {
      list = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {}
    if (!Array.isArray(list)) list = [];
    let changed = false;
    for (const e of list) {
      if (!e || typeof e.appId !== 'string' || !['working', 'ready', 'needs'].includes(e.state)) continue;
      if (!e.removed && !this.exists(e.appId)) {
        changed = true;
        continue;
      }
      if (e.state === 'working' || e.why === 'question') {
        // An unasked turn cut off by the restart is the after-update pass's to retry, not the owner's.
        if (e.unasked) {
          changed = true;
          continue;
        }
        this.items.set(e.appId, { ...e, state: 'needs', why: 'interrupted', t: this.now() });
        changed = true;
      } else if (this.#expired(e)) changed = true;
      else this.items.set(e.appId, e);
    }
    if (changed) this.#save();
    this.#arm();
    return this;
  }

  #save() {
    if (!this.file) return;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify([...this.items.values()]));
      fs.renameSync(tmp, this.file);
    } catch {}
  }

  // ---- reading ------------------------------------------------------------

  /** Oldest first. Apps deleted since drop out (a removed new app that failed stays until dismissed), and so do stale ready entries. */
  list() {
    return [...this.items.values()].filter((e) => (e.removed || this.exists(e.appId)) && !this.#expired(e)).sort((a, b) => a.t - b.t);
  }

  /** Drops ready entries older than readyFor (and their notifications). The timer calls it; tests call it. */
  expire() {
    for (const e of [...this.items.values()]) if (this.#expired(e)) this.#drop(e.appId);
    this.#arm();
  }

  #expired(e) {
    return e.state === 'ready' && this.now() - e.t >= this.readyFor;
  }

  /** One timer, for the oldest ready entry. */
  #arm() {
    if (!this.timers) return;
    if (this.timer) this.timers.clear(this.timer);
    this.timer = null;
    const ready = [...this.items.values()].filter((e) => e.state === 'ready');
    if (!ready.length) return;
    const due = Math.min(...ready.map((e) => e.t)) + this.readyFor - this.now();
    this.timer = this.timers.set(() => this.expire(), Math.max(1000, due));
    this.timer?.unref?.();
  }

  get(appId) {
    return this.items.get(appId) ?? null;
  }

  onScreen(appId) {
    for (const set of this.views.values()) if (set.has(appId)) return true;
    return false;
  }

  /** Any Hatch window shows something (home or an app). */
  hatchOnScreen() {
    for (const set of this.views.values()) if (set.size) return true;
    return false;
  }

  // ---- events -------------------------------------------------------------

  /** Every message hatchd broadcasts goes through here. */
  observe(m) {
    if (!m || typeof m !== 'object') return;
    const id = m.requestId;
    switch (m.type) {
      case 'started': {
        if (!id || !m.appId || NOT_APPS.has(m.appId) || m.quick) return;
        this.reqs.set(id, m.appId);
        if (m.afterUpdate) this.unasked.add(id);
        this.#put(m.appId, { state: 'working', name: m.name || m.appId, isNew: !!m.isNew, why: null, removed: false, text: clip(m.text), requestId: id, unasked: !!m.afterUpdate });
        return;
      }
      case 'touching': {
        // The turn changes another app too: it shows as being changed until the turn ends.
        if (!id || !m.appId || NOT_APPS.has(m.appId)) return;
        let set = this.also.get(id);
        if (!set) this.also.set(id, (set = new Set()));
        if (set.has(m.appId)) return;
        set.add(m.appId);
        this.#put(m.appId, { state: 'working', name: m.name || m.appId, isNew: false, why: null, removed: false, text: clip(m.text), requestId: id, unasked: this.unasked.has(id) });
        return;
      }
      case 'appCreated': {
        const appId = this.reqs.get(id);
        const e = appId && this.items.get(appId);
        if (e && e.requestId === id) this.#put(appId, { ...e, isNew: true, name: m.name || e.name });
        return;
      }
      case 'done': {
        // Apps the turn removed have no line and no notification (the bar said "Removed ...").
        const gone = new Set(Array.isArray(m.removedApps) ? m.removedApps : []);
        this.#endAlso(id, m.stopped ? [] : (m.apps ?? []).filter((x) => !gone.has(x)));
        for (const x of gone) if (this.items.has(x) && this.items.get(x).requestId !== id) this.#drop(x);
        const appId = this.#take(id);
        if (!appId) return;
        const e = this.items.get(appId);
        if (!e || e.requestId !== id) return;
        const name = m.name || e.name;
        // Stopped, answered without changing anything, removed, watched to the end, or nobody asked: nothing to come back for.
        if (e.unasked || m.stopped || (!m.commit && !e.isNew) || gone.has(appId) || this.onScreen(appId)) return this.#drop(appId);
        this.#put(appId, { ...e, name, state: 'ready', why: null });
        return;
      }
      case 'error': {
        this.#endAlso(id, []);
        const appId = this.#take(id);
        if (!appId) return;
        const e = this.items.get(appId);
        if (!e || e.requestId !== id) return;
        if (e.unasked || (this.onScreen(appId) && !m.removed)) return this.#drop(appId);
        this.#put(appId, { ...e, state: 'needs', why: 'failed', removed: !!m.removed, ...(m.retry ? { retry: true } : null) });
        return;
      }
      case 'choose': {
        const e = this.items.get(this.reqs.get(id));
        if (e && e.requestId === id && !this.onScreen(e.appId)) this.#put(e.appId, { ...e, state: 'needs', why: 'question' });
        return;
      }
      case 'chosen': {
        const e = this.items.get(this.reqs.get(id));
        if (e && e.requestId === id && e.why === 'question') this.#workingAgain(e);
        return;
      }
      case 'restored':
        // Go back to before the app existed: it is gone, and so is its line.
        if (m.removed && m.appId) this.#drop(m.appId);
        return;
      case 'appRemoved':
        if (m.appId) this.#drop(m.appId);
        return;
      case 'needs': {
        this.#endAlso(id, []);
        const appId = this.#take(id);
        if (!appId) return;
        const e = this.items.get(appId);
        if (!e || e.requestId !== id) return;
        if (e.unasked || this.onScreen(appId)) return this.#drop(appId);
        this.#put(appId, { ...e, state: 'needs', why: m.kind === 'login' ? 'signin' : 'limit' });
        return;
      }
    }
  }

  /** The turn goes on after its question (answered, or seen in its own bar). */
  #workingAgain(e) {
    this.#put(e.appId, { ...e, state: 'working', why: null });
  }

  /** A window shows `appId` (or stopped showing it). Showing it clears ready and needs. */
  visible(win, appId, on) {
    if (typeof appId !== 'string' || !appId) return;
    let set = this.views.get(win);
    if (!set) this.views.set(win, (set = new Set()));
    if (on) {
      set.add(appId);
      this.seen(appId);
    } else set.delete(appId);
  }

  /** A window went away (closed socket): nothing of it is on screen any more. */
  dropWindow(win) {
    this.views.delete(win);
  }

  /** The owner opened the app, or dismissed its line in the bar. Working stays. */
  seen(appId) {
    const e = this.items.get(appId);
    if (e?.why === 'question') this.#workingAgain(e);
    else if (e && e.state !== 'working') this.#drop(appId);
  }

  // ---- internals ----------------------------------------------------------

  /**
   * The turn ended: each other app it changed is ready (kept in `kept`, the
   * done message's apps) unless it is on screen; the others were put back, so
   * their line goes.
   */
  #endAlso(requestId, kept) {
    const set = requestId ? this.also.get(requestId) : null;
    if (!set) return;
    this.also.delete(requestId);
    const keep = new Set(Array.isArray(kept) ? kept : []);
    for (const appId of set) {
      const e = this.items.get(appId);
      if (!e || e.requestId !== requestId) continue;
      if (e.unasked || !keep.has(appId) || this.onScreen(appId)) this.#drop(appId);
      else this.#put(appId, { ...e, state: 'ready', why: null });
    }
  }

  #take(requestId) {
    if (!requestId) return null;
    this.unasked.delete(requestId);
    const appId = this.reqs.get(requestId) ?? null;
    this.reqs.delete(requestId);
    return appId;
  }

  #put(appId, fields) {
    const prev = this.items.get(appId);
    const next = { appId, ...fields, t: this.now() };
    this.items.delete(appId);
    this.items.set(appId, next);
    while (this.items.size > MAX) this.items.delete(this.items.keys().next().value);
    this.#changed();
    if (next.state === 'ready' || prev?.state === 'ready') this.#arm();
    if (next.state === 'working') {
      if (prev && prev.state !== 'working') this.onNotice({ op: 'cancel', appId });
    } else if (!prev || prev.state !== next.state || prev.why !== next.why) {
      this.onNotice({ op: 'cancel', appId });
      if (!this.hatchOnScreen() && this.notify()) this.onNotice({ op: 'post', appId, state: next.state, ...noticeText(next) });
    }
  }

  #drop(appId) {
    if (!this.items.delete(appId)) return;
    this.#changed();
    this.onNotice({ op: 'cancel', appId });
  }

  #changed() {
    this.#save();
    this.onChange(this.list());
    const text = workingLine(this.list());
    if (text !== this.workingText) {
      this.workingText = text;
      this.onNotice({ op: 'working', text });
    }
  }
}

function clip(text) {
  return typeof text === 'string' ? text.slice(0, 300) : '';
}

/** The silent "while working" line: one app by name, several as a count. null: nothing works. */
export function workingLine(items) {
  const w = items.filter((e) => e.state === 'working');
  if (!w.length) return null;
  if (w.length > 1) return S.changesWorking(w.length);
  return w[0].isNew ? S.newApp(w[0].name) : S.changingApp(w[0].name);
}

/** Title and body of the Android notification (COPY.md section 8). */
export function noticeText(e) {
  if (e.state === 'ready') return e.isNew ? { title: S.noticeReady(e.name), body: S.noticeOpen } : { title: S.noticeChanged(e.name), body: S.noticeOpen };
  const body =
    e.why === 'signin' ? S.noticeSignIn : e.why === 'limit' ? S.noticeLimit : e.why === 'interrupted' ? S.noticeInterrupted : e.why === 'question' ? S.noticeQuestion : e.removed ? S.noticeRemoved : S.noticeFailed;
  return { title: S.noticeNeeds(e.name), body };
}
