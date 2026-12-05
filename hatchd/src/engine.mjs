// The turn pipeline (SPEC 4.2 "After every turn") and the queue rules
// (SPEC 4.1, 4.3): one turn at a time per app, at most 2 apps working.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { bundleApp } from '../bundler/bundle.mjs';
import { config } from './config.mjs';
import { WarmPool } from './claude.mjs';
import * as apps from './apps.mjs';
import * as git from './git.mjs';
import { classify } from './classify.mjs';
import { smokeCheck } from './smoke.mjs';
import { S, stepLine } from './strings.mjs';

const firstLine = (s) => String(s || '').split('\n').find((l) => l.trim())?.trim() ?? '';

export class Engine {
  constructor(emit) {
    this.emit = emit; // (msg) => void, broadcasts to clients
    this.pool = new WarmPool();
    this.appQueues = new Map(); // appId -> tail promise
    this.reserved = new Set(); // new app ids picked but not on disk yet
    this.working = 0;
    this.waiters = [];
    this.turns = new Map(); // requestId -> turn state
    this.open = new Map(); // appId -> watcher
    this.renderWaits = new Map(); // appId -> resolve
    this.limitedUntil = 0;
  }

  // ---- queueing -------------------------------------------------------

  async #slot(requestId) {
    if (this.working < config.maxWorking) {
      this.working++;
      wakeLock(this.working);
      return;
    }
    this.emit({ type: 'tool', requestId, summary: S.queuedBusy, queued: true });
    await new Promise((r) => this.waiters.push(r));
    this.working++;
  }

  #release() {
    this.working--;
    if (!this.waiters.length) wakeLock(this.working);
    const next = this.waiters.shift();
    if (next) next();
  }

  /** Runs `job` after earlier turns for the same app; at most maxWorking at once. */
  #enqueue(appId, requestId, job) {
    const prev = this.appQueues.get(appId) || Promise.resolve();
    const busy = this.appQueues.has(appId);
    if (busy) this.emit({ type: 'tool', requestId, summary: S.queued, queued: true });
    const run = prev
      .catch(() => {})
      .then(async () => {
        await this.#slot(requestId);
        try {
          return await job();
        } finally {
          this.#release();
        }
      });
    const tail = run.catch(() => {});
    this.appQueues.set(appId, tail);
    tail.then(() => {
      if (this.appQueues.get(appId) === tail) this.appQueues.delete(appId);
    });
    return run;
  }

  // ---- prompts --------------------------------------------------------

  /** {type:"prompt", appId|null, text, pick?, requestId} */
  async prompt({ appId, text, pick, requestId }) {
    text = String(text || '').trim();
    if (!text) return this.emit({ type: 'error', requestId, message: S.couldntReach });
    if (Date.now() < this.limitedUntil) {
      return this.emit({ type: 'needs', requestId, kind: 'limit', detail: { resetsAt: this.limitedUntil } });
    }
    let target = appId;
    let isNew = false;
    let name = null;
    let classifyMs = 0;
    if (!target) {
      // On home: new app, home screen, or ask (SPEC 4.0).
      const c = pick === 'new' || pick === 'home' ? { target: pick, name: null } : await classify(text);
      classifyMs = c.ms || 0;
      if (c.target === 'error') {
        if (c.login) return this.emit({ type: 'needs', requestId, kind: 'login' });
        return this.emit({ type: 'error', requestId, message: S.couldntReach });
      }
      if (c.target === 'ask') {
        return this.emit({
          type: 'choose',
          requestId,
          text,
          question: S.chooseQuestion,
          options: [
            { pick: 'new', label: S.chooseNew },
            { pick: 'home', label: S.chooseHome },
          ],
        });
      }
      if (c.target === 'home') target = 'home';
      else {
        isNew = true;
        name = c.name || apps.guessName(text);
        target = apps.newAppId(name, (id) => this.reserved.has(id));
        this.reserved.add(target);
      }
    } else if (!apps.ID_RE.test(target) || (!apps.isApp(target) && target !== 'home')) {
      return this.emit({ type: 'error', requestId, message: S.couldntReach });
    }

    const turn = { requestId, appId: target, text, isNew, name, cancelled: false, fixed: false, firstBundle: false };
    this.turns.set(requestId, turn);
    this.emit({
      type: 'started',
      requestId,
      appId: target,
      isNew,
      name: name ?? apps.readManifest(target)?.name ?? target,
      summary: isNew ? S.newApp(name) : S.start,
      classifyMs,
    });
    if (isNew) {
      // Placeholder icon right away; Claude rewrites app.json first thing.
      apps.writePlaceholder(target, name);
      this.reserved.delete(target);
      this.emit({ type: 'appCreated', requestId, appId: target, name });
    }
    return this.#enqueue(target, requestId, () => this.#runTurn(turn)).finally(() => this.turns.delete(requestId));
  }

  #promptFor(turn) {
    if (turn.isNew) {
      return (
        `Make a new Hatch mini-app in this folder (app id "${turn.appId}"). The person asked:\n\n${turn.text}\n\n` +
        `app.json already exists with a guessed name ("${turn.name}"): update it first (name, icon, color), then write index.tsx, then NOTES.md.`
      );
    }
    if (turn.appId === 'home') return `This is the home screen app. The person asked:\n\n${turn.text}`;
    return turn.text;
  }

  async #runTurn(turn) {
    const { appId, requestId } = turn;
    const dir = apps.appDir(appId);
    fs.mkdirSync(dir, { recursive: true });
    apps.appendChat(appId, { role: 'user', text: turn.text, requestId });
    const t0 = Date.now();
    let answer = '';
    try {
      answer = await this.#claudeTurn(turn, this.#promptFor(turn));
      if (turn.cancelled) return this.#stopped(turn);

      // 1. bundle; 2. auto-fix once on a bundle or first-render error (SPEC 4.2).
      let check = await this.#bundleAndCheck(turn);
      if (!check.ok && !turn.fixed && !turn.cancelled) {
        turn.fixed = true;
        this.emit({ type: 'tool', requestId, summary: S.fixing, fixing: true });
        apps.appendChat(appId, { role: 'step', text: 'Fixed a small problem', requestId });
        await this.#claudeTurn(turn, this.#fixPrompt(appId, check));
        if (turn.cancelled) return this.#stopped(turn);
        check = await this.#bundleAndCheck(turn);
      }
      if (!check.ok) {
        // The working bundle stays in place; keep the source as Claude left it
        // only if there was no working version before, so Undo still makes sense.
        // Back to the last committed version (a new app that never worked is removed).
        await git.discard(appId);
        apps.appendChat(appId, { role: 'error', text: check.error, requestId });
        this.emit({ type: 'error', requestId, appId, message: S.gaveUp, detail: check.error });
        return;
      }

      // 3. commit, with the prompt as the message; 4. Done.
      const commit = await git.commitPaths([`${appId}/`, 'PREFERENCES.md'], turn.text);
      const s = apps.session(appId);
      if (!s.started) apps.saveSession(appId, { ...s, started: true });
      apps.appendChat(appId, { role: 'assistant', text: answer, requestId, commit });
      this.emit({
        type: 'done',
        requestId,
        appId,
        commit,
        isNew: turn.isNew,
        name: apps.readManifest(appId)?.name ?? appId,
        answer: firstLine(answer),
        ms: Date.now() - t0,
      });
    } catch (e) {
      if (turn.cancelled) return this.#stopped(turn);
      apps.appendChat(appId, { role: 'error', text: String(e?.message || e), requestId });
      if (e?.needs) return this.emit({ type: 'needs', requestId, kind: e.needs, detail: e.detail || null });
      this.emit({ type: 'error', requestId, appId, message: S.couldntReach, detail: String(e?.message || e) });
    }
  }

  async #stopped(turn) {
    await git.discard(turn.appId).catch(() => {});
    if (fs.existsSync(apps.appDir(turn.appId))) await this.#bundle(turn.appId).catch(() => {});
    apps.appendChat(turn.appId, { role: 'stopped', requestId: turn.requestId });
    this.emit({ type: 'done', requestId: turn.requestId, appId: turn.appId, commit: null, stopped: true });
  }

  #fixPrompt(appId, check) {
    const log = apps.logTail(appId);
    return (
      `Your change did not work: ${check.stage === 'render' ? 'the app threw an error when it opened' : 'the app could not be built'}.\n\n` +
      `${check.error}\n\n` +
      (log ? `Last lines of /sdcard/Hatch/logs/${appId}.log:\n${log}\n\n` : '') +
      `Fix it with the smallest change that keeps what the person asked for. Do not reply about the error; say what the app does now.`
    );
  }

  /** One claude turn on the app's warm process; streams text and steps to the client. */
  async #claudeTurn(turn, text) {
    const { appId, requestId } = turn;
    const s = apps.session(appId);
    const proc = this.pool.get(appId, apps.appDir(appId), s);
    turn.proc = proc;
    let lastLine = '';
    let answer = '';
    const writes = new Set();
    const pending = new Map();
    const started = Date.now();
    const warm = proc.alive;
    const result = await proc.run(text, (ev) => {
      if (ev.kind === 'text') {
        answer += (answer ? '\n' : '') + ev.text;
        this.emit({ type: 'text', requestId, delta: ev.text });
      } else if (ev.kind === 'tool') {
        pending.set(ev.id, ev);
        const line = stepLine(ev);
        this.emit({ type: 'tool', requestId, summary: line ?? lastLine, step: ev.name });
        if (line && line !== lastLine) apps.appendChat(appId, { role: 'step', text: line, requestId });
        if (line) lastLine = line;
      } else if (ev.kind === 'toolResult') {
        const tool = pending.get(ev.id);
        pending.delete(ev.id);
        if (tool && /^(Write|Edit|MultiEdit|Bash)$/.test(tool.name) && !ev.isError) {
          writes.add(tool.input?.file_path);
          this.#scheduleLiveBundle(turn);
        }
      } else if (ev.kind === 'login') {
        turn.needs = { needs: 'login' };
      } else if (ev.kind === 'limit') {
        this.limitedUntil = ev.resetsAt || Date.now() + 15 * 60 * 1000;
        turn.needs = { needs: 'limit', detail: { resetsAt: ev.resetsAt } };
      }
    });
    turn.timing = { ...(turn.timing || {}), [`turn${turn.fixed ? 'Fix' : ''}Ms`]: Date.now() - started, warm };
    if (result.isError) {
      const err = new Error(result.text || 'claude reported an error');
      if (turn.needs) Object.assign(err, turn.needs);
      else if (/not logged in|\/login/i.test(result.text)) err.needs = 'login';
      throw err;
    }
    if (!s.started) apps.saveSession(appId, { ...s, started: true });
    return answer || result.text;
  }

  // ---- bundling -------------------------------------------------------

  async #bundle(appId, extra = {}) {
    const r = await bundleApp(apps.appDir(appId), { verify: smokeCheck });
    this.emit({ type: 'bundled', appId, ms: r.ms, bytes: r.bytes, ...extra });
    return r;
  }

  /** Bundles (only a bundle that passes the smoke check is written), then waits briefly for the phone's first-render report. */
  async #bundleAndCheck(turn) {
    const { appId } = turn;
    if (!apps.hasEntry(appId)) return { ok: false, stage: 'bundle', error: 'app.json or index.tsx is missing' };
    const waitRender = this.#waitRender(appId, turn);
    try {
      await this.#bundle(appId, { final: true });
    } catch (e) {
      waitRender.cancel();
      return { ok: false, stage: 'bundle', error: String(e?.message || e).slice(0, 4000) };
    }
    if (turn.isNew && !turn.firstBundle) {
      turn.firstBundle = true;
      this.emit({ type: 'appReady', requestId: turn.requestId, appId });
    }
    const report = await waitRender.promise;
    if (report && !report.ok) return { ok: false, stage: 'render', error: report.error || 'render failed' };
    return { ok: true };
  }

  /**
   * Waits for the next {ok, error} render report for appId (null after
   * renderWaitMs). Only when the phone has the app open, or is about to open
   * it because this turn made it.
   */
  #waitRender(appId, turn) {
    if (!this.open.has(appId) && !turn.isNew) return { promise: Promise.resolve(null), cancel() {} };
    let timer;
    const promise = new Promise((resolve) => {
      timer = setTimeout(() => {
        this.renderWaits.delete(appId);
        resolve(null);
      }, config.renderWaitMs);
      this.renderWaits.set(appId, (r) => {
        clearTimeout(timer);
        this.renderWaits.delete(appId);
        resolve(r);
      });
    });
    return {
      promise,
      cancel: () => {
        clearTimeout(timer);
        this.renderWaits.delete(appId);
      },
    };
  }

  /** {type:"rendered", appId, ok, error?} from the host after a (re)load. */
  rendered({ appId, ok, error }) {
    const r = this.renderWaits.get(appId);
    if (r) r({ ok: !!ok, error });
  }

  /** While Claude writes files, try a bundle so the app appears (and changes) as it is built. */
  #scheduleLiveBundle(turn) {
    clearTimeout(turn.liveTimer);
    turn.liveTimer = setTimeout(async () => {
      if (turn.cancelled || !apps.hasEntry(turn.appId)) return;
      try {
        const prevOk = fs.existsSync(path.join(apps.appDir(turn.appId), 'dist', 'app.js'));
        await this.#bundle(turn.appId);
        if (turn.isNew && !turn.firstBundle && !prevOk) {
          turn.firstBundle = true;
          this.emit({ type: 'appReady', requestId: turn.requestId, appId: turn.appId });
        }
      } catch {
        // Mid-turn files are often incomplete; the end-of-turn bundle decides.
      }
    }, 300);
  }

  // ---- open apps: watch mode (SPEC 6.2) -------------------------------

  openApp(appId) {
    if (!apps.isApp(appId) || this.open.has(appId)) return;
    let timer = null;
    const dir = apps.appDir(appId);
    let watcher;
    try {
      watcher = fs.watch(dir, { recursive: true }, (_ev, file) => {
        const f = String(file || '');
        if (!f || /^(dist|\.hatch|node_modules)(\/|$)/.test(f) || f.startsWith('.')) return;
        if (!/\.(tsx?|jsx?|json)$/.test(f)) return;
        if ([...this.turns.values()].some((t) => t.appId === appId)) return; // the turn bundles
        clearTimeout(timer);
        timer = setTimeout(async () => {
          try {
            await this.#bundle(appId);
          } catch (e) {
            this.emit({ type: 'bundleError', appId, message: String(e?.message || e).slice(0, 2000) });
          }
        }, 150);
      });
    } catch {
      return;
    }
    this.open.set(appId, { close: () => (clearTimeout(timer), watcher.close()) });
  }

  closeApp(appId) {
    this.open.get(appId)?.close();
    this.open.delete(appId);
  }

  // ---- other requests -------------------------------------------------

  cancel(requestId) {
    const t = this.turns.get(requestId);
    if (!t) return false;
    t.cancelled = true;
    if (t.proc) this.pool.drop(t.appId);
    return true;
  }

  async restore({ appId, commit, requestId }) {
    return this.#enqueue(appId, requestId, async () => {
      const { existed } = await git.restoreTo(appId, commit);
      if (existed) {
        await this.#bundle(appId).catch((e) => this.emit({ type: 'bundleError', appId, message: String(e?.message || e) }));
      } else {
        this.pool.drop(appId);
      }
      const label = existed ? `Go back to ${commit}` : `Remove ${appId}`;
      const made = await git.commitPaths([`${appId}/`], label);
      if (existed) apps.appendChat(appId, { role: 'restore', commit: made, to: commit });
      this.emit({ type: 'restored', requestId, appId, commit: made, to: commit, removed: !existed });
    });
  }

  newConversation(appId) {
    this.pool.drop(appId);
    return apps.newConversation(appId);
  }

  shutdown() {
    this.pool.stopAll();
    for (const id of [...this.open.keys()]) this.closeApp(id);
  }
}

/**
 * Keeps the phone's CPU awake while any turn runs (Termux's wake lock; a
 * no-op off Termux). Taken when the first turn starts, released after the last.
 */
let locked = false;
function wakeLock(working) {
  const want = working > 0;
  if (want === locked || !process.env.TERMUX_VERSION) return;
  locked = want;
  try {
    const p = spawn(want ? 'termux-wake-lock' : 'termux-wake-unlock', [], { stdio: 'ignore', detached: true });
    p.on('error', () => {});
    p.unref();
  } catch {}
}
