// Getting fixed (owner 2026-12-07, SPEC 3.3): after a Hatch update, find the
// apps the new APK broke and let Claude fix them, while the phone shows a
// clear, compiled "Fixing ..." screen instead of a broken home or app.
//
// A new APK can change the kit, native modules, React Native libraries and the
// built-in apps (defaults.mjs). The owner's edited home and their mini-apps
// were built against the old ones and may no longer build or may crash.
//
// - detect(), at start, before the built-in apps update: the APK this hatchd
//   runs in (HATCH_APK_VERSION and HATCH_APK_STAMP from EngineV2.kt; hatchd's
//   own VERSION when they are missing) against the last one seen
//   ($HATCH_PRIVATE/after-update.json). A new one: every app's commit now is
//   kept as "before the update", for "Go back to before the update".
// - run(): every app (home first) is built again and checked like a turn
//   (engine.checkApp: bundle, smoke check, UI-thread rule, a render-only
//   self-test when a client offers one). An app that fails gets one fix turn
//   (engine.fixAfterUpdate: queued like any turn, a normal change with Undo).
// - crashed(): an app that throws on screen within CRASH_WINDOW_MS of the
//   update gets the same fix, once.
// - No loops: MAX_AUTO automatic fix turns per app per update (attempts are
//   kept in the file, so a restart does not start another). After that the
//   screen offers Try again (retry), Go back to before the update (goBack)
//   and Rescue.
// - message(): {type:"updateFix", ...}, broadcast on every change and sent
//   in hello, which the screens subscribe to (live status line included).
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { bundleApp } from '../bundler/bundle.mjs';
import { config, VERSION } from './config.mjs';
import * as apps from './apps.mjs';
import * as git from './git.mjs';
import { failureLine } from './checks.mjs';
import { appLog } from './selftest.mjs';
import { S } from './strings.mjs';

/** How long after an update a crash on screen still starts a fix by itself. */
export const CRASH_WINDOW_MS = Number(process.env.HATCH_AFTER_UPDATE_WINDOW_MS || 24 * 60 * 60 * 1000);
/** Automatic fix turns per app per update. */
export const MAX_AUTO = 1;
/** How long run() waits for a client that can run self-tests (the phone connects after hatchd starts). Needs measuring on the S23. */
const WAIT_TESTER_MS = Number(process.env.HATCH_AFTER_UPDATE_WAIT_MS || 20000);

/** States shown on the screens; 'ok' items are not listed. */
export const ACTIVE = new Set(['checking', 'fixing', 'failed', 'needs']);

/** This APK: {key, version} (version is what the owner reads, the build number). */
export function currentBuild(env = process.env) {
  const code = String(env.HATCH_APK_VERSION || '').trim();
  const stamp = String(env.HATCH_APK_STAMP || '').trim();
  if (code || stamp) return { key: `apk:${code}:${stamp}`, version: code || VERSION };
  // The Termux engine passes nothing: hatchd's own version changes with each release that ships it.
  return { key: `hatchd:${VERSION}`, version: VERSION };
}

function readJson(f) {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
}

const isReceived = (id) => apps.readManifest(id)?.origin === 'received';

/**
 * Every app this checks: the owner's own apps with code, home first. Apps from
 * someone else are left alone, and so is an app whose first making never
 * finished (no index.tsx: it never worked, so an update did not break it).
 */
export function appIds() {
  let names = [];
  try {
    names = fs.readdirSync(config.apps).filter((n) => apps.ID_RE.test(n) && apps.hasEntry(n));
  } catch {}
  return names.filter((n) => !isReceived(n)).sort((a, b) => (b === 'home') - (a === 'home') || a.localeCompare(b));
}

export class AfterUpdate {
  /**
   * engine: checkApp, fixAfterUpdate, restore, busyApps, bundleSeqOf.
   * onChange(message): broadcast. blocked(): 'login' | 'limit' | null (no fix turn can run now).
   */
  constructor({ engine, file, onChange = () => {}, log = () => {}, blocked = () => null, build = currentBuild() }) {
    this.engine = engine;
    this.file = file;
    this.onChange = onChange;
    this.log = log;
    this.blocked = blocked;
    this.build = build;
    this.s = { key: null, version: null, previous: null, at: 0, before: {}, apps: {} };
    this.running = null;
    this.pending = false;
    this.unchecked = new Set(); // apps the current run has not checked yet
    this.loaded = false;
  }

  #load() {
    if (this.loaded) return;
    this.loaded = true;
    const s = readJson(this.file);
    if (!s || typeof s !== 'object') return;
    this.s = { key: s.key ?? null, version: s.version ?? null, previous: s.previous ?? null, at: Number(s.at) || 0, before: s.before || {}, apps: s.apps || {} };
    // Cut off by a restart: a fix that was running used its attempt; a check runs again.
    for (const it of Object.values(this.s.apps)) {
      if (it.state === 'fixing') Object.assign(it, { state: 'failed', why: 'interrupted', status: null });
      if (it.state === 'checking') this.pending = true;
    }
  }

  #save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.s, null, 2));
      fs.renameSync(tmp, this.file);
    } catch {}
  }

  #changed(save = true) {
    if (save) this.#save();
    try {
      this.onChange(this.message());
    } catch {}
  }

  #item(id) {
    this.s.apps[id] ??= { state: 'ok', attempts: 0 };
    return this.s.apps[id];
  }

  /** The status message the screens read. */
  message() {
    const items = Object.entries(this.s.apps)
      .filter(([, it]) => it.state !== 'ok')
      .map(([appId, it]) => ({
        appId,
        name: appId === 'home' ? 'Home' : apps.readManifest(appId)?.name ?? appId,
        state: it.state,
        why: it.why ?? null,
        status: it.status ?? null,
        requestId: it.requestId ?? null,
        attempts: it.attempts || 0,
        canGoBack: !!it.canGoBack,
        resetsAt: it.resetsAt ?? null,
        commit: it.commit ?? null,
      }));
    return { type: 'updateFix', version: this.s.version, previous: this.s.previous, at: this.s.at, items };
  }

  /** The item for one app, or null (tests and the screens' first read). */
  itemOf(id) {
    return this.s.apps[id] ?? null;
  }

  /**
   * At start, before the built-in apps update (their update is a commit, and
   * "before the update" must be before it). True when this is the first start
   * of a new APK (or an earlier run was cut off): run() should follow.
   */
  async detect() {
    this.#load();
    if (this.s.key === this.build.key) return this.pending;
    const before = {};
    for (const id of appIds()) before[id] = await git.lastCommit(id).catch(() => null);
    const previous = this.s.version;
    this.s = { key: this.build.key, version: this.build.version, previous, at: Date.now(), before, apps: {} };
    this.pending = true;
    this.log(`Hatch updated${previous ? ` from ${previous}` : ''} to ${this.build.version}: every app is checked`);
    this.#save();
    return true;
  }

  /**
   * Checks every app (home first) and starts a fix for each that fails, as
   * soon as it is found (so home's fix is first in line). Resolves
   * [{appId, ok, stage?, fixing?}] once every app is checked (fixes may still run).
   */
  run({ waitTesterMs = WAIT_TESTER_MS } = {}) {
    if (this.running) return this.running;
    this.running = this.#run(waitTesterMs).finally(() => {
      this.running = null;
      this.unchecked.clear();
    });
    return this.running;
  }

  async #run(waitTesterMs) {
    this.pending = false;
    const ids = appIds();
    for (const id of ids) this.unchecked.add(id);
    // A render-only self-test needs the phone; it connects a moment after hatchd starts.
    const until = Date.now() + waitTesterMs;
    while (!this.engine.tester?.available?.() && Date.now() < until) await new Promise((r) => setTimeout(r, 250));
    const results = [];
    for (const id of ids) {
      const it = this.#item(id);
      if (it.state === 'fixing') {
        this.unchecked.delete(id);
        results.push({ appId: id, ok: false, fixing: true });
        continue;
      }
      const was = it.state;
      Object.assign(it, { state: 'checking', status: S.updateChecking });
      this.#changed(false);
      let r;
      try {
        r = await this.engine.checkApp(id);
      } catch (e) {
        r = { ok: false, stage: 'bundle', error: String(e?.message || e) };
      }
      this.unchecked.delete(id);
      if (r.ok) {
        Object.assign(it, { state: 'ok', status: null, why: null });
        this.#changed();
        results.push({ appId: id, ok: true });
        continue;
      }
      appLog(id, `after the Hatch update ${this.s.version}: ${r.stage} failed`);
      this.log(`after update: ${id} does not work (${r.stage})`);
      // A run again (checkAfterUpdate) after a fix that failed keeps the failed screen, no new automatic try.
      if (was === 'failed' || was === 'needs') it.state = was;
      const fixing = await this.#startFix(id, describe(r), { auto: true });
      results.push({ appId: id, ok: false, stage: r.stage, fixing });
    }
    return results;
  }

  /**
   * One fix turn for appId. auto: counts against MAX_AUTO (no loops); the
   * owner's Try again does not. Returns true when a turn started.
   */
  async #startFix(id, error, { auto }) {
    const it = this.#item(id);
    it.error = String(error || '').slice(0, 4000);
    if (it.state === 'fixing') return false;
    if (auto && (it.attempts || 0) >= MAX_AUTO) {
      if (it.state !== 'failed' && it.state !== 'needs') Object.assign(it, { state: 'failed', why: 'failed', status: null });
      it.canGoBack = await this.#canGoBack(id);
      this.#changed();
      return false;
    }
    const blocked = this.blocked();
    if (blocked) {
      // Signed out or out of usage: say so; this does not use the attempt.
      Object.assign(it, { state: 'needs', why: blocked, status: null });
      it.canGoBack = await this.#canGoBack(id);
      this.#changed();
      return false;
    }
    const requestId = `update-fix-${id}-${Date.now().toString(36)}`;
    it.attempts = (it.attempts || 0) + 1;
    Object.assign(it, { state: 'fixing', why: null, status: S.updateFixing, requestId, resetsAt: null });
    this.#changed();
    appLog(id, `after the Hatch update ${this.s.version}: fix turn ${it.attempts} (${auto ? 'automatic' : 'asked'})`);
    this.engine
      .fixAfterUpdate({ appId: id, requestId, error: it.error, version: this.s.version })
      .catch((e) => ({ error: String(e?.message || e) }))
      .then(async (r) => {
        if (it.requestId !== requestId) return;
        if (r && !r.error) {
          Object.assign(it, { state: 'fixed', status: null, why: null, commit: r.commit ?? null });
          this.log(`after update: ${id} fixed${r.commit ? ` (${r.commit})` : ''}`);
        } else if (r?.needs === 'login' || r?.needs === 'limit') {
          Object.assign(it, { state: 'needs', why: r.needs, status: null, resetsAt: r.detail?.resetsAt ?? null });
          it.canGoBack = await this.#canGoBack(id);
        } else {
          Object.assign(it, { state: 'failed', why: 'failed', status: null });
          it.canGoBack = await this.#canGoBack(id);
          this.log(`after update: ${id} not fixed: ${failureLine(r?.error)}`);
        }
        this.#changed();
      });
    return true;
  }

  /**
   * The app threw on screen (a render report that failed, or a crash screen).
   * Within CRASH_WINDOW_MS of the update and with no automatic try used yet:
   * the same fix, once. Returns true when a fix started.
   */
  async crashed(appId, error, seq = null) {
    this.#load();
    if (!this.s.key || !this.s.at || Date.now() - this.s.at > CRASH_WINDOW_MS) return false;
    if (!apps.ID_RE.test(String(appId)) || !apps.isApp(appId) || isReceived(appId)) return false;
    // A turn on the app is running: its own checks and fix rounds deal with it.
    if (this.engine.busyApps?.().has(appId)) return false;
    // A report about a build older than the last one hatchd made (the old APK's bundle).
    const last = this.engine.bundleSeqOf?.(appId);
    if (seq != null && last != null && Number(seq) < last) return false;
    // The run has not checked this app yet: it will, against the new host.
    if (this.unchecked.has(appId)) return false;
    const it = this.#item(appId);
    if (it.state === 'fixing' || it.state === 'checking') return false;
    return this.#startFix(appId, `It crashed on the screen:\n${String(error || 'unknown error').slice(0, 3000)}`, { auto: true });
  }

  /** "Try again" on the screen: one more fix turn, asked by the owner. */
  async retry(appId) {
    this.#load();
    if (!apps.isApp(appId)) return false;
    const it = this.#item(appId);
    return this.#startFix(appId, it.error || 'It still does not work after the update.', { auto: false });
  }

  /**
   * "Go back to before the update": the app as it was at its last commit before
   * the update, when that commit exists, differs from now and still builds
   * (checked in a scratch folder first). A normal Go back, with Undo.
   * Resolves {ok, commit?, reason?}.
   */
  async goBack(appId, requestId) {
    this.#load();
    const target = this.s.before?.[appId];
    if (!target) return { ok: false, reason: 'nothing before the update' };
    if (await this.#sameAs(appId, target)) return { ok: false, reason: 'already as it was before the update' };
    if (!(await this.#buildsAt(appId, target))) return { ok: false, reason: 'the version before the update does not build any more' };
    const it = this.#item(appId);
    await this.engine.restore({ appId, commit: target, requestId });
    Object.assign(it, { state: 'reverted', status: null, why: null, canGoBack: false });
    this.#changed();
    appLog(appId, `after the Hatch update ${this.s.version}: went back to ${target}`);
    return { ok: true, commit: target };
  }

  /** Engine messages: the live status line of each fix turn. */
  observe(msg) {
    if (!msg?.requestId) return;
    const hit = Object.values(this.s.apps).find((it) => it.state === 'fixing' && it.requestId === msg.requestId);
    if (!hit) return;
    const line = msg.type === 'fixing' ? S.fixing : msg.type === 'tool' ? msg.summary : null;
    if (!line || line === hit.status) return;
    hit.status = line;
    this.#changed(false);
  }

  async #canGoBack(appId) {
    const target = this.s.before?.[appId];
    if (!target) return false;
    if (await this.#sameAs(appId, target)) return false;
    return this.#buildsAt(appId, target).catch(() => false);
  }

  /** True when the app's committed files are the same as at `commit` (a Go back made since counts as the same). */
  async #sameAs(appId, commit) {
    const r = await git.git(['diff', '--quiet', commit, 'HEAD', '--', `${appId}/`], { allowFail: true });
    return r.ok;
  }

  /** True when the app's files at `commit` build (bundle and smoke check) in a scratch folder. */
  async #buildsAt(appId, commit) {
    // Same depth as apps/<id>, so relative paths resolve the same way.
    const tmp = path.join(config.root, '.goback', appId);
    fs.rmSync(tmp, { recursive: true, force: true });
    try {
      const list = await git.git(['ls-tree', '-r', '--name-only', commit, '--', `${appId}/`], { allowFail: true });
      if (!list.ok) return false;
      const files = list.stdout.split('\n').filter((f) => f && !f.startsWith(`${appId}/dist/`) && !f.startsWith(`${appId}/.hatch/`));
      if (!files.some((f) => f === `${appId}/app.json`)) return false;
      for (const f of files) {
        const data = await blobAt(commit, f);
        if (data == null) return false;
        const dest = path.join(tmp, f.slice(appId.length + 1));
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, data);
      }
      await bundleApp(tmp);
      return true;
    } catch {
      return false;
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
}

function blobAt(commit, file) {
  return new Promise((resolve) =>
    execFile('git', ['-c', 'safe.directory=*', 'show', `${commit}:${file}`], { cwd: config.apps, encoding: 'buffer', maxBuffer: 16 * 1024 * 1024 }, (err, stdout) => resolve(err ? null : stdout))
  );
}

/** What Claude is told about a failed check. */
function describe(r) {
  const what = r.stage === 'render' ? 'It threw an error when it opened' : r.stage === 'test' ? 'A test run found errors' : r.stage === 'worklets' ? 'It breaks the UI-thread rule' : 'It could not be built';
  return `${what}:\n${String(r.error || '').slice(0, 3800)}`;
}
