// Changes to ordinary Android apps (app copies, launcher ApkCopies.kt) as
// normal turns, so they look and feel like changes to Hatch's own apps
// (design/COPY_UX_AUDIT.md gap 2): the bar's Working pill and its lines, the
// sheet, Stop, Done, the away line, the icon ring, ready and needs you.
//
// The app id is "android:<original package>". The window that asked runs the
// job (decode, Claude's edit through editApkCopy, build, Android's installer:
// app/src/runtime/androidTurn.ts) and reports each step here; this broadcasts
// the same messages an engine turn does:
//   start  -> started {requestId, appId, name, text, summary}
//   step   -> tool {requestId, summary}           (detached: waiting for Android's
//                                                   installer, owned by no window)
//   choose -> choose {requestId, question, options} (what the change adds; the answer
//                                                   comes back as choice and is
//                                                   broadcast as androidChoice)
//   done   -> done {requestId, appId, name, commit, answer}
//   error  -> error {requestId, appId, message, why, retry, code, reason}  (retry: a first copy failed)
//   cancel (the bar's Stop) -> the Claude run is stopped, done {stopped: true}
// A window that closes while it runs a turn has graceMs to come back (a
// reconnect re-sends start); then the turn ends with "It stopped before it was
// done", like any turn cut off by a restart.
//
// Each ends with one journal line, like any turn (SPEC 4.5). A copy is no part of Hatch's
// own repo, so nothing here asks about, or may change, another part.
//
// Pure apart from the timers: index.mjs wires broadcast, AppStatus and the journal.
import * as journal from './journal.mjs';

export const ANDROID_PREFIX = 'android:';
const PACKAGE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;
const REQUEST = /^[A-Za-z0-9_.:-]{1,80}$/;

export const androidAppId = (pkg) => `${ANDROID_PREFIX}${pkg}`;
export const isAndroidApp = (appId) => typeof appId === 'string' && appId.startsWith(ANDROID_PREFIX) && PACKAGE.test(appId.slice(ANDROID_PREFIX.length));

/** How long a turn may go unclaimed after its window closed (a reconnect is far quicker). */
export const GRACE_MS = 20_000;

const MAX_QUESTION = 4000;
const INTERRUPTED = 'It stopped before it was done. Your app is as it was.'; // bar.error.interrupted

function clip(s, n) {
  return typeof s === 'string' ? s.trim().slice(0, n) : '';
}

export class AndroidTurns {
  /**
   * @param {object} o
   * @param {(msg: object) => void} o.broadcast  to every window, and to AppStatus
   * @param {(line: object) => void} [o.note]  one journal line
   * @param {{set: Function, clear: Function}|null} [o.timers]
   * @param {number} [o.graceMs]
   */
  constructor({ broadcast, note = () => {}, timers = { set: setTimeout, clear: clearTimeout }, graceMs = GRACE_MS }) {
    this.broadcast = broadcast;
    this.note = note;
    this.timers = timers;
    this.graceMs = graceMs;
    /** requestId -> {requestId, appId, name, text, summary, owner, abort, clock, undo} */
    this.live = new Map();
  }

  /** Turns running now, for hello (a window opened mid-turn adopts them). */
  list() {
    return [...this.live.values()].map(({ requestId, appId, name, text, summary }) => ({ requestId, appId, name, text, summary, isNew: false }));
  }

  has(requestId) {
    return this.live.has(requestId);
  }

  /** Every message from a window: {type:"androidTurn", op, requestId, ...}. */
  handle(win, m) {
    if (!m || !REQUEST.test(String(m.requestId ?? ''))) return;
    switch (m.op) {
      case 'start':
        return this.#start(win, m);
      case 'step':
        return this.#step(win, m);
      case 'choose':
        return this.#choose(m);
      case 'choice':
        if (!this.live.has(m.requestId) || typeof m.pick !== 'string') return;
        this.live.get(m.requestId).clock.enter('checks'); // Yes builds it, No ends it
        this.broadcast({ type: 'androidChoice', requestId: m.requestId, pick: m.pick.slice(0, 40) });
        return this.#working(this.live.get(m.requestId));
      case 'done':
        return this.#end(m, false);
      case 'error':
        return this.#end(m, true);
    }
  }

  #start(win, m) {
    const pkg = typeof m.pkg === 'string' ? m.pkg : '';
    if (!PACKAGE.test(pkg)) return;
    const prev = this.live.get(m.requestId);
    const t = prev ?? { requestId: m.requestId, appId: androidAppId(pkg), name: clip(m.name, 80) || pkg, text: clip(m.text, 4000), summary: clip(m.summary, 120), owner: null, abort: null, clock: new journal.Phases('prepare'), undo: m.undo === true };
    t.owner = win;
    t.orphan = false;
    if (m.summary) t.summary = clip(m.summary, 120);
    this.live.set(m.requestId, t);
    // A reconnect re-sending a turn already known: nothing new to tell.
    if (!prev) this.#working(t);
  }

  #working(t) {
    if (!t) return;
    this.broadcast({ type: 'started', requestId: t.requestId, appId: t.appId, name: t.name, text: t.text, summary: t.summary, isNew: false });
  }

  #step(win, m) {
    const t = this.live.get(m.requestId);
    if (!t) return;
    if (m.detached) t.clock.enter('asking'); // Android's installer, and the person in front of it
    t.owner = m.detached ? null : win;
    t.orphan = false;
    const summary = clip(m.summary, 120);
    if (!summary || summary === t.summary) return;
    t.summary = summary;
    this.broadcast({ type: 'tool', requestId: t.requestId, summary });
  }

  #choose(m) {
    const t = this.live.get(m.requestId);
    if (!t || !Array.isArray(m.options)) return;
    t.clock.enter('asking');
    const options = m.options.filter((o) => o && typeof o.pick === 'string' && typeof o.label === 'string').slice(0, 4).map((o) => ({ pick: o.pick.slice(0, 40), label: o.label.slice(0, 40) }));
    // The list of what a change adds is never cut short: past the limit it can only be refused.
    const whole = String(m.question ?? '').trim().length <= MAX_QUESTION;
    this.broadcast({ type: 'choose', requestId: t.requestId, appId: t.appId, question: clip(m.question, MAX_QUESTION), options: whole ? options : options.filter((o) => o.pick === 'no') });
  }

  #end(m, failed) {
    let t = this.live.get(m.requestId);
    if (!t) {
      // Ended after hatchd restarted (Android's installer answered later): tell everyone it ran,
      // so its line and ring end the same way.
      const pkg = typeof m.pkg === 'string' ? m.pkg : '';
      if (!PACKAGE.test(pkg)) return;
      t = { requestId: m.requestId, appId: androidAppId(pkg), name: clip(m.name, 80) || pkg, text: clip(m.text, 4000), summary: '' };
      this.#working(t);
    }
    this.live.delete(m.requestId);
    if (failed) {
      const code = /^[a-z][a-z-]*$/.test(m.code ?? '') ? m.code : 'copy-failed';
      const reason = clip(m.message, 300) || 'the phone did not say why';
      this.#noted(t, { outcome: 'failed', code, reason });
      // retry: the app's first copy failed, so there is no copy to open: its line offers Try again.
      this.broadcast({ type: 'error', requestId: t.requestId, appId: t.appId, name: t.name, message: clip(m.message, 300) || "That didn't work.", why: m.why === 'checks' ? 'checks' : null, ...journal.why(code, reason, 'an error message'), ...(m.retry === true ? { retry: true } : null) });
      return;
    }
    const commit = typeof m.commit === 'string' && /^[0-9a-f]{6,64}$/.test(m.commit) ? m.commit : null;
    this.#noted(t, m.stopped === true ? { outcome: 'stopped' } : { outcome: commit || t.undo ? 'done' : 'answered', ...(commit ? { commit } : null) });
    this.broadcast({ type: 'done', requestId: t.requestId, appId: t.appId, name: t.name, commit, answer: clip(m.answer, 1000), stopped: m.stopped === true, ...(m.line ? { line: clip(m.line, 120) } : {}) });
  }

  #noted(t, end) {
    this.note({ kind: t.undo ? 'restore' : 'turn', app: t.appId, id: t.requestId, ...end, ...t.clock?.result() });
  }

  /** The Claude run of this turn, so Stop can end it. Returns what to call when it is over: the build comes next. */
  attach(requestId, abort) {
    const t = this.live.get(requestId);
    if (!t) return () => {};
    t.abort = abort;
    t.clock.enter('claude');
    return () => t.clock.enter('checks');
  }

  /** The bar's Stop. True when it was one of these. */
  cancel(requestId) {
    const t = this.live.get(requestId);
    if (!t) return false;
    try {
      t.abort?.abort();
    } catch {}
    this.live.delete(requestId);
    this.#noted(t, { outcome: 'stopped' });
    this.broadcast({ type: 'done', requestId, appId: t.appId, name: t.name, commit: null, stopped: true });
    return true;
  }

  /** A window closed: its turns wait graceMs to be claimed again, then stopped halfway. */
  dropWindow(win) {
    const mine = [...this.live.values()].filter((t) => t.owner === win);
    if (!mine.length) return;
    for (const t of mine) {
      t.owner = null;
      t.orphan = true;
    }
    if (this.timers) this.timers.set(() => this.interruptOrphans(), this.graceMs)?.unref?.();
  }

  interruptOrphans() {
    for (const t of [...this.live.values()]) {
      if (!t.orphan) continue;
      try {
        t.abort?.abort();
      } catch {}
      this.#end({ requestId: t.requestId, message: INTERRUPTED, code: 'interrupted' }, true);
    }
  }
}
