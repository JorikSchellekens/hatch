#!/usr/bin/env node
// hatchd: the Hatch engine daemon (SPEC 4.3). ws://127.0.0.1:7457, token auth.
//
// Client -> hatchd (first message must be hello):
//   {type:"hello", token}
//   {type:"prompt", appId|null, text, pick?, requestId, target?, style?, takeOut?} (target: point-at {component, label, props, source};
//                                         style "chat": a reply typed in a conversation, the turn stays a chat;
//                                         takeOut: the commit History's Remove takes out, for Claude only)
//   No guessing before the turn (owner 2026-12-07): on home the words are one turn of the Hatch agent
//   (appId "home"), inside an app one turn of that app's agent; the agent answers or changes things.
//   started has style null ("Thinking…") unless it is a reply in a chat (style "chat") or pick "new";
//   {type:"style", requestId, appId, style:"dispatch"} when the turn first writes a file; done carries
//   style ("chat": only an answer, "dispatch": something changed), created:[ids] for new apps the
//   Hatch agent made (each announced by appCreated), theme when it changed the look (appId "theme" and
//   the theme change id as commit when that was all); done/error carry closeApps:[ids] for new apps
//   that were taken away (stopped or failed checks).
//   {type:"cancel", requestId}
//   {type:"iconLook", appId, look:"lens"|"own"} -> {type:"iconLook", appId, ok}, then to all {type:"iconChanged", appId}
//   {type:"history", appId}            -> {type:"history", appId, items:[{commit,time,message}], waiting:{version,conflicts}|null}
//                                         (appId "theme": changes to theme.json)
//                                         then {type:"summary", appId, commit, summary} (broadcast) for each
//                                         older change that had no card line yet (summary.mjs backfill)
//   {type:"restore", appId, commit, requestId?} -> {type:"restored", ...}
//                                         (appId "theme", commit "<id>^": the look before that change)
//   {type:"chat", appId, start?, end?} -> {type:"chat", appId, items, turns, start?, end?}
//                                         (turns: the sheet's view, see apps.readTurns; with start and end
//                                         in ms, only what has t within [start, end]: one conversation)
//   {type:"conversations"}             -> {type:"conversations", items:[{id, appId, name, start, last, title,
//                                         turns, running, commits}]} (newest first, last 7 days, at most 30;
//                                         see apps.conversations). all:true: every one kept, at most 200
//                                         (home's Older conversations); the answer carries all:true
//   {type:"newConversation", appId}    -> {type:"newConversation", appId, ok}
//   prompt and chat take sid: a reply continues that conversation's Claude session; chat returns that conversation's turns
//   {type:"forgetApp", appId}          -> {type:"forgetApp", appId, ok, busy?, commit?}  (Forget everything)
//   {type:"fix", appId, error, requestId} (crash screen "Fix it": one turn, shown as "Fix it")
//   {type:"recent"}                    -> {type:"recent", items:[{appId,name,icon,color,time,message}]}
//   {type:"theme"}                     -> {type:"theme", theme} (current theme.json overrides)
//   {type:"login"}                     -> {type:"login", stage:"url"|"done"|"failed", url?, ok?}
//   {type:"loginCode", code}           (pasted code fallback)
//   {type:"status"}                    -> {type:"status", loggedIn, version, ...}
//   {type:"open"|"close", appId}       (watch mode while an app is on screen)
//   {type:"rendered", appId, ok, error?} (first render after a bundle)
//   {type:"ping"}                      -> {type:"pong"}
//   {type:"updateDefaults"}            -> {type:"defaultsUpdated", results} (broadcast; built-in apps follow
//                                         the APK, defaults.mjs; also run at start)
//   {type:"retryDefault", appId}       -> {type:"defaultRetried", appId, result} (broadcast; Try again on a
//                                         Hatch update that waits in Changes, defaults.mjs)
//   {type:"applySharedHome"}           -> {type:"restored", appId:"home", commit, shared:{from}} (broadcast; a home
//                                         screen the owner chose to try, sharedHome.mjs; also after defaults)
//   {type:"resetHome", requestId?}     -> {type:"restored", appId:"home", requestId, commit, to:null, reset:true} (broadcast)
//                                         or {type:"error", requestId, appId:"home", reset:true} to that client
//                                         (the rescue, SPEC 3.3: home exactly as the APK shipped it, one
//                                         change with Go back; defaults.resetToShipped)
//   {type:"checkAfterUpdate", requestId?} -> {type:"checkedAfterUpdate", requestId, results:[{appId, ok, stage?, fixing?}]}
//                                         (also broadcast with requestId null when the run at start ends)
//                                         (Getting fixed, SPEC 3.3, afterUpdate.mjs: every app built and checked
//                                         again, home first; one that fails gets a fix turn. Also run by itself
//                                         at the first start of a new APK. The updater may call it after an install.)
//   {type:"updateFix"}                 -> {type:"updateFix", version, previous, at, items:[{appId, name, state:
//                                         "checking"|"fixing"|"fixed"|"failed"|"needs"|"reverted", why, status,
//                                         requestId, attempts, canGoBack, resetsAt, commit}]} (also broadcast on
//                                         every change and sent in hello as updateFix)
//   {type:"appCrashed", appId, error, seq?} (a host shows its crash screen or safe mode; within a day of an
//                                         update this starts one fix, afterUpdate.crashed)
//   {type:"retryUpdateFix", appId}     (the Getting fixed screen's Try again: one more fix turn)
//   {type:"undoUpdate", appId, requestId?} -> {type:"restored", ...} (broadcast) or {type:"error", requestId,
//                                         appId, undoUpdate:true, message} (Go back to before the update)
//   {type:"setLook", look, requestId}  -> {type:"look", requestId, ok, commit}: knobs of theme.json from Hatch's settings (lookChange)
//   {type:"resetTheme", requestId?}    -> {type:"restored", appId:"theme", requestId, commit, to:null, reset:true, theme}
//                                         (broadcast; theme.json back to no overrides, with its own Undo)
//   {type:"data", collections:[{app, name, fields}], window?:"home"|"app"} (the records catalog: names and
//                                         field types, never values; the window can then run actions)
//   {type:"actionResult", requestId, ok, text?, error?, ms?} (the host ran an action)
//   {type:"runAction", appId, action, params?, requestId, timeoutMs?} -> {type:"actionRan", requestId, ok, text?, error?}
//                                         (run an action with no bar: automations; see actions.runAction)
//   {type:"selfTestResult", testId, report} (answer to a selfTest request, SPEC 4.4)
//   {type:"learns", appId} -> {type:"learns", appId, lines, enabled} (What Hatch learns, SPEC 4.4)
//   {type:"learnsClear", appId}; {type:"improveSet", appId, enabled} -> learns
//   {type:"improveSettings", patch?:{nightly?, autoApply?}} -> {type:"improveSettings", nightly, autoApply}
//   {type:"automations"} -> {type:"automations", items:[{id, name, on, when, trigger, app}]} (SPEC 6.9: every
//                                         rule; id is the rule's key "<app>/<id>". The switch is native now:
//                                         hatch.automations.setEnabled; automationSet answers an error)
//   {type:"rulesSync"} -> {type:"rulesSync", changed} (compile every app's rules.json again)
//   {type:"journal", limit?}           -> {type:"journal", items:[{t, v, kind, app, outcome, code?, reason?, phases?, ms?, ...}]} (journal.mjs)
//   {type:"ruleTask", requestId, appId, prompt, rule, answer?, notifications?} -> {type:"ruleTaskDone", requestId, commit?, line?, answer?, skip?, skipped?, error?}
//                                         (a rule's background Claude step, sent by Android's Rules.kt; at most 3 changes a day;
//                                         with "answer" it only reads and answers those values, ruleAsk.mjs, at most 20 a day)
//   {type:"nightly", requestId, force?, appId?} -> {type:"nightlyDone", requestId, results:[{appId, name, commit, line, error?}], skipped?}
//   {type:"warm", appId, chat?}        (the bar was touched: the request that follows finds Claude started)
//   {type:"visible", appId, visible} (this window shows the app, "home" for the home screen; showing it
//                                         clears its ready or needs line, appStatus.mjs)
//   {type:"seen", appId}               (the owner dismissed the app's ready or needs line in the bar)
//   {type:"answer", requestId, ask, pick} (the person's answer to a choose)
//   {type:"androidTurn", op, requestId, ...}  a change to an ordinary Android app, run by the window
//                                      that asked, reported as a normal turn (androidTurns.mjs)
// A hello may carry caps {selfTest:true}: that client runs self-tests
//   ({type:"selfTest", testId, appId, dir, taps, timeoutMs}, sent to it alone).
// hatchd -> client (broadcast): text, tool (summary, steps), bundled, bundleError,
//   done, error, fixing (auto-fix is starting: show Error, then "Fixing it…"),
//   needs, started, appCreated, appReady, restored, choose {requestId, appId, ask, question, options:[{pick,label}]}
//   (a running turn asks the person; also in hello's turns) and chosen {requestId, ask, pick|null},
//   appStatus {items:[{appId, name, state:"working"|"ready"|"needs", isNew, why, removed, text, t}]}
//   (also in hello: apps being worked on, ready, or needing the owner; appStatus.mjs).
//   A turn may change the owner's other apps too (owner 2026-12-07): touching {requestId, appId, from, name}
//   says another app is being changed; done and restored then carry apps:[the turn's app, ...others]
//   (one commit with a "Hatch-Apps" trailer, in each app's history as items[].apps).
// hatchd -> one client: action {requestId, appId, name, action, title, params, status, via} (run it, show the
//   result: SPEC 6.8), runAction {requestId, appId, action, params, title} (run it, no bar; reply actionResult).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { runCheckAppCli, runCheckAppsCli } from './checks.mjs';
import { WebSocketServer } from 'ws';
import { config, VERSION } from './config.mjs';
import { refreshGlyph, refreshStaleGlyphs } from './glyph.mjs';
import { authStatus, startAuth } from './claude.mjs';
import { Engine, holdWake, otherWork } from './engine.mjs';
import * as apps from './apps.mjs';
import * as usage from './usage.mjs';
import { runNightly } from './nightly.mjs';
import * as git from './git.mjs';
import * as summary from './summary.mjs';
import * as theme from './theme.mjs';
import * as data from './data.mjs';
import * as actions from './actions.mjs';
import * as rules from './rules.mjs';
import * as defaults from './defaults.mjs';
import { applySharedHome } from './sharedHome.mjs';
import { bundleApp } from '../bundler/bundle.mjs';
import { appLog } from './selftest.mjs';
import * as journal from './journal.mjs';
import { AppStatus } from './appStatus.mjs';
import { AfterUpdate } from './afterUpdate.mjs';
import { ExpiryClock, checkSet } from './expiry.mjs';
import { S } from './strings.mjs';
import { editApkCopy } from './apkCopy.mjs';
import { AndroidTurns, isAndroidApp } from './androidTurns.mjs';
import { noteOwnApps, ownAppsNoted } from './received.mjs';

// `hatchd --check-app <dir>`: checks (a) and (b) of SPEC 4.4 in a child
// process, so the TypeScript program's memory is freed when it ends.
if (process.argv[2] === '--check-app') await runCheckAppCli(process.argv[3]);
// The same for many apps, after an update (checks.mjs Checker). It never returns.
if (process.argv[2] === '--check-apps') await runCheckAppsCli();
// `hatchd --turn-tools <dir> [who]`: a turn's own tools (turnTools.mjs), a stdio MCP
// server the claude CLI starts for one app's folder. It never returns.
if (process.argv[2] === '--turn-tools') await (await import('./turnTools.mjs')).serveTurnTools(process.argv[3], process.argv[4]);

const log = (...a) => console.log(new Date().toISOString(), ...a);
// Which engine runs this hatchd: "v2" (inside Hatch, set by EngineV2.kt) or "termux".
const ENGINE = process.env.HATCH_ENGINE === 'v2' ? 'v2' : process.env.TERMUX_VERSION ? 'termux' : 'other';

function readToken() {
  try {
    return fs.readFileSync(config.tokenFile, 'utf8').trim();
  } catch {
    return null;
  }
}

function sameToken(a, b) {
  if (!a || !b) return false;
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

const clients = new Set();
const caps = new WeakMap(); // ws -> what the client offered in hello
// Windows that can run actions (they sent {type:"data"}): ws -> "home" | "app".
const runners = new Map();
actions.attachRunner({
  pick() {
    const live = [...runners.keys()].filter((w) => clients.has(w) && w.readyState === 1);
    return live.find((w) => runners.get(w) === 'home') ?? live.at(-1) ?? null;
  },
  send: (ws, msg) => send(ws, msg),
});
const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));
/** {type:"error"} to one window, with the code and reason every error has (journal.why). */
const fail = (ws, { code, reason, ...msg }) => send(ws, { type: 'error', message: reason, ...msg, ...journal.why(code, reason, 'an error message') });
const words = (e) => String(e?.message || e);
/** Apps that expire (set below). */
let expiry = null;
const broadcast = (msg) => {
  for (const ws of clients) send(ws, msg);
  // Rules live in the apps (SPEC 6.9): anything that changed the apps folder compiles them again.
  if ((msg.type === 'done' && msg.commit) || msg.type === 'restored' || msg.type === 'defaultsUpdated') {
    rules.scheduleSync();
    // An app.json "expires" may have come or gone.
    expiry?.poke();
  }
};

// Apps being worked on, ready, or needing the owner, for when they moved away (appStatus.mjs).
const status = new AppStatus({
  file: path.join(process.env.HATCH_PRIVATE || path.join(os.homedir(), '.hatch'), 'app-status.json'),
  exists: (id) => isAndroidApp(id) || apps.isApp(id),
  notify: () => statusNotify(),
  onChange: (items) => broadcast({ type: 'appStatus', items }),
  // The v2 engine (EngineV2.kt) reads these lines and posts or cancels the Android notification.
  onNotice: (n) => console.log(`@@hatch:notice ${JSON.stringify(n)}`),
}).load();

// Changes to ordinary Android apps run as turns too (androidTurns.mjs): every window and AppStatus hear them.
const androidTurns = new AndroidTurns({
  broadcast: (m) => {
    broadcast(m);
    status.observe(m);
  },
  note: journal.note,
});

/** home/ui.json status.notify: the owner can turn the notifications off by asking (default on). */
function statusNotify() {
  try {
    return JSON.parse(fs.readFileSync(path.join(config.apps, 'home', 'ui.json'), 'utf8'))?.status?.notify !== false;
  } catch {
    return true;
  }
}

const engine = new Engine((msg) => {
  if (msg.type === 'needs' && msg.kind === 'login') state.loggedIn = false;
  broadcast(msg);
  status.observe(msg);
  afterUpdate.observe(msg);
});
const state = { loggedIn: null, authMethod: null, login: null };

// Apps that expire (expiry.mjs): put away like Remove from home, without their "expires" so
// Bring back keeps them, and one quiet note (AppNotices.kt) from the engine.
expiry = new ExpiryClock({
  list: () => apps.listApps().map((a) => ({ appId: a.appId, manifest: apps.readManifest(a.appId) })),
  putAway: async (appId) => {
    const m = apps.readManifest(appId);
    if (!m) return;
    const { expires: _gone, ...rest } = m;
    fs.writeFileSync(path.join(apps.appDir(appId), 'app.json'), JSON.stringify(rest, null, 2) + '\n');
    const r = await engine.removeApp({ appId, requestId: `expire-${appId}` });
    if (!r.ok) {
      // Not removed (a turn is changing it): it keeps its expiry and is tried again later.
      fs.writeFileSync(path.join(apps.appDir(appId), 'app.json'), JSON.stringify(m, null, 2) + '\n');
      throw new Error('could not remove');
    }
    rules.scheduleSync();
    log(`expired: ${appId} put away${r.commit ? `, commit ${r.commit}` : ''}`);
    console.log(`@@hatch:notice ${JSON.stringify({ op: 'post', appId, state: 'expired', title: S.expiredTitle(m.name || appId), body: S.expiredBody })}`);
  },
  log: (...a) => log(...a),
});
// Getting fixed (SPEC 3.3): apps a Hatch update broke get a fix turn (afterUpdate.mjs).
const afterUpdate = new AfterUpdate({
  engine,
  file: path.join(process.env.HATCH_PRIVATE || path.join(os.homedir(), '.hatch'), 'after-update.json'),
  onChange: (m) => broadcast(m),
  log: (line) => log(line),
  blocked: () => (state.loggedIn === false ? 'login' : Date.now() < engine.limitedUntil ? 'limit' : null),
});
// Self-tests go to the newest client that can run them (SPEC 4.4).
engine.useTester(() => {
  const ws = [...clients].reverse().find((c) => caps.get(c)?.selfTest && c.readyState === 1);
  return ws ? (msg) => send(ws, msg) : null;
});

async function checkLogin() {
  const s = await authStatus();
  state.loggedIn = s.loggedIn;
  state.authMethod = s.authMethod;
  if (s.loggedIn) updateAfterLogin();
  log('login check:', s.loggedIn ? `signed in (${s.authMethod})` : `not signed in (${s.authMethod}${s.error ? ': ' + s.error : ''})`);
  if (!s.loggedIn) broadcast({ type: 'needs', kind: 'login' });
  return s;
}

/** `claude auth login --claudeai` (subscription login), headless. */
function startLogin() {
  if (state.login && state.login.proc.exitCode === null) {
    if (state.login.url) broadcast({ type: 'login', stage: 'url', url: state.login.url });
    return;
  }
  // BROWSER=true: never try to open a browser in Termux; Hatch opens the URL in a Custom Tab.
  const proc = startAuth(['login', '--claudeai'], { BROWSER: 'true' });
  const login = { proc, url: null, out: '' };
  state.login = login;
  // A sign-in waits minutes for its code: keep the engine in the foreground so
  // Android does not stop it while the person is in the browser.
  const release = holdWake();
  const onData = (d) => {
    login.out = (login.out + d).slice(-8000);
    const m = /https:\/\/\S+/.exec(login.out);
    if (m && !login.url) {
      login.url = m[0];
      broadcast({ type: 'login', stage: 'url', url: login.url });
    }
  };
  proc.stdout.on('data', onData);
  proc.stderr.on('data', onData);
  proc.stdin.on('error', () => {});
  const timer = setTimeout(() => proc.kill('SIGTERM'), 15 * 60 * 1000);
  proc.on('error', (e) => {
    clearTimeout(timer);
    release();
    log('login could not start:', e.message);
    broadcast({ type: 'login', stage: 'failed', ok: false });
    if (state.login === login) state.login = null;
  });
  proc.on('exit', async (code) => {
    clearTimeout(timer);
    release();
    const s = await authStatus();
    state.loggedIn = s.loggedIn;
    log('login finished, code', code, 'signed in:', s.loggedIn);
    broadcast({ type: 'login', stage: s.loggedIn ? 'done' : 'failed', ok: s.loggedIn });
    if (s.loggedIn) updateAfterLogin();
    if (state.login === login) state.login = null;
  });
}

async function handle(ws, msg) {
  switch (msg.type) {
    case 'ping':
      return send(ws, { type: 'pong', t: Date.now() });
    case 'updateDefaults':
      return void updateDefaults();
    case 'applySharedHome':
      return void sharedHome();
    case 'resetHome':
      return void resetHome(ws, msg.requestId || crypto.randomUUID());
    case 'setLook':
      return void setLook(ws, msg);
    case 'resetTheme':
      return void resetTheme(msg.requestId || crypto.randomUUID());
    case 'checkAfterUpdate': {
      await afterUpdate.detect();
      const results = await afterUpdate.run({ waitTesterMs: 0 });
      return send(ws, { type: 'checkedAfterUpdate', requestId: msg.requestId ?? null, results });
    }
    case 'updateFix':
      return send(ws, afterUpdate.message());
    case 'appCrashed':
      if (apps.ID_RE.test(String(msg.appId))) await afterUpdate.crashed(msg.appId, String(msg.error || '').slice(0, 4000), Number.isFinite(msg.seq) ? msg.seq : null);
      return;
    case 'retryUpdateFix':
      if (apps.ID_RE.test(String(msg.appId))) await afterUpdate.retry(msg.appId);
      return;
    case 'undoUpdate': {
      const requestId = msg.requestId || crypto.randomUUID();
      if (!apps.ID_RE.test(String(msg.appId))) return fail(ws, { requestId, undoUpdate: true, code: 'bad-request', reason: 'bad appId' });
      const r = await afterUpdate.goBack(msg.appId, requestId);
      if (!r.ok) {
        journal.note({ kind: 'restore', app: msg.appId, id: requestId, outcome: 'failed', code: 'no-way-back', reason: r.reason });
        fail(ws, { requestId, appId: msg.appId, undoUpdate: true, code: 'no-way-back', reason: r.reason });
      }
      return;
    }
    case 'retryDefault':
      if (!apps.ID_RE.test(String(msg.appId))) return fail(ws, { code: 'bad-request', reason: 'bad appId' });
      return void retryDefault(msg.appId);
    case 'status':
      // busy: Hatch's self-update (SelfUpdate.kt) installs only when this is false (SPEC 10).
      return send(ws, {
        type: 'status',
        version: VERSION,
        engine: ENGINE,
        loggedIn: state.loggedIn,
        authMethod: state.authMethod,
        working: engine.working,
        busy: engine.busy || startup !== null || otherWork() > 0 || !!state.nightly || !!(state.login && state.login.proc.exitCode === null),
      });
    case 'prompt':
      if (!msg.requestId) msg.requestId = crypto.randomUUID();
      // "add a glass": an app's action by its phrases, answered to this window only (SPEC 6.8).
      if (!msg.picture && engine.tryAction(msg, (m) => send(ws, m))) return;
      // "hide the names under the icons": a knob the app declared, turned here at once (knobs.mjs).
      if (!msg.picture && (await engine.tryKnob(msg))) return;
      if (state.loggedIn === false) {
        // Re-check in case the person signed in from Termux directly.
        const s = await checkLogin();
        if (!s.loggedIn) return send(ws, { type: 'needs', requestId: msg.requestId, kind: 'login' });
      }
      engine.prompt(msg, (m) => (m.type === 'action' ? send(ws, m) : broadcast(m))).catch((e) => log('prompt failed', e));
      return;
    case 'answer':
      engine.answer(msg);
      return;
    case 'cancel':
      return send(ws, { type: 'cancelled', requestId: msg.requestId, ok: androidTurns.cancel(msg.requestId) || engine.cancel(msg.requestId) });
    case 'androidTurn':
      return androidTurns.handle(ws, msg);
    case 'editApkCopy': {
      const { requestId } = msg;
      const reply = (body) => send(ws, { type: 'apkCopyEdited', requestId, ...body });
      if (ENGINE !== 'v2') return reply({ error: 'App copies need Hatch’s built-in engine.' });
      if (state.loggedIn === false && !(await checkLogin()).loggedIn) {
        return reply({ error: 'Sign in to Claude in Hatch first.' });
      }
      const release = holdWake();
      // Stop in the bar ends the Claude run of the turn it belongs to (msg.turn).
      const abort = new AbortController();
      const claudeDone = androidTurns.attach(String(msg.turn), abort);
      try {
        return reply(await editApkCopy({ ...msg, signal: abort.signal }));
      } catch (error) {
        return reply({ error: error.code ? 'This app edit is unavailable.' : error.message });
      } finally {
        claudeDone();
        release();
      }
    }
    case 'history':
      if (msg.appId === 'theme') return send(ws, { type: 'history', appId: 'theme', items: theme.history() });
    {
      const items = apps.ID_RE.test(msg.appId) ? await git.history(msg.appId) : [];
      // A Hatch update waiting for Try again (defaults.mjs): a calm note at the top of Changes.
      const waiting = apps.ID_RE.test(msg.appId) ? defaults.waitingUpdate(msg.appId) : null;
      send(ws, { type: 'history', appId: msg.appId, items, waiting });
      // Older changes have no card line yet: write them now, the sheet refreshes on each.
      summary
        .backfill(msg.appId, items, (commit, line) => broadcast({ type: 'summary', appId: msg.appId, commit, summary: line }), {
          blocked: () => Date.now() < engine.limitedUntil || state.loggedIn === false,
        })
        .catch(() => {});
      return;
    }
    case 'recent': {
      const changes = await git.lastChanges();
      const items = apps
        .listApps()
        .map((a) => ({ ...a, time: changes.get(a.appId)?.time ?? 0, message: changes.get(a.appId)?.message ?? null }))
        .sort((a, b) => b.time - a.time);
      // Removed apps that can come back ("Bring back <name>": Go back to the commit before the removal).
      const removed = await git.removedApps().catch(() => []);
      return send(ws, { type: 'recent', items, removed });
    }
    case 'removeApp': {
      // Remove from home: a commit, so it can come back (engine.mjs removeApp).
      if (!apps.ID_RE.test(String(msg.appId))) return send(ws, { type: 'removeApp', requestId: msg.requestId, appId: msg.appId, ok: false });
      const r = await engine.removeApp({ appId: msg.appId, requestId: msg.requestId }).catch(() => ({ ok: false, commit: null }));
      rules.scheduleSync(); // its rules leave with it (SPEC 6.9)
      return send(ws, { type: 'removeApp', requestId: msg.requestId, appId: msg.appId, ...r });
    }
    case 'iconLook': {
      // An old icon shown as a lens, or as it was drawn. Only this phone's look: nothing is committed or sent.
      const { appId, look } = msg;
      if (!apps.isApp(appId) || (look !== 'lens' && look !== 'own')) return send(ws, { type: 'iconLook', appId, ok: false });
      const icon = await engine.queued(appId, () => refreshGlyph(apps.appDir(appId), config.root, look));
      send(ws, { type: 'iconLook', appId, ok: !!icon?.ok });
      return broadcast({ type: 'iconChanged', appId });
    }
    case 'setExpiry': {
      // hatch.app.expire(at): the app's own lifetime, in its app.json, committed.
      const appId = String(msg.appId || '');
      const m = apps.ID_RE.test(appId) && !apps.RESERVED.has(appId) ? apps.readManifest(appId) : null;
      if (!m) return send(ws, { type: 'setExpiry', requestId: msg.requestId, ok: false, error: 'no such app' });
      const v = checkSet(msg.at);
      if (v.error) return send(ws, { type: 'setExpiry', requestId: msg.requestId, ok: false, error: v.error });
      const r = await engine
        .queued(appId, async () => {
          const now = apps.readManifest(appId) || m;
          const next = { ...now };
          if (v.expires) next.expires = v.expires;
          else delete next.expires;
          fs.writeFileSync(path.join(apps.appDir(appId), 'app.json'), JSON.stringify(next, null, 2) + '\n');
          return git.commitPaths([`${appId}/app.json`], v.expires ? `${next.name || appId} expires ${v.expires.replace('T', ' ')}` : `${next.name || appId} stays`);
        })
        .then(() => ({ ok: true }))
        .catch((e) => ({ ok: false, error: String(e?.message || e) }));
      expiry.poke();
      return send(ws, { type: 'setExpiry', requestId: msg.requestId, ...r, expires: v.expires });
    }
    case 'theme':
      return send(ws, { type: 'theme', theme: theme.readTheme() });
    case 'fix':
      if (!msg.requestId) msg.requestId = crypto.randomUUID();
      engine.fix(msg).catch((e) => log('fix failed', e));
      return;
    case 'restore':
      if (!apps.ID_RE.test(msg.appId) || !/^[0-9a-f]{4,40}(\^|~\d+)?$/.test(String(msg.commit))) {
        return fail(ws, { requestId: msg.requestId, code: 'bad-request', reason: 'bad restore request' });
      }
      engine.restore({ ...msg, requestId: msg.requestId || crypto.randomUUID() }).catch((e) => {
        journal.note({ kind: 'restore', app: msg.appId, id: msg.requestId, outcome: 'failed', code: 'restore', reason: words(e), to: msg.commit });
        fail(ws, { requestId: msg.requestId, appId: msg.appId, code: 'restore', reason: words(e) });
      });
      return;
    case 'chat': {
      const win = Number.isFinite(msg.start) && Number.isFinite(msg.end) ? { start: msg.start, end: msg.end } : null;
      if (!apps.isApp(msg.appId)) return send(ws, { type: 'chat', appId: msg.appId, items: [], turns: [], ...win });
      // One conversation by its session (conversations() sid): its turns wherever they fall in time.
      // sid "current": the app's conversation now (its own sheet); an app whose chat has no
      // session-stamped lines yet falls through to the window, as before.
      if (msg.sid === 'current') {
        const turns = apps.currentSessionTurns(msg.appId);
        if (turns) return send(ws, { type: 'chat', appId: msg.appId, sid: msg.sid, items: [], turns, ...win });
        if (win) return send(ws, { type: 'chat', appId: msg.appId, sid: msg.sid, items: apps.readChatBetween(msg.appId, win.start, win.end), turns: apps.readTurnsBetween(msg.appId, win.start, win.end), ...win });
      } else if (typeof msg.sid === 'string' && msg.sid) {
        return send(ws, { type: 'chat', appId: msg.appId, sid: msg.sid, items: [], turns: apps.readTurnsOfSession(msg.appId, msg.sid), ...win });
      }
      if (win) {
        return send(ws, { type: 'chat', appId: msg.appId, items: apps.readChatBetween(msg.appId, win.start, win.end), turns: apps.readTurnsBetween(msg.appId, win.start, win.end), ...win });
      }
      return send(ws, { type: 'chat', appId: msg.appId, items: apps.readChat(msg.appId), turns: apps.readTurns(msg.appId) });
    }
    case 'conversations':
      return send(ws, { type: 'conversations', ...(msg.appId ? { appId: msg.appId } : null), ...(msg.all ? { all: true } : null), items: apps.conversations({ busy: engine.busyApps(), appId: msg.appId && apps.ID_RE.test(msg.appId) ? msg.appId : null, all: !!msg.all }) });
    case 'forgetApp':
      if (!apps.isApp(msg.appId)) return send(ws, { type: 'forgetApp', appId: msg.appId, ok: false });
      return engine.forgetApp(msg.appId).then(
        (r) => {
          send(ws, { type: 'forgetApp', appId: msg.appId, ...r });
          if (r.ok) engine.emit({ type: 'newConversation', appId: msg.appId });
        },
        (e) => send(ws, { type: 'forgetApp', appId: msg.appId, ok: false, error: String(e?.message || e) })
      );
    case 'newConversation':
      if (!apps.isApp(msg.appId)) return send(ws, { type: 'newConversation', appId: msg.appId, ok: false });
      engine.newConversation(msg.appId);
      return send(ws, { type: 'newConversation', appId: msg.appId, ok: true });
    case 'login':
      return startLogin();
    case 'loginCode':
      if (state.login?.proc.exitCode === null) state.login.proc.stdin.write(String(msg.code).trim() + '\n');
      return;
    case 'visible':
      status.visible(ws, msg.appId, msg.visible !== false);
      return engine.pool.onScreen(status.hatchOnScreen());
    case 'warm':
      return state.loggedIn === false ? undefined : engine.warm(msg);
    case 'seen':
      return status.seen(msg.appId);
    case 'open':
      return engine.openApp(msg.appId);
    case 'close':
      return engine.closeApp(msg.appId);
    case 'rendered':
      engine.rendered(msg);
      // A new build that failed to open with no turn waiting for it (after an update: one fix, afterUpdate.mjs).
      if (msg.ok === false && apps.ID_RE.test(String(msg.appId))) await afterUpdate.crashed(msg.appId, String(msg.error || '').slice(0, 4000), Number.isFinite(msg.seq) ? msg.seq : null);
      return;
    case 'data':
      data.setCatalog(msg.collections);
      // Rules from before the one data layer find the app that holds an imported collection (rules.ownerOf).
      rules.scheduleSync();
      // The window that reports data can run actions; home is preferred (actions.runAction).
      runners.set(ws, msg.window === 'home' ? 'home' : 'app');
      return;
    case 'selfTestResult':
      return engine.tester.result(msg);
    // What Hatch learns (SPEC 4.4): the digest the improve prompt would carry, and the switches.
    case 'learns': {
      if (!apps.isApp(msg.appId)) return send(ws, { type: 'learns', appId: msg.appId, lines: [], enabled: true });
      return send(ws, { type: 'learns', appId: msg.appId, lines: usage.digest(msg.appId), enabled: usage.appSettings(msg.appId).enabled });
    }
    case 'learnsClear':
      if (apps.isApp(msg.appId)) usage.clearUsage(msg.appId);
      return send(ws, { type: 'learns', appId: msg.appId, lines: [], enabled: apps.isApp(msg.appId) ? usage.appSettings(msg.appId).enabled : true });
    case 'improveSet':
      if (!apps.isApp(msg.appId) || typeof msg.enabled !== 'boolean') return fail(ws, { code: 'bad-request', reason: 'bad improveSet' });
      usage.setAppSettings(msg.appId, { enabled: msg.enabled });
      return send(ws, { type: 'learns', appId: msg.appId, lines: usage.digest(msg.appId), enabled: msg.enabled });
    case 'nightly': {
      // The overnight pass (SPEC 4.4), from NightlyWorker.kt or the adb trigger. One at a time.
      if (state.nightly) return send(ws, { type: 'nightlyDone', requestId: msg.requestId, results: [], skipped: 'already running' });
      state.nightly = runNightly(engine, { force: !!msg.force, appId: msg.appId && apps.isApp(msg.appId) ? msg.appId : null })
        .catch((e) => ({ results: [], skipped: `failed: ${String(e?.message || e).slice(0, 200)}` }))
        .finally(() => (state.nightly = null));
      const r = await state.nightly;
      log('nightly', JSON.stringify(r));
      return send(ws, { type: 'nightlyDone', requestId: msg.requestId, ...r });
    }
    case 'automations':
      return send(ws, { type: 'automations', items: rules.list() });
    case 'automationSet':
      // Switches are Android's now (Rules.kt state.json), so they work with the engine stopped.
      return fail(ws, { code: 'moved', reason: 'automation switches moved to hatch.automations.setEnabled' });
    case 'rulesSync':
      return send(ws, { type: 'rulesSync', changed: (rules.compile() && (rules.sync(), true)) || false });
    case 'ruleTask': {
      const r = await engine
        .ruleTask({
          appId: String(msg.appId || ''),
          prompt: String(msg.prompt || '').slice(0, 500),
          rule: String(msg.rule || '').slice(0, 60),
          requestId: msg.requestId || crypto.randomUUID(),
          answer: Array.isArray(msg.answer) ? msg.answer.map(String).slice(0, 6) : null,
          // A claude step "with": ["notifications"]: the last day's log, from Android (NotificationLog.kt).
          notifications: Array.isArray(msg.notifications) ? msg.notifications.slice(-500) : null,
        })
        .catch((e) => ({ error: String(e?.message || e) }));
      log('rule task', msg.appId, JSON.stringify(r));
      // A rule that changed its app is a turn of its own in the journal; every other end is noted here.
      if (!r.turned) journal.note({ kind: 'rule', app: String(msg.appId || ''), id: msg.requestId, rule: String(msg.rule || '').slice(0, 60), ...(r.error ? { outcome: 'failed', code: r.code, reason: r.error } : r.skipped ? { outcome: 'failed', code: r.code, reason: r.skipped } : { outcome: r.skip ? 'same' : 'answered' }) });
      return send(ws, { type: 'ruleTaskDone', requestId: msg.requestId, ...r });
    }
    case 'journal':
      return send(ws, { type: 'journal', requestId: msg.requestId, items: journal.read(Math.min(Number(msg.limit) || 200, 2000)) });
    case 'improveSettings':
      return send(ws, { type: 'improveSettings', ...(msg.patch ? usage.setGlobalSettings(msg.patch) : usage.globalSettings()) });
    case 'actionResult':
      // An action the bar ran (requestId of its prompt), or one runAction asked for.
      if (!actions.actionResult(msg)) log(`action ${msg.appId ?? ''}/${msg.action ?? ''}: ${msg.ok ? 'ok' : `failed (${msg.error ?? ''})`}${msg.ms != null ? ` in ${msg.ms} ms` : ''}`);
      return;
    case 'runAction': {
      // Run an app's action without the bar (automations, tests): one Hatch window runs it.
      const r = await actions.runAction(msg.appId, msg.action, msg.params || {}, { timeoutMs: Number(msg.timeoutMs) || 8000 });
      return send(ws, { type: 'actionRan', requestId: msg.requestId, appId: msg.appId, action: msg.action, ...r });
    }
    default:
      return fail(ws, { code: 'bad-request', reason: `unknown message type ${msg.type}` });
  }
}

// After the rules registry changed: the v2 engine (EngineV2.kt) reads this line and
// tells Hatch's app process to re-arm its alarm and watchers (SPEC 6.9).
rules.onChanged(() => console.log('@@hatch:automations'));

/**
 * Built-in apps (home first) follow the APK they came from (defaults.mjs): at
 * start and when Hatch has put a new APK's copies in place (updateDefaults).
 */
let defaultsRun = null;
let defaultsAgain = false;
/** A built-in app's update needs Claude and nobody was signed in: it goes by itself once somebody is. */
let updateWantsLogin = false;
function updateAfterLogin() {
  if (!updateWantsLogin) return;
  updateWantsLogin = false;
  updateDefaults();
}
function updateDefaults() {
  // Asked while a run is going (it may have read an older list): once more after it.
  if (defaultsRun) {
    defaultsAgain = true;
    return defaultsRun;
  }
  defaultsRun = defaults
    .updateAll({
      log: (id, line) => {
        log(`built-in app ${id}: ${line}`);
        appLog(id, line);
      },
      run: (id, job) => engine.queued(id, job),
      finish: (args) => engine.resolveUpdate(args),
      signedOut: async () => state.loggedIn !== true && !(await checkLogin()).loggedIn,
    })
    .then(async (results) => {
      // Built-in apps come without .hatch/glyph.json: check their icon.svg once (DESIGN 8).
      const icons = await refreshStaleGlyphs(config.apps, config.root, git.iconAsked);
      for (const appId of icons) broadcast({ type: 'iconChanged', appId });
      if (icons.length) log(`icon glyphs checked: ${icons.join(', ')}`);
      const updated = results.filter((r) => r.result === 'updated');
      if (updated.length) broadcast({ type: 'defaultsUpdated', results: updated });
      for (const r of results) noteUpdate(r);
      updateWantsLogin = results.some((r) => r.login || (r.result === 'kept' && defaults.NOT_SIGNED_IN.test(r.reason ?? '')));
      // Signed in while it was finding out.
      if (state.loggedIn && results.some((r) => r.login)) updateAfterLogin();
      if (results.some((r) => r.again)) updateAtRest();
      for (const r of updated) broadcast({ type: 'restored', appId: r.appId, commit: r.commit, to: null, removed: false, update: true });
      return results;
    })
    .catch((e) => {
      log('built-in app update failed', e);
      journal.note({ kind: 'update', outcome: 'failed', code: 'engine', reason: words(e) });
    })
    .finally(() => {
      defaultsRun = null;
      if (defaultsAgain) {
        defaultsAgain = false;
        updateDefaults();
      }
    });
  return defaultsRun;
}

/** An update that was cut off (defaults.mjs) runs again once nothing else is at work. */
let restTimer = null;
function updateAtRest() {
  restTimer ??= setTimeout(() => {
    restTimer = null;
    if (engine.atRest()) updateDefaults();
    else updateAtRest();
  }, config.updateRestMs);
  restTimer.unref?.();
}

/** How a built-in app's Hatch update ended, in the journal (nothing to do is not worth a line). */
function noteUpdate(r) {
  if (r.result === 'current' || (r.result === 'skipped' && r.reason === 'not installed')) return;
  const ended = r.result === 'updated' ? { outcome: 'done', commit: r.commit } : { outcome: 'waiting', code: r.result === 'kept' ? 'not-merged' : 'not-updated', reason: r.reason ?? 'an earlier try was not merged' };
  journal.note({ kind: 'update', app: r.appId, ...ended, ...(r.merged ? { merged: true } : null) });
}

/**
 * "Try again" in Changes: a Hatch update that could not be merged with the
 * owner's changes (defaults.mjs) runs once more, queued behind that app's turns.
 */
function retryDefault(appId) {
  return engine
    .queued(appId, () =>
      defaults.retryOne(appId, {
        log: (id, line) => {
          log(`built-in app ${id}: ${line}`);
          appLog(id, line);
        },
        finish: (args) => engine.resolveUpdate(args),
      })
    )
    .then((r) => {
      noteUpdate(r);
      if (r.again) updateAtRest();
      if (r.result === 'updated') {
        broadcast({ type: 'defaultsUpdated', results: [r] });
        broadcast({ type: 'restored', appId, commit: r.commit, to: null, removed: false, update: true });
      }
      broadcast({ type: 'defaultRetried', appId, result: r.result });
      return r;
    })
    .catch((e) => {
      log('built-in app retry failed', e);
      journal.note({ kind: 'update', app: appId, outcome: 'waiting', code: 'engine', reason: words(e) });
      broadcast({ type: 'defaultRetried', appId, result: 'kept' });
    });
}

/**
 * The rescue's "Reset home screen" (SPEC 3.3): home as this APK shipped it, as
 * one change, queued behind home's turns. The shipped bundle is the APK's own
 * build, so it is copied, not rebuilt. When the shipped copy is missing the
 * asking client gets an error and resets natively instead (not undoable).
 */
function resetHome(ws, requestId) {
  return engine
    .queued('home', () =>
      defaults.resetToShipped('home', {
        log: (id, line) => {
          log(`${id}: ${line}`);
          appLog(id, line);
        },
      })
    )
    .then((r) => {
      if (r.result === 'unavailable') {
        log('reset home: not possible here:', r.reason);
        journal.note({ kind: 'restore', app: 'home', id: requestId, outcome: 'failed', code: 'nothing-shipped', reason: r.reason });
        return fail(ws, { requestId, appId: 'home', reset: true, message: 'The shipped home screen is not here', code: 'nothing-shipped', reason: r.reason, detail: r.reason });
      }
      journal.note({ kind: 'restore', app: 'home', id: requestId, outcome: r.commit ? 'done' : 'same', to: 'shipped' });
      broadcast({ type: 'restored', requestId, appId: 'home', commit: r.commit ?? null, to: null, removed: false, reset: true });
    })
    .catch((e) => {
      log('reset home failed', e);
      journal.note({ kind: 'restore', app: 'home', id: requestId, outcome: 'failed', code: 'restore', reason: words(e) });
      fail(ws, { requestId, appId: 'home', reset: true, code: 'restore', reason: words(e) });
    });
}

/** A knob of the look turned in Hatch's settings: checked and recorded like any theme change (Undo works). */
function setLook(ws, { look, requestId }) {
  const { change } = theme.lookChange(look);
  if (!change) return send(ws, { type: 'look', requestId, ok: false, commit: null });
  return engine.queued('theme', async () => {
    const commit = theme.applyTheme(theme.withChange(theme.readTheme(), change), 'Change the look in settings');
    send(ws, { type: 'look', requestId, ok: true, commit });
  });
}

/** The rescue's "Reset the look": theme.json with no overrides, recorded like any theme change (Undo works). */
function resetTheme(requestId) {
  return engine.queued('theme', async () => {
    const commit = theme.applyTheme({}, 'Reset the look');
    // Nothing recorded changed, but the file may hold things the kit ignores: write it clean.
    if (!commit) theme.writeTheme({});
    broadcast({ type: 'restored', requestId, appId: 'theme', commit, to: null, removed: false, reset: true, theme: theme.readTheme() });
  });
}

/** A home screen someone sent, once the owner said Try it (sharedHome.mjs). Queued behind home's turns. */
function sharedHome() {
  return engine
    .queued('home', () =>
      applySharedHome({
        log: (line) => {
          log(line);
          appLog('home', line);
        },
      })
    )
    .then(async (r) => {
      if (r.result === 'rejected') journal.note({ kind: 'share', app: 'home', outcome: 'failed', code: 'not-usable', reason: r.reason });
      if (r.result !== 'applied') return r;
      journal.note({ kind: 'share', app: 'home', outcome: 'done', commit: r.commit });
      // Their bundle was built for their Hatch; build it again for this one (theirs stays if that fails).
      await bundleApp(apps.appDir('home')).catch((e) => log('shared home: rebuild failed, their bundle stays', e?.message || e));
      broadcast({ type: 'restored', appId: 'home', commit: r.commit, to: null, removed: false, shared: { from: r.from } });
      return r;
    })
    .catch((e) => {
      log('shared home failed', e);
      journal.note({ kind: 'share', app: 'home', outcome: 'failed', code: 'engine', reason: words(e) });
    });
}

/**
 * Start-up work that may take minutes after a Hatch update (built-in apps merged,
 * possibly with a Claude turn; glyphs checked; rules migrated). It runs after the
 * socket is open, so the phone connects at once; hello carries `startup` (the
 * step running, or null) and every change is broadcast as {type:"startup"}.
 */
let startup = 'starting';
function startupStep(step) {
  startup = step;
  broadcast({ type: 'startup', step });
}
async function startupWork() {
  const t0 = Date.now();
  startupStep('built-in apps');
  await updateDefaults();
  // A home screen the owner chose to try while the engine was not running.
  startupStep('shared home');
  await sharedHome();
  // Rules (SPEC 6.9): the old automations move into the Automations app once; then every app's rules compile.
  startupStep('rules');
  await rules
    .migrate((appId, message) => engine.queued(appId, () => git.commitPaths([`${appId}/rules.json`], message)))
    .then((n) => n != null && log(`moved ${n} automations into the Automations app`))
    .catch((e) => log('automations migration failed', e?.message || e));
  rules.sync();
  expiry.poke();
  startupStep(null);
  log(`start-up work done in ${Date.now() - t0} ms`);
  journal.note({ kind: 'start', outcome: 'done', ms: Date.now() - t0 });
}

async function main() {
  // The v2 engine (EngineV2.kt) reads this as "alive and starting"; the heartbeat
  // below tells it the process still makes progress until it reports ready.
  console.log(`@@hatch:starting ${VERSION}`);
  log(`hatchd ${VERSION} (${ENGINE} engine) starting`);
  const heartbeat = setInterval(() => console.log('@@hatch:alive'), 5000);
  fs.mkdirSync(config.apps, { recursive: true });
  fs.mkdirSync(config.logs, { recursive: true });
  await git.ensureRepo();
  // Once: which apps are the person's own, before anything can ask (received.mjs).
  const own = ownAppsNoted() ? null : noteOwnApps(await git.removedOrigins());
  if (own) log(`apps made on this phone: ${own.join(', ') || 'none'}`);
  // A turn cut off by a restart ends now: kept if it had committed, else thrown away.
  engine.useInflightFile(path.join(process.env.HATCH_PRIVATE || path.join(os.homedir(), '.hatch'), 'turns-running.json'));
  const ended = await engine.recoverInterrupted();
  if (ended.length) log(`turns cut off by a restart: ${ended.map((e) => `${e.appId} ${e.commit ? `kept ${e.commit}` : e.removed ? 'removed' : 'thrown away'}`).join(', ')}`);
  // The first start of a new APK: note every app's commit before the built-in apps update (afterUpdate.mjs).
  const updated = await afterUpdate.detect().catch((e) => (log('after-update detect failed', e), false));
  const wss = new WebSocketServer({ host: config.host, port: config.port, maxPayload: 4 * 1024 * 1024 });
  wss.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
      log(`port ${config.port} is in use: another hatchd is running`);
      process.exit(0);
    }
    log('server error', e);
  });
  const listening = new Promise((resolve) =>
    wss.on('listening', () => {
      clearInterval(heartbeat);
      log(`hatchd ${VERSION} (${ENGINE} engine) on ws://${config.host}:${config.port}, apps at ${config.apps}, claude: ${JSON.stringify(config.claude)}`);
      // The v2 engine (EngineV2.kt) waits for this line before it reports "ready".
      console.log('@@hatch:ready');
      resolve();
    })
  );
  wss.on('connection', (ws) => {
    let authed = false;
    const authTimer = setTimeout(() => !authed && ws.close(4001, 'auth'), 5000);
    ws.on('message', async (data) => {
      let msg;
      try {
        msg = JSON.parse(String(data));
      } catch {
        return;
      }
      if (!authed) {
        // HATCH_TEST_TOKEN: emulator tests only, set by EngineV2 when the mock API is on.
        const testToken = process.env.HATCH_TEST_TOKEN;
        if (msg.type === 'hello' && (sameToken(msg.token, readToken()) || (testToken?.length >= 16 && sameToken(msg.token, testToken)))) {
          authed = true;
          clearTimeout(authTimer);
          clients.add(ws);
          caps.set(ws, msg.caps && typeof msg.caps === 'object' ? msg.caps : {});
          send(ws, { type: 'hello', ok: true, version: VERSION, engine: ENGINE, loggedIn: state.loggedIn, turns: [...engine.liveTurns(), ...androidTurns.list()], ended: engine.ended, boot: engine.bootId, appStatus: status.list(), updateFix: afterUpdate.message(), startup });
          if (state.loggedIn === false) send(ws, { type: 'needs', kind: 'login' });
        } else {
          ws.close(4001, 'auth');
        }
        return;
      }
      try {
        await handle(ws, msg);
      } catch (e) {
        log('handler error', e);
        fail(ws, { requestId: msg.requestId, code: 'engine', reason: words(e) });
      }
    });
    ws.on('close', () => {
      clients.delete(ws);
      runners.delete(ws);
      status.dropWindow(ws);
      engine.pool.onScreen(status.hatchOnScreen());
      androidTurns.dropWindow(ws);
    });
  });
  await listening;
  // After the start-up work and the login check (a signed-out phone gets "Sign in" on the screen, not a failed turn), check every app.
  const work = startupWork().catch((e) => (startupStep(null), log('start-up work failed', e)));
  // Turns asked before it is done wait for it (engine.holdTurnsUntil).
  engine.holdTurnsUntil(work);
  const login = checkLogin().catch((e) => log('login check failed', e));
  if (updated) {
    Promise.allSettled([work, login]).then(() =>
      afterUpdate.run().then(
        (results) => {
          log('after update:', JSON.stringify(results));
          broadcast({ type: 'checkedAfterUpdate', requestId: null, results });
        },
        (e) => log('after-update run failed', e)
      )
    );
  }
  const stop = () => {
    engine.shutdown();
    process.exit(0);
  };
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

main().catch((e) => {
  log('fatal', e);
  process.exit(1);
});
