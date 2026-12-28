// Which version of an app is on screen, and when the next one comes in (SPEC 6.2
// Reloading). One per app window; MiniAppHost and HomeHost draw what it says.
//
//   - The same code again (a rebuild, a changed .json): nothing happens on screen.
//   - The person is in the middle of something (packages/kit/src/busy.ts): the
//     version waits for a calm moment, for the app to leave the screen, or for a
//     tap on the bar's line. Someone who waits and watches sees it at once.
//   - It comes in under the screen that is there (packages/kit/src/keep.tsx). If it
//     breaks on what was there, it starts once from the beginning; if it breaks
//     again, the last good version comes back with what the person had.
//
// Pure (no react-native), so it runs under `bun test`.
import type { Inst, Keeper, Version } from '../../../packages/kit/src/keep';

export type Code = { code: string; denied?: Set<string> };
export type Evaluated = { Component: unknown; evalMs: number; seq: number | null; version: Version };
export type Shown<A extends Evaluated> = { app: A; /** Changes only when the app starts again. */ epoch: number; /** Changes with every version. */ swap: number };

export type Deps<A extends Evaluated> = {
  keeper: Keeper;
  /** Runs the code. `fresh`: nothing of the version on screen is used. Throws what it throws. */
  evaluate(c: Code, fresh: boolean): A;
  draw(s: Shown<A>): void;
  /** For hatchd: how this build did. `held`: ready, waiting for a calm moment. */
  /** `waitedMs`: how long it waited for that moment. */
  report(r: { ok: boolean; held?: boolean; error?: Error; seq: number | null; waitedMs?: number }): void;
  /** A version is in and has run SETTLE_MS without an error. */
  settled?(): void;
  /** Nothing to go back to. */
  failed(e: Error, stage: 'load' | 'render'): void;
  /** Just before a change of version: the picture and the places of the old one. */
  before?(rebuilt: boolean): Promise<void>;
  busyUntil(): number;
  onBusy(fn: () => void): () => void;
  /** A version waits (or no longer). */
  held?(on: boolean): void;
  /** Same code, new build. */
  same?(): void;
};

/** A build counts as good once it has run this long without an error. */
export const SETTLE_MS = 1000;
/** A version that waits longer than this is said to wait: hatchd tests it off screen, the bar has its line. */
export const HELD_MS = 1500;

/** The code without hatchd's "// hatch-bundle <seq>" first line, which changes with every build. */
export const codeKey = (code: string) => code.replace(/^\/\/ hatch-bundle \d+\n/, '');
const seqOf = (code: string) => {
  const m = /^\/\/ hatch-bundle (\d+)/.exec(code);
  return m ? Number(m[1]) : null;
};
const workerOf = (code: string) => /^\/\/ hatch-worker (\w+)$/m.exec(code.slice(0, 200))?.[1] ?? null;
const toError = (e: unknown) => (e instanceof Error ? e : new Error(String(e)));

export class Versions<A extends Evaluated> {
  private shown: (Shown<A> & { c: Code }) | null = null;
  private good: Code | null = null;
  private trial: { c: Code; clean: boolean; picture: Inst | null; seq: number | null; waitedMs?: number } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private waiting: { c: Code; since: number; stop(): void } | null = null;
  private turn = 0;
  private offered: string | null = null;
  /** Put away (rest): what the person had, in case the same code breaks on the way back. */
  private resting: { picture: Inst } | null = null;
  private epoch = 0;
  private swap = 0;

  constructor(private d: Deps<A>) {}

  get keeper(): Keeper {
    return this.d.keeper;
  }

  /** A build to show. `clean`: from the beginning, at once (the first one, Try again, or the app asked). */
  async offer(c: Code, clean = false): Promise<void> {
    // Told twice about one build that waits, is on its way or broke: the second time changes nothing.
    if (!clean && c.code === this.offered && c.code !== this.shown?.c.code) return;
    this.offered = c.code;
    this.wake(); // a new version goes under the screen, so there has to be one
    const since = this.waiting?.since; // a newer one takes its place in the wait
    this.unwait();
    const s = this.shown;
    if (clean || !s) return this.bring(c, true);
    if (codeKey(c.code) === codeKey(s.c.code)) {
      s.c = c;
      if (this.trial) this.trial.seq = seqOf(c.code);
      else this.d.report({ ok: true, seq: seqOf(c.code) });
      return this.d.same?.();
    }
    if (this.d.busyUntil() <= Date.now()) return this.bring(c, false, null, since);
    this.wait(c, since);
  }

  /** The code on screen, when nothing about it is in the balance; else null. */
  get calm(): string | null {
    return this.shown && !this.trial && !this.waiting && !this.resting ? this.shown.c.code : null;
  }

  /** The screen of a hidden app goes; the host draws nothing after this. False: it stays. */
  rest(): boolean {
    if (this.calm === null || !this.d.keeper.whole()) return false;
    this.resting = { picture: this.d.keeper.picture() };
    this.d.keeper.rest();
    return true;
  }

  /** It comes back where the person was. If it breaks on that, it starts from the beginning, as a new version would. */
  wake() {
    const r = this.resting;
    const s = this.shown;
    if (!r || !s) return;
    this.resting = null;
    this.d.keeper.wake();
    this.trial = { c: s.c, clean: false, picture: r.picture, seq: null };
    this.shown = { ...s, epoch: ++this.epoch, swap: ++this.swap };
    this.d.draw(this.shown);
    this.timer = setTimeout(() => {
      this.trial = null;
      this.d.keeper.settle();
    }, SETTLE_MS);
  }

  /** The waiting version, now: the app left the screen, or the person asked for it. */
  now() {
    const w = this.waiting;
    if (!w) return;
    this.unwait();
    void this.bring(w.c, false, null, w.since);
  }

  /** An error from the app's code. True when it is dealt with; false: a settled app broke, or nothing works. */
  error(e: Error): boolean {
    const t = this.trial;
    if (!t) {
      this.stopTimer();
      this.shown = null;
      return false;
    }
    this.stopTimer();
    this.trial = null;
    if (!t.clean) {
      void this.bring(t.c, true, t.picture);
      return true;
    }
    this.d.report({ ok: false, error: e, seq: t.seq });
    if (this.back(t)) return true;
    this.shown = null;
    this.d.failed(e, 'render');
    return true;
  }

  /** The window closes. */
  end() {
    this.turn++;
    this.offered = null;
    this.unwait();
    this.stopTimer();
    this.trial = null;
    this.shown = null;
    this.resting = null;
    this.d.keeper.end();
  }

  private back(t: { c: Code; picture: Inst | null }): boolean {
    const g = this.good;
    if (!g || codeKey(g.code) === codeKey(t.c.code)) return false;
    let app: A;
    try {
      app = this.d.evaluate(g, true);
    } catch {
      return false;
    }
    this.good = null; // if it breaks too, there is nothing left to go back to
    this.put(g, app, t.picture ? { from: t.picture } : 'clean');
    this.timer = setTimeout(() => {
      this.good = g;
      this.d.keeper.settle();
    }, SETTLE_MS);
    return true;
  }

  private async bring(c: Code, clean: boolean, picture: Inst | null = null, since?: number): Promise<void> {
    const turn = ++this.turn;
    const waitedMs = since === undefined ? undefined : Date.now() - since;
    const { keeper } = this.d;
    // Its worker runs the old worker code: everything starts again, with what the person had.
    const again = !clean && !!this.shown && workerOf(c.code) !== workerOf(this.shown.c.code);
    let app: A;
    try {
      app = this.evaluate(c, clean || again, !clean);
    } catch (e) {
      this.d.report({ ok: false, error: toError(e), seq: seqOf(c.code) });
      // A bundle that does not load never replaces one that works.
      if (picture && this.back({ c, picture })) return;
      if (!this.shown || picture) {
        this.shown = null;
        this.d.failed(toError(e), 'load');
      }
      return;
    }
    if (this.shown && !picture) {
      await this.d.before?.(clean || again || keeper.rebuilds(app.version)).catch(() => {});
      if (turn !== this.turn) return keeper.drop(app.version); // a newer one came, or the window closed
    }
    this.stopTimer();
    const had = picture ?? (this.shown && !clean ? keeper.picture() : null);
    this.trial = { c, clean: clean || again, picture: had, seq: seqOf(c.code), waitedMs };
    this.put(c, app, clean ? 'clean' : again && had ? { from: had } : 'keep');
    this.timer = setTimeout(() => {
      const { seq = null, waitedMs } = this.trial ?? {};
      this.trial = null;
      this.good = c;
      keeper.settle();
      this.d.report({ ok: true, seq, waitedMs });
      this.d.settled?.();
    }, SETTLE_MS);
  }

  private evaluate(c: Code, fresh: boolean, retry: boolean): A {
    try {
      return this.d.evaluate(c, fresh);
    } catch (e) {
      if (fresh || !retry) throw e;
      return this.d.evaluate(c, true); // it may have tripped over a kept value
    }
  }

  private put(c: Code, app: A, how: 'keep' | 'clean' | { from: Inst }) {
    this.d.keeper.show(app.version, how);
    if (how !== 'keep') this.epoch++;
    this.shown = { app, c, epoch: this.epoch, swap: ++this.swap };
    this.d.draw(this.shown);
  }

  private wait(c: Code, since = Date.now()) {
    let calm: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      clearTimeout(calm);
      const left = this.d.busyUntil() - Date.now();
      if (left <= 0) this.now();
      else if (left < Infinity) calm = setTimeout(look, left);
    };
    const said = setTimeout(() => {
      this.d.report({ ok: true, held: true, seq: seqOf(c.code), waitedMs: Date.now() - since });
      this.d.held?.(true);
    }, HELD_MS);
    const off = this.d.onBusy(look);
    this.waiting = {
      c,
      since,
      stop: () => {
        clearTimeout(calm);
        clearTimeout(said);
        off();
        this.d.held?.(false);
      },
    };
    look();
  }

  private unwait() {
    const w = this.waiting;
    this.waiting = null;
    w?.stop();
  }

  private stopTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
