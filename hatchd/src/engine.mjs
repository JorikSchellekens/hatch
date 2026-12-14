// The turn pipeline (SPEC 4.2 "After every turn") and the queue rules
// (SPEC 4.1, 4.3): one turn at a time per app, at most 2 apps working.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { bundleApp } from '../bundler/bundle.mjs';
import { readInside } from '../bundler/inside.mjs';
import { config } from './config.mjs';
import { WarmPool } from './claude.mjs';
import * as apps from './apps.mjs';
import { grantsNote } from './grants.mjs';
import * as git from './git.mjs';
import { smokeCheck } from './smoke.mjs';
import { failureLine, staticChecks } from './checks.mjs';
import { checkHandles } from './handles.mjs';
import { SelfTester, TEST_RUN_BLOCKED, keepPictures, realErrors, appLog, describeReport } from './selftest.mjs';
import { summarizeChange } from './summary.mjs';
import { refreshGlyph } from './glyph.mjs';
import { S, stepLine, sheetStep, collapseSteps } from './strings.mjs';
import * as theme from './theme.mjs';
import { dataContext, getCatalog, importedContext } from './data.mjs';
import { listActions, matchAction, readDeclared, workingLine } from './actions.mjs';
import * as rules from './rules.mjs';
import { ruleAsk, notificationsBlock } from './ruleAsk.mjs';
import { expiryProblem } from './expiry.mjs';
import { addOwn, idTaken, isReceived } from './received.mjs';

/** Fix rounds after failed checks, per turn (SPEC 4.4). */
export const MAX_FIX_ROUNDS = 2;

/**
 * The look-over (SPEC 4.4, owner 2026-12-06 "premium by default"): after a new
 * app passes its checks, Hatch takes pictures of its screens (the self-test)
 * and Claude reviews them against the premium checklist in CLAUDE.md and fixes
 * what it sees, once. Bounded: a review that runs past REVIEW_MAX_MS, or that
 * breaks the checks, is dropped and the app stays as it was before the review.
 * HATCH_REVIEW: "new" (default: new apps only), "all" (every change), "off".
 */
export const REVIEW_MAX_MS = Number(process.env.HATCH_REVIEW_MAX_MS || 150000);
/** The one Claude turn that resolves a Hatch update's merge conflicts (resolveUpdate). */
export const MERGE_MAX_MS = Number(process.env.HATCH_MERGE_MAX_MS || 180000);
const REVIEW = ['new', 'all', 'off'].includes(process.env.HATCH_REVIEW) ? process.env.HATCH_REVIEW : 'new';

// Owner 2026-12-08: the bar waited a long time to show whether a turn is a chat or a change,
// because Claude reasoned and wrote before its first tool call. It now says so in its first
// line; hatchd takes the line out and sets the turn's style at once (#claudeTurn). A later
// file write still makes it a change.
const EARLY_ASK = '\n\n(Decide at once, before you read files or think it through: will you only answer, or change something? Make the very first line you write "HATCH: answer" or "HATCH: change", then go on.)';
const EARLY_RE = /^\s*HATCH:\s*(answer|change)\b[^\n]*\n?/i;
/** Takes a leading "HATCH: answer|change" line off text. */
export const stripEarly = (text) => String(text ?? '').replace(EARLY_RE, '');

/** Repeated in each turn: the system prompt alone was not followed (device test, build 80). */
const SUMMARY_ASK = '\n\n(When you change the app, end your reply with one line "SUMMARY: <what changed, under 8 plain words>".)';
// The Hatch agent (owner 2026-12-07): every request said on home is one turn here, in home's
// session, and the agent decides what it is and does it. Nothing guesses before it.
const PREMIUM =
  `Make it premium: a finished, beautiful app someone would pay for, not a stack of stock cards. ` +
  `Decide the product and its one signature interaction or drawing at once (no weighing options), ` +
  `then build it with "Design: premium by default" in CLAUDE.md and check it against the premium checklist and the Avoid list before you finish.`;
const HATCH_NOTE = (taken) =>
  `You are Hatch, the person's phone. Decide what they want and do it yourself, in this turn:\n` +
  `- A question, or a wish for advice, ideas or a chat: answer in a few short sentences, in plain words, and ask back if you need to know more. ` +
  `Change nothing. You may read any of their apps (../<id>/: code and NOTES.md). How much they use each app: ../<id>/.hatch/usage.json, ` +
  `"days" by date with s (sessions) and ms (time in it); read only those two, answer with totals, never quote anything else in the file. ` +
  `Sharing an app: press and hold its icon, Share sends a link in any chat app, their friend's Hatch fetches it from this phone and gets later changes; ` +
  `Share as file sends a copy. You see which collections the apps keep, not the values in them, ` +
  `and you cannot see their calendar, contacts, health, photos or notifications: only an app on the phone can. Say so plainly, never guess, ` +
  `and when an app would answer it, offer to make one. Never make an app they did not ask for.\n` +
  `- A new app or tool: make it in a new folder ../<id>/ (id: short, lowercase letters, digits and dashes; not one of: ${taken}). ` +
  `Write app.json first ({"id", "name", "icon", "color", "entry": "index.tsx", "origin": "local"}), then icon.svg (the app's logo, modern style: see "The logo" in CLAUDE.md), then index.tsx, then NOTES.md with the Product block. ` +
  `${PREMIUM} Do not add it to home yourself: Hatch shows the new app.\n` +
  `- The home screen (layout, dock, icons, widgets, the drawer): change this folder (see CLAUDE.md). Hatch's bar or sheets: ui.json here ("Hatch's own look"). ` +
  `How every app looks: ../../theme.json ("Changing how everything looks").\n` +
  `- One of their apps: change it in ../<id>/. Something that should happen on its own (a reminder, at a time, when something happens): ` +
  `a rule in the rules.json of the app it belongs to ("Rules" in CLAUDE.md). Removing an app: the REMOVE APP: line ("Removing apps").\n` +
  `- To go to or see one of their apps: end with one line "OPEN APP: <app id>" and Hatch opens it; never tell them to tap it.\n` +
  `When you changed something, end with one line "SUMMARY: <what changed, under 8 plain words>".`;
// Inside an app the app's own agent decides too (owner 2026-12-07): no style rules before it.
const ANSWER_NOTE = '\n\n(If this is a question or a wish to talk, answer in a few short sentences and change nothing.)';

/** Claude's "SUMMARY: ..." line (asked for in claude.mjs), or null. */
export function summaryLine(answer) {
  const m = String(answer || '').match(/^\s*SUMMARY:\s*(.+?)\s*$/im);
  return m ? m[1].replace(/\s+/g, ' ').slice(0, 100) : null;
}
const stripSummary = (answer) => String(answer || '').replace(/^\s*SUMMARY:.*$/gim, '').trim();

/** `REMOVE APP: <app id or name>` lines in an app turn's answer (sdk/miniapp-CLAUDE.md "Removing apps"). */
export function removeRequestsIn(text) {
  return [...String(text || '').matchAll(/^\s*REMOVE APP:\s*(.+?)\s*$/gim)].map((m) => m[1]).slice(0, 5);
}
const stripRemove = (answer) => String(answer || '').replace(/^\s*REMOVE APP:.*$/gim, '').trim();

/** The last `OPEN APP: <app id or name>` line in a turn's answer (HATCH_NOTE), or null. */
export function openRequestIn(text) {
  return [...String(text || '').matchAll(/^\s*OPEN APP:\s*(.+?)\s*$/gim)].at(-1)?.[1] ?? null;
}
const stripOpen = (answer) => String(answer || '').replace(/^\s*OPEN APP:.*$/gim, '').trim();

const firstLine = (s) => String(s || '').split('\n').find((l) => l.trim())?.trim() ?? '';

/** The app's own code (top-level .ts/.tsx), for what the after-update prompt says about its old data. */
function appSource(appId) {
  try {
    const dir = apps.appDir(appId);
    return fs
      .readdirSync(dir)
      .filter((n) => /\.(tsx?|jsx?)$/.test(n))
      .map((n) => String(readInside(dir, path.join(dir, n))))
      .join('\n')
      .slice(0, 400000);
  } catch {
    return '';
  }
}

export class Engine {
  constructor(emit) {
    this.emit = emit; // (msg) => void, broadcasts to clients
    this.pool = new WarmPool();
    this.appQueues = new Map(); // appId -> tail promise
    this.startupHold = null; // holdTurnsUntil
    this.reserved = new Set(); // new app ids picked but not on disk yet
    this.working = 0;
    this.waiters = [];
    this.turns = new Map(); // requestId -> turn state
    this.open = new Map(); // appId -> watcher
    this.renderWaits = new Map(); // appId -> resolve
    this.limitedUntil = 0;
    // Every bundle hatchd writes starts with "// hatch-bundle <seq>"; the host
    // sends that seq back with its render report, so a late report about an
    // older build can never pass or fail a newer one.
    this.bundleSeq = 0;
    this.untested = new Set(); // apps whose last build the smoke check could not run on
    this.lastSeq = new Map(); // appId -> seq of the last bundle written
    this.tester = new SelfTester(() => null);
    // Turns that were running when hatchd last stopped, and how each ended
    // (recoverInterrupted). Sent in hello so a bar still waiting on one ends.
    this.inflightFile = null;
    this.ended = [];
    this.bootId = `${process.pid}-${Date.now()}`;
  }

  /** index.mjs: where running turns are noted, so a restart can end them cleanly (private dir). */
  useInflightFile(file) {
    this.inflightFile = file;
  }

  #readInflight() {
    if (!this.inflightFile) return [];
    try {
      const list = JSON.parse(fs.readFileSync(this.inflightFile, 'utf8'));
      return Array.isArray(list) ? list.filter((e) => e && typeof e.requestId === 'string' && apps.ID_RE.test(String(e.appId))) : [];
    } catch {
      return [];
    }
  }

  #writeInflight(list) {
    if (!this.inflightFile) return;
    try {
      fs.mkdirSync(path.dirname(this.inflightFile), { recursive: true });
      const tmp = `${this.inflightFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(list));
      fs.renameSync(tmp, this.inflightFile);
    } catch {}
  }

  async #noteStart(turn) {
    if (!this.inflightFile) return;
    const head = await git.lastCommit(turn.appId).catch(() => null);
    this.#writeInflight([...this.#readInflight().filter((e) => e.requestId !== turn.requestId), { requestId: turn.requestId, appId: turn.appId, text: turn.text, head, isNew: !!turn.isNew, auto: !!turn.auto, t: Date.now() }]);
  }

  /** What every app shares, as it was before this turn, so a restart can put it back too. */
  #noteShared(turn) {
    if (isReceived(turn.appId)) return;
    const was = turn.before.get('PREFERENCES.md');
    const shared = { theme: turn.themeBefore, preferences: was ? String(was) : was };
    this.#writeInflight(this.#readInflight().map((e) => (e.requestId === turn.requestId ? { ...e, shared } : e)));
  }

  #noteEnd(turn) {
    if (!this.inflightFile) return;
    const list = this.#readInflight();
    if (list.some((e) => e.requestId === turn.requestId)) this.#writeInflight(list.filter((e) => e.requestId !== turn.requestId));
  }

  /**
   * At start, before any client connects: a turn that was running when hatchd
   * stopped (killed, Hatch updated, phone restarted) never finished its
   * checks. If it had committed, the change stands (Undo works as usual);
   * otherwise its half-written files are thrown away and the app is rebuilt
   * from its last good version, as Stop does. The chat says it stopped.
   * Returns [{requestId, appId, commit, removed}].
   */
  async recoverInterrupted() {
    const list = this.#readInflight();
    const ended = [];
    for (const e of list) {
      try {
        const head = await git.lastCommit(e.appId).catch(() => null);
        if (head && head !== e.head) {
          ended.push({ requestId: e.requestId, appId: e.appId, commit: head, removed: false });
          continue;
        }
        // What every app shares goes back with it (theme.json, PREFERENCES.md).
        if (e.shared) {
          this.#putThemeBack({ themeBefore: e.shared.theme });
          await git.revertFile('PREFERENCES.md', new Map(e.shared.preferences === undefined ? [] : [['PREFERENCES.md', e.shared.preferences]]));
        }
        const removed = await this.#discard(e.appId).catch(() => false);
        if (!removed && apps.hasEntry(e.appId)) await this.#bundle(e.appId).catch(() => {});
        if (!removed) apps.appendChat(e.appId, { role: 'stopped', requestId: e.requestId, interrupted: true });
        ended.push({ requestId: e.requestId, appId: e.appId, commit: null, removed });
      } catch {}
    }
    this.#writeInflight([]);
    this.ended = ended;
    return ended;
  }

  /**
   * Any change running or waiting: a turn, a queued turn, or a built-in app
   * update. Hatch's self-update never installs while this is true (SPEC 10).
   */
  get busy() {
    return this.working > 0 || this.waiters.length > 0 || this.appQueues.size > 0 || this.startupHold !== null;
  }

  /** index.mjs: how to reach a client that runs self-tests (SPEC 4.4). */
  useTester(pick) {
    this.tester.pick = pick;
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
  /** Runs job after any turn on appId, without a working slot or a bar message (built-in app updates). */
  queued(appId, job) {
    const prev = this.appQueues.get(appId) || Promise.resolve();
    const run = prev.catch(() => {}).then(job);
    const tail = run.catch(() => {});
    this.appQueues.set(appId, tail);
    tail.then(() => {
      if (this.appQueues.get(appId) === tail) this.appQueues.delete(appId);
    });
    return run;
  }

  /**
   * hatchd serves before its start-up work (index.mjs startupWork: built-in apps
   * merged, shared home, rules). Turns asked meanwhile wait for all of it, outside
   * the app queues (that work runs in them), so a turn never interleaves with a
   * merge on its app or on an app it touches.
   */
  holdTurnsUntil(work) {
    const hold = Promise.resolve(work)
      .catch(() => {})
      .then(() => {
        if (this.startupHold === hold) this.startupHold = null;
      });
    this.startupHold = hold;
    return hold;
  }

  #enqueue(appId, requestId, job) {
    if (this.startupHold) {
      this.emit({ type: 'tool', requestId, summary: S.queued, queued: true });
      return this.startupHold.then(() => this.#enqueue(appId, requestId, job));
    }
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

  /**
   * Words that call an app's action by its declared phrases (SPEC 6.8): sends
   * {type:"action"} to the asking window only (it runs the action) and returns
   * true. No Claude call, so it works through usage limits and sign-in.
   */
  tryAction({ appId, text, pick, requestId, target }, reply = this.emit) {
    if (pick || target) return false;
    const t0 = process.hrtime.bigint();
    const hit = matchAction(text, listActions(), appId ?? null);
    if (!hit) return false;
    this.#sendAction(hit, requestId, reply, { via: 'rules', routeUs: Number((process.hrtime.bigint() - t0) / 1000n) });
    return true;
  }

  #sendAction(hit, requestId, reply, extra) {
    reply({
      type: 'action',
      requestId,
      appId: hit.appId,
      name: hit.appName ?? apps.readManifest(hit.appId)?.name ?? hit.appId,
      action: hit.action,
      title: hit.title,
      params: hit.params,
      status: workingLine(hit.title),
      style: 'dispatch',
      ...extra,
    });
  }

  /**
   * {type:"prompt", appId|null, text, pick?, requestId, target?, style?} (target: what the person pointed at;
   * style "chat": a reply typed in a conversation).
   *
   * No guessing up front (owner 2026-12-07: "just hand the question off to the agent and let it
   * decide what to do"). On home the words go to one turn of the Hatch agent (home's session,
   * HATCH_NOTE), inside an app to that app's agent; the agent answers, or makes a new app, or
   * changes home, an app, the look or a rule, itself. The turn starts neutral ("Thinking…", no
   * style); its first file write makes it a dispatch ({type:"style"}), and one that ends with
   * only an answer is a chat (done.style). Only exact paths stay: an app's declared action
   * phrase (tryAction, index.mjs) and an explicit pick from the client.
   */
  async prompt({ appId, text, pick, requestId, target: pointTarget, style: wanted, sid }, reply = this.emit) {
    text = String(text || '').trim();
    if (!text) return this.emit({ type: 'error', requestId, message: S.couldntReach });
    if (Date.now() < this.limitedUntil) {
      return this.emit({ type: 'needs', requestId, kind: 'limit', detail: { resetsAt: this.limitedUntil } });
    }
    // pick: what the person chose themselves ('new': an old client's choice row; History's Remove sends 'app').
    let target = pick === 'home' || appId == null ? 'home' : appId;
    let isNew = false;
    let name = null;
    if (pick === 'new') {
      isNew = true;
      name = apps.guessName(text);
      target = apps.newAppId(name, (id) => this.reserved.has(id));
      this.reserved.add(target);
    } else if (!apps.ID_RE.test(target) || (!apps.isApp(target) && target !== 'home')) {
      return this.emit({ type: 'error', requestId, message: S.couldntReach });
    }
    const hatch = target === 'home' && !isNew;
    // Neutral until the agent shows what it is doing; a reply in a conversation stays a chat.
    const style = wanted === 'chat' ? 'chat' : isNew ? 'dispatch' : null;
    const startLine = isNew ? S.newApp(name) : S.thinking;
    // A request typed in the bar on home starts its own conversation (and a fresh session for
    // the Hatch agent); a reply typed in the conversation continues it. Not while home is busy.
    if (hatch && wanted !== 'chat' && ![...this.turns.values()].some((x) => x.appId === 'home')) {
      apps.appendChat('home', { role: 'newConversation' });
      apps.newConversation('home');
    }
    // sid: a reply in an earlier conversation continues that conversation's Claude session (#runTurnNoted).
    const cont = !isNew && apps.SESSION_RE.test(String(sid)) ? sid : null;
    const turn = { requestId, appId: target, text, hatch, style, isNew, name, sid: cont, cancelled: false, fixed: false, rounds: 0, firstBundle: false, steps: [], pointed: pointedAt(pointTarget), status: startLine };
    this.turns.set(requestId, turn);
    this.emit({
      type: 'started',
      requestId,
      appId: target,
      text,
      isNew,
      name: name ?? apps.readManifest(target)?.name ?? target,
      summary: startLine,
      style,
    });
    if (isNew) {
      // Placeholder icon right away; Claude rewrites app.json first thing.
      apps.writePlaceholder(target, name);
      addOwn(target);
      this.reserved.delete(target);
      this.emit({ type: 'appCreated', requestId, appId: target, name });
    }
    return this.#enqueue(target, requestId, () => this.#runTurn(turn)).finally(() => this.turns.delete(requestId));
  }

  /** The turn's first file write: it is changing something, so the bar shows it as a dispatch (Working, Done, Undo). */
  #dispatching(turn) {
    if (turn.style === 'dispatch' || turn.auto) return;
    turn.style = 'dispatch';
    this.emit({ type: 'style', requestId: turn.requestId, appId: turn.appId, style: 'dispatch' });
  }

  #promptFor(turn) {
    if (turn.isNew) {
      return (
        `Make a new Hatch mini-app in this folder (app id "${turn.appId}"). The person asked:\n\n${turn.text}\n\n${PREMIUM} ` +
        `app.json already exists with a guessed name ("${turn.name}"): update it first (name, icon, color), then draw icon.svg (the app's modern logo), then write index.tsx, ` +
        `then NOTES.md with the Product block.`
      );
    }
    const early = turn.auto || turn.style ? '' : EARLY_ASK;
    if (turn.appId === 'home') return `${HATCH_NOTE(takenIds())}\n\nThe person said, on their home screen:\n\n${turn.text}${turn.pointed ?? ''}${early}`;
    if (!apps.hasEntry(turn.appId)) {
      // An app whose first making never finished (e.g. the engine stopped):
      // there is no code yet, so "fix it" alone gives Claude nothing to fix.
      const name = apps.readManifest(turn.appId)?.name ?? turn.appId;
      return (
        `This Hatch mini-app (app id "${turn.appId}", name "${name}") has no code yet: an earlier attempt to make it did not finish. ` +
        `Make it now in this folder: app.json (name, icon, color), then index.tsx, then NOTES.md. The person asked:\n\n${turn.text}${turn.pointed ?? ''}`
      );
    }
    return turn.text + (turn.pointed ?? '') + grantsNote(apps.appDir(turn.appId)) + (turn.auto ? '' : ANSWER_NOTE) + SUMMARY_ASK + early;
  }

  async #runTurn(turn) {
    await this.#noteStart(turn);
    try {
      return await this.#runTurnNoted(turn);
    } finally {
      this.#noteEnd(turn);
    }
  }

  async #runTurnNoted(turn) {
    const { appId, requestId } = turn;
    const dir = apps.appDir(appId);
    fs.mkdirSync(dir, { recursive: true });
    // A reply in an earlier conversation: the app goes back to that conversation's session
    // (owner 2026-12-08). Only now, with the app's queue ours: no other turn is using it.
    if (turn.sid && apps.session(appId).sessionId !== turn.sid) {
      this.pool.drop(appId);
      apps.switchSession(appId, turn.sid);
      appLog(appId, `continuing an earlier conversation (session ${turn.sid.slice(0, 8)})`);
    }
    else apps.session(appId); // the session exists before the request line, so the line carries its sid
    // auto: an overnight pass or a Hatch update; the main screen's conversations skip it.
    apps.appendChat(appId, { role: 'user', text: turn.text, requestId, ...(turn.auto ? { auto: true } : null) });
    const t0 = Date.now();
    let answer = '';
    // What was uncommitted before Claude ran (home/layout.json, a received app's
    // files), so the turn's changes to other apps can be found and, if needed,
    // put back exactly (owner 2026-12-07: one request may change several apps).
    turn.before = await git.dirtyFiles().catch(() => new Map());
    turn.existed = appFolders();
    turn.extras = [];
    turn.created = new Set();
    // theme.json is outside the apps repo: a turn that edits it is checked and recorded by theme.mjs.
    turn.themeBefore = turn.auto || isReceived(appId) ? undefined : readRaw(theme.themeFile());
    this.#noteShared(turn);
    // The rules before Claude ran: the Done card says what the new ones still need allowed.
    turn.rulesBefore = turn.auto ? null : rules.snapshot();
    try {
      // Every turn sees the apps' collections on the phone (SPEC 6.6).
      answer = await this.#claudeTurn(turn, turn.claudeText ?? this.#promptFor(turn) + dataContext(appId) + (turn.auto ? '' : rules.accessNote()));
      if (turn.cancelled) return this.#stopped(turn);

      // Apps the turn asked Hatch to remove (`REMOVE APP:` lines). This app
      // going away is not checked: it goes back to its last commit and is removed.
      turn.removing = turn.auto ? { ok: [], refused: [] } : await this.#removalsIn(turn, turn.allText ?? answer);
      const removingSelf = turn.removing.ok.some((r) => r.id === appId);

      // 1. the checks, for every app the turn changed; 2. up to MAX_FIX_ROUNDS
      // fix rounds in the same session (SPEC 4.2, 4.4).
      await this.#findExtras(turn);
      // Only an answer (nothing changed anywhere): nothing to check, and no fix rounds.
      const answerOnly = !turn.auto && !turn.mainChanged && !turn.extras.length && !turn.removing.ok.length;
      // The turn's own app is checked when it changed (a Hatch agent turn that only made a new app leaves home alone).
      const skipMain = () => removingSelf || (!turn.auto && !turn.isNew && turn.mainChanged === false);
      let check = answerOnly ? { ok: true } : await this.#checksAll(turn, { skipMain: skipMain() });
      while (!check.ok && turn.rounds < MAX_FIX_ROUNDS && !turn.cancelled) {
        // The bar stays calm Working: "Fixing a small problem…" (INTERACTION 4.12).
        turn.rounds++;
        turn.fixed = true;
        this.emit({ type: 'fixing', requestId, appId, stage: check.stage, round: turn.rounds, detail: check.error.slice(0, 500) });
        this.#step(turn, { kind: 'fixed' });
        await this.#claudeTurn(turn, this.#checksFailedPrompt(appId, check));
        if (turn.cancelled) return this.#stopped(turn);
        await this.#findExtras(turn);
        check = await this.#checksAll(turn, { skipMain: skipMain() });
      }
      if (turn.cancelled) return this.#stopped(turn);
      if (!check.ok && check.soft) {
        // Only type errors (or an icon glyph that falls back to its symbol) are
        // left, and the app builds and renders: keep the change rather than let a
        // wrong line in a .d.ts block it (SPEC 4.4).
        turn.typeProblems = check.typeErrors;
        apps.appendChat(appId, { role: 'checks', soft: true, text: check.error, requestId });
        if (check.typeErrors) this.#step(turn, { kind: 'typeProblems', count: check.typeErrors });
      } else if (!check.ok) {
        // Back to the last committed version (a new app that never worked is
        // removed), and rebuild it: a bundle that built but failed to render
        // may already be on disk, and it must not stay there (SPEC 6.2).
        // Every other app the turn changed goes back with it (all or nothing).
        const createdGone = [...turn.created];
        await this.#revertExtras(turn);
        this.#putThemeBack(turn);
        await this.#putPreferencesBack(turn);
        const removed = await this.#discard(appId);
        if (apps.hasEntry(appId)) await this.#bundle(appId).catch(() => {});
        // why: what the sheet says about it (checks failed: say it another way), and the bar's Try again.
        apps.appendChat(appId, { role: 'error', text: check.error, requestId, why: 'checks' });
        turn.result = { error: check.error };
        this.emit({ type: 'error', requestId, appId, message: S.gaveUp, why: 'checks', detail: check.error, removed, auto: turn.auto || undefined, ...(createdGone.length ? { closeApps: createdGone } : {}) });
        return;
      }

      // The look-over: pictures of the screens, one review and fix pass (bounded).
      if (!turn.auto && !turn.cancelled && !removingSelf && (REVIEW === 'all' || (REVIEW === 'new' && turn.isNew)) && this.tester.available()) {
        await this.#review(turn);
        if (turn.cancelled) return this.#stopped(turn);
      }
      // A new app the Hatch agent made on home gets the same look-over as one made by a new-app turn.
      if (!turn.auto && !turn.cancelled && REVIEW !== 'off' && this.tester.available()) {
        for (const id of turn.created) {
          const sub = turn.subs?.get(id);
          if (sub) await this.#review(sub);
          if (turn.cancelled) return this.#stopped(turn);
        }
      }

      // An old-style `AUTOMATION: <request>` line (SPEC 6.9, 2026-12-06 protocol): a quick rule
      // in this app, written before the commit so it lands in the same change.
      let line;
      if (!turn.auto) {
        const wanted = rules.requestsIn(turn.allText ?? answer);
        answer = rules.withoutRequests(answer);
        for (const req of wanted) {
          this.emit({ type: 'tool', requestId, appId, summary: S.automation });
          const r = await this.#planRule(req, appId).catch(() => null);
          if (r?.kind === 'write' && r.app === appId) {
            rules.writeApp(r.app, r.rules);
            rules.touched(r.app, r.rule.id);
            line = r.line;
          } else if (r?.line) line = r.line;
        }
      }

      // 3. commit, with the prompt as the message; 4. Done.
      let message = turn.text;
      if (turn.auto) {
        const landed = this.#landImprovement(turn, answer);
        message = landed.message;
        answer = landed.answer;
      } else {
        // Claude's own one-line summary goes on the history card (Hatch-Summary
        // trailer); the request stays the subject, and the SUMMARY line is not shown.
        turn.summaryLine = summaryLine(turn.allText ?? answer);
        if (turn.removing.ok.length) turn.summaryLine = S.removed(turn.removing.ok.map((r) => r.name));
        if (turn.summaryLine) message = `${turn.text}\n\nHatch-Summary: ${turn.summaryLine}`;
        answer = stripSummary(answer);
      }
      answer = stripRemove(answer);
      // An `OPEN APP:` line: the window that asked opens that app after Done (one of the owner's apps that is there and built).
      const openSaid = turn.auto ? null : openRequestIn(turn.allText ?? answer);
      answer = stripOpen(answer);
      // The look of every app (theme.json), if the agent changed it: kept only as theme.mjs allows, with its own history.
      const themeCommit = this.#landTheme(turn);
      // One commit for every app the turn changed: it shows in each app's
      // Changes, and one Undo or Go back takes all of them back (restore).
      // A change to yet another app after the checks (the look-over) was never checked: put it back.
      const checked = new Set(turn.extras);
      await this.#findExtras(turn);
      const unchecked = turn.extras.filter((x) => !checked.has(x));
      if (unchecked.length) {
        await this.#revertExtras({ ...turn, extras: unchecked });
        turn.extras = turn.extras.filter((x) => checked.has(x));
      }
      // Apps removed by this turn go in the same commit: one Undo or Go back brings them back.
      const name = apps.readManifest(appId)?.name ?? appId;
      const removed = [];
      for (const r of turn.removing.ok) {
        if (await this.#deleteForRemoval(r.id, r.id === appId)) removed.push(r);
      }
      if (removed.length) line = S.removed(removed.map((r) => r.name));
      else if (turn.removing.refused.length) line = S.couldntRemove(turn.removing.refused[0]);
      const extras = [...new Set([...turn.extras, ...removed.map((r) => r.id).filter((x) => x !== appId)])];
      if (extras.length) message += `${message.includes('\n\nHatch-') ? '\n' : '\n\n'}Hatch-Apps: ${[appId, ...extras].join(', ')}`;
      // Only what this turn changed (build 222: an answer-only turn on home committed the layout
      // the owner had dragged, so it showed as a change with Undo and no conversation opened).
      // The turn's own folder goes in only when the turn changed it; then it takes along whatever
      // else was uncommitted there (an app copied in by hand), so Undo has all of it. Home's
      // layout.json (saved as the owner drags, never committed with a turn) and PREFERENCES.md
      // stay out when the turn left them as they were.
      const ownChanged = turn.auto || turn.isNew || turn.mainChanged !== false || removed.some((r) => r.id === appId);
      const leaveOut = git.unchangedSince(turn.before ?? new Map(), await git.dirtyFiles().catch(() => new Map())).filter((f) => f === 'home/layout.json' || f === 'PREFERENCES.md');
      // Hatch-From: whose session wrote it, so Forget everything can take back the PREFERENCES.md lines this app added.
      message = `${message}${message.includes('\n\nHatch-') ? '\n' : '\n\n'}Hatch-From: ${appId}`;
      const commit = await git.commitPaths([...(ownChanged ? [`${appId}/`] : []), ...extras.map((x) => `${x}/`), ...(isReceived(appId) ? [] : ['PREFERENCES.md'])], message, { leaveOut });
      // The smoke check could not run on a build that goes live now: the change stays, and the person is told.
      const untested = !!commit && [...(ownChanged ? [appId] : []), ...extras].some((x) => this.untested.has(x) && !removed.some((r) => r.id === x));
      if (untested) this.#step(turn, { kind: 'untested' });
      const s = apps.session(appId);
      if (!s.started) apps.saveSession(appId, { ...s, started: true });
      apps.appendChat(appId, { role: 'assistant', text: answer, requestId, commit });
      for (const x of extras) {
        // The other app's conversation shows the change too, marked as asked from this app.
        // A new app made on home starts its own conversation with the request.
        const via = turn.created.has(x) ? null : appId;
        apps.appendChat(x, { role: 'user', text: turn.text, requestId, ...(via ? { via } : {}) });
        apps.appendChat(x, { role: 'assistant', text: answer, requestId, commit, ...(via ? { via } : {}) });
      }
      // What git does not keep (chat, session, bundle) waits outside apps/ until the app comes back.
      for (const r of removed) {
        this.pool.drop(r.id);
        apps.stashLeftovers(r.id);
        appLog(appId, `removed "${r.id}" as asked${commit ? `, commit ${commit}` : ''}`);
      }
      const selfGone = removed.some((r) => r.id === appId);
      const openId = openSaid ? this.#appNamed(openSaid, appId) : null;
      const openApp = openId && openId !== 'home' && !removed.some((r) => r.id === openId) && apps.hasEntry(openId) ? openId : null;
      // The app was not on screen: the test run's opening picture is this change's history picture.
      if (commit && !turn.auto && turn.lastTest && !selfGone) keepPictures(appId, commit, null, turn.lastTest);
      // No SUMMARY line from Claude: a small call writes the card line from the diff, after Done.
      if (commit && !turn.auto && !turn.summaryLine) {
        summarizeChange(appId, commit, turn.text).then((line) => line && this.emit({ type: 'summary', appId, commit, summary: line }));
      }
      turn.result = { commit, answer };
      // Chat or dispatch, as the turn turned out: a change is a dispatch, only an answer a chat.
      const style = commit || themeCommit || removed.length || turn.style === 'dispatch' ? 'dispatch' : (turn.style ?? 'chat');
      const created = [...turn.created].filter((x) => extras.includes(x));
      // Only the look changed: the Done is the theme's, so its Undo is the theme's (SPEC 4.0).
      const onlyTheme = !commit && themeCommit;
      // Rules this turn wrote that need a setting or a grant the phone lacks: the Done card asks (never silent).
      const allow = turn.auto ? [] : rules.turnNeeds(turn.rulesBefore);
      // Another app's icon.svg changed in this turn ("make a new icon for X" said on home): its glyph too.
      for (const x of extras) {
        try {
          await refreshGlyph(apps.appDir(x), config.root);
        } catch {}
      }
      if (allow.length) rules.sync();
      if (untested) line = line ? S.untestedToo(line.replace(/\.$/, '')) : S.untested;
      this.emit({
        type: 'done',
        requestId,
        appId: onlyTheme ? 'theme' : appId,
        commit: onlyTheme ? themeCommit : commit,
        isNew: turn.isNew || created.length > 0,
        name: created.length ? (apps.readManifest(created[0])?.name ?? created[0]) : name,
        style,
        ...(created.length ? { created } : {}),
        ...(themeCommit ? { theme: theme.readTheme() } : {}),
        answer: firstLine(answer),
        ...(line ? { line } : {}),
        ...(allow.length ? { allow } : {}),
        ...(removed.length ? { removedApps: removed.map((r) => r.id) } : {}),
        ...(openApp ? { openApp } : {}),
        ms: Date.now() - t0,
        rounds: turn.rounds,
        model: turn.model ?? null,
        timing: turn.timing ?? null,
        typeProblems: turn.typeProblems || 0,
        auto: turn.auto || undefined,
        ...(extras.length ? { apps: [appId, ...extras] } : {}),
      });
    } catch (e) {
      if (turn.cancelled) return this.#stopped(turn);
      await this.#findExtras(turn).catch(() => {});
      await this.#revertExtras(turn).catch(() => {});
      this.#putThemeBack(turn);
      await this.#putPreferencesBack(turn);
      turn.result = { error: String(e?.message || e), needs: e?.needs };
      apps.appendChat(appId, { role: 'error', text: String(e?.message || e), requestId, why: e?.needs === 'login' || e?.needs === 'limit' ? e.needs : 'reach' });
      if (e?.needs) return this.emit({ type: 'needs', requestId, kind: e.needs, detail: e.detail || null });
      this.emit({ type: 'error', requestId, appId, message: S.couldntReach, why: 'reach', detail: String(e?.message || e) });
    }
  }

  // ---- turns that change other apps too (owner 2026-12-07) ---------------

  /** Marks another app as being changed by this turn (once): its status ring, and no live reloads of half-written files. */
  #touching(turn, otherId) {
    turn.touched ??= new Set();
    if (turn.touched.has(otherId)) return;
    turn.touched.add(otherId);
    // A change Hatch will put back (an app from someone else on either side) is not shown as one.
    if (turn.auto || isReceived(turn.appId) || isReceived(otherId)) return;
    this.emit({ type: 'touching', requestId: turn.requestId, appId: otherId, from: turn.appId, name: apps.readManifest(otherId)?.name ?? otherId });
  }

  /**
   * Which other app folders this turn changed (git status against the snapshot
   * taken before Claude ran), into turn.extras. Changes it may not keep are put
   * back at once: any change by a turn for an app from someone else (it keeps
   * its locks and changes only itself), changes to an app from someone else,
   * to a folder that was not an app before the turn, or to an app another turn
   * is changing right now.
   */
  async #findExtras(turn) {
    if (!turn.before) return;
    const now = await git.dirtyFiles().catch(() => null);
    if (!now) return;
    const changed = git.appsChangedBetween(turn.before, now);
    turn.mainChanged = changed.has(turn.appId);
    changed.delete(turn.appId);
    // An app from someone else changes only itself; so does an overnight pass (nobody asked for more).
    const ownReceived = isReceived(turn.appId) || !!turn.auto;
    const busy = new Set();
    for (const t of this.turns.values()) {
      if (t === turn) continue;
      busy.add(t.appId);
      for (const x of t.extras ?? []) busy.add(x);
    }
    const keep = [];
    for (let id of [...changed].sort()) {
      if (!apps.ID_RE.test(id) || (apps.RESERVED.has(id) && id !== 'home')) {
        // Never an app, so in no commit and no Undo: it does not stay.
        await git.revertToDirty(id, turn.before, turn.existed?.has(id)).catch(() => {});
        continue;
      }
      if (busy.has(id)) continue; // another turn's work, not ours
      // A new app the Hatch agent made on home (owner 2026-12-07): a new folder with an app.json.
      if (turn.hatch && !turn.auto && !turn.existed?.has(id)) {
        const made = this.#adoptCreated(turn, id);
        if (made) {
          keep.push(made);
          continue;
        }
      }
      const allowed = !ownReceived && turn.existed?.has(id) && apps.readManifest(id) != null && !isReceived(id);
      if (!allowed) {
        await git.revertToDirty(id, turn.before, turn.existed?.has(id)).catch(() => {});
        appLog(turn.appId, `put back a change to "${id}": ${ownReceived ? 'this turn changes only its own app' : 'that app may not be changed from here'}`);
        if (turn.existed?.has(id) && apps.hasEntry(id)) await this.#bundle(id).catch(() => {});
        continue;
      }
      keep.push(id);
      this.#touching(turn, id);
    }
    turn.extras = keep;
  }

  /**
   * A folder the Hatch agent made this turn, as a new app: its app.json filled in the way
   * writePlaceholder writes one, its id moved when it is a removed app's (Bring back must never
   * land on it). Announced once (appCreated: the icon and the birth). The id, or null when it is
   * not an app (no app.json): then findExtras puts it back.
   */
  #adoptCreated(turn, id, { final = true } = {}) {
    let m = apps.readManifest(id);
    if (!m || typeof m !== 'object') return null;
    const clash = fs.existsSync(apps.removedDir(id)) || this.reserved.has(id) || idTaken(id);
    // Mid-turn the agent is still writing here: only the icon, nothing moved or rewritten.
    if (!final) {
      if (clash || turn.created.has(id)) return null;
      addOwn(id);
      turn.created.add(id);
      this.#dispatching(turn);
      this.emit({ type: 'appCreated', requestId: turn.requestId, appId: id, name: String(m.name || id).slice(0, 40) });
      return id;
    }
    if (clash) {
      const to = apps.newAppId(m.name || id, (x) => this.reserved.has(x) || x === id);
      try {
        fs.renameSync(apps.appDir(id), apps.appDir(to));
      } catch {
        return null;
      }
      appLog(turn.appId, `new app "${id}" moved to "${to}": a removed app keeps "${id}"`);
      id = to;
    }
    addOwn(id);
    const name = typeof m.name === 'string' && m.name.trim() ? m.name.trim().slice(0, 40) : id;
    const full = { color: '#3F6FD8', bar: 'auto', background: false, ...m, id, name, entry: m.entry || 'index.tsx', origin: 'local' };
    if (JSON.stringify(full) !== JSON.stringify(m)) fs.writeFileSync(path.join(apps.appDir(id), 'app.json'), JSON.stringify(full, null, 2) + '\n');
    if (!turn.created.has(id)) {
      turn.created.add(id);
      this.#dispatching(turn);
      this.emit({ type: 'appCreated', requestId: turn.requestId, appId: id, name });
    }
    return id;
  }

  /** Puts every other app this turn changed back as it was before the turn, and rebuilds it (a new one is removed). */
  async #revertExtras(turn) {
    for (const id of turn.extras ?? []) {
      const isNewOne = !!turn.created?.has(id);
      await git.revertToDirty(id, turn.before, !isNewOne).catch(() => {});
      if (isNewOne) {
        turn.created.delete(id);
        this.pool.drop(id);
        continue;
      }
      try {
        await refreshGlyph(apps.appDir(id), config.root);
      } catch {}
      if (apps.hasEntry(id)) await this.#bundle(id).catch(() => {});
    }
    turn.extras = [];
  }

  // ---- removing apps (owner 2026-12-07: Claude removes an app when asked) ----

  /**
   * The apps a turn's `REMOVE APP:` lines name, checked: {ok: [{id, name}], refused: [name]}.
   * Allowed: this app, or another of the owner's own apps (never home, never an
   * app from someone else unless the turn is in that app, never an app another
   * turn is changing, never an overnight pass), and only an app with a commit,
   * so Undo can bring it back.
   */
  async #removalsIn(turn, text) {
    const ok = [];
    const refused = [];
    for (const said of removeRequestsIn(text)) {
      const id = this.#appNamed(said, turn.appId);
      const name = (id && apps.readManifest(id)?.name) || String(said).replace(/^["'`]+|["'`]+$/g, '').slice(0, 40);
      if (id && ok.some((r) => r.id === id)) continue;
      if (id && (await this.#mayRemove(id, turn))) ok.push({ id, name });
      else refused.push(name);
    }
    return { ok, refused };
  }

  /** An app id from what Claude wrote: "this", the folder id, or the app's name. Null when none matches. */
  #appNamed(said, here) {
    const w = String(said || '').replace(/^["'`]+|["'`.]+$/g, '').trim();
    if (/^(this|this app|it|self)$/i.test(w)) return here;
    const lower = w.toLowerCase();
    if (apps.ID_RE.test(lower) && apps.readManifest(lower)) return lower;
    for (const id of appFolders()) {
      if (!apps.ID_RE.test(id)) continue;
      const n = apps.readManifest(id)?.name;
      if (typeof n === 'string' && n.trim().toLowerCase() === lower) return id;
    }
    return null;
  }

  async #mayRemove(id, turn) {
    if (id === 'home' || apps.RESERVED.has(id) || !apps.readManifest(id)) return false;
    // An app from someone else removes only itself; nothing else removes it.
    if (turn && id !== turn.appId && (isReceived(turn.appId) || isReceived(id))) return false;
    for (const t of this.turns.values()) {
      if (t === turn) continue;
      if (t.appId === id || (t.extras ?? []).includes(id)) return false;
    }
    return git.hasCommits(id);
  }

  /**
   * Deletes a removed app's files for the next commit (.hatch/, dist/ stay for
   * stashLeftovers). The turn's own app goes back to its last commit first, so
   * Undo brings back the last version that worked. False when it is not there.
   */
  async #deleteForRemoval(id, self) {
    if (!fs.existsSync(apps.appDir(id))) return false;
    if (self) await git.discard(id);
    if (!fs.existsSync(apps.appDir(id))) return false;
    apps.deleteAppFiles(id);
    return true;
  }

  /**
   * Remove from home (press and hold an icon): the same removal as a turn's,
   * as its own commit, so Bring back or Go back brings it back. Resolves
   * {ok, commit} and broadcasts {type:"appRemoved"}.
   */
  async removeApp({ appId, requestId }) {
    return this.queued(appId, async () => {
      if (appId === 'home' || apps.RESERVED.has(appId) || !apps.readManifest(appId)) return { ok: false, commit: null };
      const name = apps.readManifest(appId)?.name ?? appId;
      // What it has uncommitted (or an app copied in by hand, never in git) is kept first, so all of it can come back.
      await git.commitPaths([`${appId}/`], `Keep ${name}`);
      if (!(await this.#mayRemove(appId, null))) return { ok: false, commit: null };
      apps.deleteAppFiles(appId);
      const commit = await git.commitPaths([`${appId}/`], `Remove ${name}\n\nHatch-Summary: ${S.removed([name])}`);
      this.pool.drop(appId);
      apps.stashLeftovers(appId);
      appLog(appId, `removed from home${commit ? `, commit ${commit}` : ''}`);
      this.emit({ type: 'appRemoved', requestId, appId, name, commit });
      return { ok: true, commit };
    });
  }

  /**
   * The checks for the turn's app and every other app it changed. The others
   * are built, rendered (home on screen) or test-run like the app itself.
   * {ok} or {ok:false, stage, error, soft, typeErrors, failedApps}.
   */
  async #checksAll(turn, { skipMain = false } = {}) {
    const main = skipMain ? { ok: true } : await this.#checks(turn);
    if (!turn.extras?.length) return main.ok ? main : { ...main, failedApps: [turn.appId] };
    const results = [[turn.appId, main]];
    for (const id of turn.extras) {
      turn.subs ??= new Map();
      let sub = turn.subs.get(id);
      if (!sub) {
        sub = { requestId: turn.requestId, appId: id, isNew: !!turn.created?.has(id), auto: turn.auto, steps: [], rounds: 0, firstBundle: false, final: false, parent: turn };
        turn.subs.set(id, sub);
      }
      sub.rounds = turn.rounds;
      sub.selfTestTaps = turn.auto ? 0 : undefined;
      results.push([id, await this.#checks(sub)]);
    }
    const failed = results.filter(([, r]) => !r.ok);
    if (!failed.length) return { ok: true };
    const label = (id) => (id === turn.appId ? '' : `In ../${id} (${id === 'home' ? 'the home screen app' : `the app "${apps.readManifest(id)?.name ?? id}"`}), which this turn also changed:\n`);
    return {
      ok: false,
      stage: failed[0][1].stage,
      error: failed.map(([id, r]) => label(id) + r.error).join('\n\n').slice(0, 6000),
      soft: failed.every(([, r]) => r.soft),
      typeErrors: failed.reduce((n, [, r]) => n + (r.typeErrors || 0), 0),
      failedApps: failed.map(([id]) => id),
    };
  }

  /**
   * One look-over pass (see REVIEW_MAX_MS). Never throws; leaves the app either
   * reviewed and passing its checks, or exactly as it was before the review.
   */
  async #review(turn) {
    const { appId, requestId } = turn;
    const t0 = Date.now();
    const dir = apps.appDir(appId);
    const before = snapshot(dir);
    this.emit({ type: 'tool', requestId, appId, summary: S.polishing });
    turn.status = S.polishing;
    const test = await this.tester.run(appId, { taps: 3, tag: 'review', timeoutMs: 40000 });
    const testMs = Date.now() - t0;
    if (!test || test.skipped || !(test.shots || []).some((s) => s.file)) {
      appLog(appId, `look-over skipped: no pictures (${testMs} ms)`);
      turn.timing = { ...(turn.timing || {}), reviewMs: Date.now() - t0, reviewTestMs: testMs, reviewed: false };
      return;
    }
    turn.lastTest = test;
    let outcome = 'kept';
    turn.reviewing = true;
    let timer;
    try {
      const icon = path.join(dir, '.hatch', 'icon.png');
      const prompt =
        `Look over the app you just made, as a demanding product designer would, before the person sees it.\n\n` +
        `${describeReport(test, 'Pictures of its screens')}\n` +
        (fs.existsSync(icon) ? `Its home screen icon, as Hatch draws it: ${icon} (read it too).\n` : '') +
        `\nRead every picture. Check them against "The premium checklist" and the Avoid list in CLAUDE.md. Then fix the three most visible problems ` +
        `(a missing or timid signature, generic stock widgets, a weak hierarchy count first), ` +
        `in as few edits as you can (this pass is short: no new features, no rewrites). If it already meets the checklist, change nothing. ` +
        `Keep every action and saved key working. Reply with one short line for yourself, not for the person.`;
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error('look-over took too long'), { reviewTimeout: true })), Math.max(Math.min(10000, REVIEW_MAX_MS), REVIEW_MAX_MS - testMs));
      });
      const reviewing = this.#claudeTurn(turn, prompt);
      reviewing.catch(() => {}); // after a timeout it rejects when its process is stopped
      await Promise.race([reviewing, timeout]);
      clearTimeout(timer);
      if (turn.cancelled) return;
      const check = await this.#checks(turn);
      if (!check.ok && !check.soft) {
        outcome = 'dropped (checks failed)';
        restoreSnapshot(dir, before);
        await this.#bundle(appId).catch(() => {});
      } else if (snapshotChanged(dir, before)) {
        this.#step(turn, { kind: 'polished' });
        outcome = 'changed';
      } else outcome = 'no changes';
    } catch (e) {
      clearTimeout(timer);
      if (turn.cancelled) return;
      outcome = e?.reviewTimeout ? 'dropped (time)' : `dropped (${String(e?.message || e).slice(0, 80)})`;
      // A review cut off mid-edit: stop that claude process and put the files back.
      this.pool.drop(appId);
      clearTimeout(turn.liveTimer);
      turn.final = true;
      if (turn.liveBundle) await turn.liveBundle.catch(() => {});
      restoreSnapshot(dir, before);
      await this.#bundle(appId).catch(() => {});
    } finally {
      turn.reviewing = false;
    }
    const ms = Date.now() - t0;
    turn.timing = { ...(turn.timing || {}), reviewMs: ms, reviewTestMs: testMs, reviewed: outcome };
    appLog(appId, `look-over: ${outcome}, ${Math.round(ms / 1000)} s (pictures ${Math.round(testMs / 1000)} s)`);
    console.log(new Date().toISOString(), `look-over ${appId}: ${outcome}, ${ms} ms`);
  }

  /** Records one sheet step (chat.jsonl) and, unless `announce` is false, tells the client. */
  #step(turn, st, announce = true) {
    turn.steps.push(st);
    apps.appendChat(turn.appId, { role: 'step', ...st, requestId: turn.requestId });
    if (announce) this.emit({ type: 'tool', requestId: turn.requestId, appId: turn.appId, steps: collapseSteps(turn.steps) });
  }

  /**
   * The crash screen's "Fix it" (SPEC 3.3): one turn in the app's session
   * with the error and the log tail, shown in the chat and History as "Fix it".
   */
  async fix({ appId, error, requestId }) {
    if (!apps.isApp(appId)) return this.emit({ type: 'error', requestId, message: S.couldntReach });
    if (Date.now() < this.limitedUntil) {
      return this.emit({ type: 'needs', requestId, kind: 'limit', detail: { resetsAt: this.limitedUntil } });
    }
    const turn = { requestId, appId, text: S.fixIt, isNew: false, name: null, cancelled: false, fixed: false, rounds: 0, firstBundle: false, steps: [] };
    turn.claudeText = this.#fixPrompt(appId, { stage: 'crash', error: String(error || 'the app stopped with an error').slice(0, 4000) });
    this.turns.set(requestId, turn);
    this.emit({ type: 'started', requestId, appId, isNew: false, name: apps.readManifest(appId)?.name ?? appId, summary: S.fixingIt, style: 'dispatch' });
    return this.#enqueue(appId, requestId, () => this.#runTurn(turn)).finally(() => this.turns.delete(requestId));
  }

  /**
   * An overnight improvement turn (SPEC 4.4): like any turn in the app's
   * session, but nobody watches it. Not announced with 'started' (no bar
   * shows it); 'done' and 'error' carry auto:true. The checks include a
   * self-test that taps through the app (`taps`, pictures under
   * .hatch/selftest/after). Resolves {commit, answer, summary} or {error, needs}.
   */
  async improve({ appId, text, claudeText, requestId, taps = 6, landAs = 'overnight', rule = null }) {
    if (!apps.isApp(appId)) return { error: 'no such app' };
    if (Date.now() < this.limitedUntil) return { error: 'usage limit', needs: 'limit' };
    const turn = { requestId, appId, text, claudeText, auto: true, landAs, rule, isNew: false, name: null, cancelled: false, fixed: false, rounds: 0, firstBundle: false, steps: [], selfTestTaps: taps, selfTestTag: 'after' };
    this.turns.set(requestId, turn);
    await this.#enqueue(appId, requestId, () => this.#runTurn(turn)).finally(() => this.turns.delete(requestId));
    return { ...(turn.result || { error: 'stopped' }), summary: turn.summary ?? null, afterTest: turn.lastTest ?? null };
  }

  /**
   * A Hatch update merged into a built-in app the owner changed
   * (defaults.mjs mergeOne): the files are already written, conflicts marked.
   * Runs inside that app's queue (defaults.updateAll uses queued), with a
   * working slot. Conflicts get one Claude turn, bounded by MERGE_MAX_MS, to
   * resolve them keeping the owner's intent; then the normal checks and a
   * self-test render (no taps: home's icons would open apps). When the checks
   * fail (after a clean merge or after the conflict turn) Claude gets one more
   * turn with the real error to fix it. What Claude said and how it ended go
   * to the app's log and its chat, as one "Hatch update" turn.
   * Never commits and never throws: resolves {ok, reason?, said?}; the caller
   * commits, or puts the owner's version back.
   */
  async resolveUpdate({ appId, conflicts = [], merged = [], version = '' }) {
    const requestId = `update-${appId}-${Date.now()}`;
    const turn = { requestId, appId, text: S.updateMerge, auto: true, isNew: false, name: null, cancelled: false, fixed: false, rounds: 0, firstBundle: false, steps: [], selfTestTaps: 0, selfTestTag: 'update' };
    const short = version.slice(0, 8);
    const said = [];
    // The chat shows the update as one turn: Hatch's request, then what Claude said, or why it waits.
    let inChat = false;
    const toChat = () => {
      if (inChat) return;
      inChat = true;
      apps.appendChat(appId, { role: 'user', text: S.updateMerge, requestId, auto: true });
    };
    const ended = (r) => {
      const words = said.filter(Boolean).join(' ');
      if (r.ok) {
        appLog(appId, `Hatch update ${short}: merged${conflicts.length ? `, resolved ${conflicts.join(', ')}` : ''}${turn.fixed ? ', fixed after the checks' : ''}, checks passed${words ? `. Claude: ${failureLine(words, 400)}` : ''}`);
        if (inChat) apps.appendChat(appId, { role: 'assistant', text: words || S.updateMerged, requestId });
      } else {
        appLog(appId, `Hatch update ${short}: not merged: ${r.reason}${words ? `. Claude: ${failureLine(words, 400)}` : ''}`);
        if (inChat) apps.appendChat(appId, { role: 'error', text: `${words ? `${words}\n\n` : ''}${r.reason}`, requestId, why: 'checks' });
      }
      return words ? { ...r, said: failureLine(words, 400) } : r;
    };
    await this.#slot(requestId);
    let timer;
    try {
      const oneTurn = async (prompt) => {
        if (Date.now() < this.limitedUntil) throw new Error('usage limit');
        toChat();
        const timeout = new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error(`the merge took longer than ${Math.round(MERGE_MAX_MS / 1000)} s`)), MERGE_MAX_MS);
        });
        const run = this.#claudeTurn(turn, prompt);
        run.catch(() => {}); // after a timeout it rejects when its process is stopped
        try {
          said.push(String((await Promise.race([run, timeout])) ?? '').trim());
        } catch (e) {
          // Cut off mid-edit: stop that claude process; the caller puts the files back.
          this.pool.drop(appId);
          throw e;
        } finally {
          clearTimeout(timer);
          clearTimeout(turn.liveTimer);
          turn.final = true;
          if (turn.liveBundle) await turn.liveBundle.catch(() => {});
        }
      };
      const intro =
        `Hatch has a new version of this built-in app's code (${short}). The person changed this app before, ` +
        `and those changes must stay. Hatch merged its update into their version`;
      // A three-way merge joins what both sides added in different places without a marker,
      // so the same thing can now be there twice (2026-12-10: the owner's and Hatch's
      // SearchField, both added to drawer.tsx, did not build).
      const twice =
        `Where both added the same thing in different places (a function, a component, a type, an import, a state ` +
        `variable, a prop), the merged file now has it twice, outside the marked places: keep one, Hatch's version ` +
        `with what the person's did added, and make every use fit it.`;
      const reply = `Reply with one or two plain lines on what you kept of theirs and what you brought in from the update.`;
      if (conflicts.length) {
        await oneTurn(
          `${intro}, but in ${conflicts.join(', ')} both changed the same lines. Those places are marked:\n` +
            `<<<<<<< yours (the person's version)\n||||||| shipped before (what both started from)\n=======\n>>>>>>> Hatch update (the new version)\n\n` +
            `Resolve every marked place: keep what the person wanted (their intent, their look and behaviour), and bring in what Hatch's update fixes or adds around it. ` +
            `Remove every marker line. ${twice} Change nothing else unless the merge needs it to build. Do not touch layout.json. ${reply}`
        );
      }
      let check = await this.#checks(turn);
      if (!check.ok && !check.soft) {
        appLog(appId, `Hatch update ${short}: checks failed after the merge, one fix turn: ${failureLine(check.error)}`);
        turn.fixed = true;
        await oneTurn(
          `${intro} (files: ${merged.join(', ') || 'none'}${conflicts.length ? `; the marked places are resolved` : ''}). The merged code does not pass the checks:\n\n${check.error}\n\n` +
            `${twice} Fix it with the smallest change that keeps both the person's changes and Hatch's update. Do not touch layout.json. ${reply}`
        );
        check = await this.#checks(turn);
      }
      if (!check.ok && !check.soft) return ended({ ok: false, reason: `checks: ${failureLine(check.error)}` });
      return ended({ ok: true });
    } catch (e) {
      return ended({ ok: false, reason: failureLine(e?.message || e) });
    } finally {
      clearTimeout(timer);
      this.#release();
    }
  }

  /** Builds an app again from its files (after a Hatch update put the owner's version back). */
  rebundle(appId) {
    return this.#bundle(appId);
  }

  /** The build number of the last bundle hatchd wrote for appId this run, or null. */
  bundleSeqOf(appId) {
    return this.lastSeq.get(appId) ?? null;
  }

  /**
   * After a Hatch update (afterUpdate.mjs, SPEC 3.3 "Getting fixed"): build
   * the app again against the new host and run the normal checks, with a
   * render-only self-test when a client offers one. Queued behind any turn on
   * the app, no working slot, no Claude. Type errors alone (and an icon glyph)
   * do not count as broken, as in every turn (SPEC 4.4). Resolves {ok:true}
   * or {ok:false, stage, error}.
   */
  checkApp(appId) {
    return this.queued(appId, async () => {
      if (!apps.hasEntry(appId)) return { ok: false, stage: 'bundle', error: 'app.json or index.tsx is missing' };
      const turn = { requestId: `check-${appId}-${Date.now()}`, appId, auto: true, isNew: false, steps: [], rounds: 0, firstBundle: true, selfTestTaps: 0, selfTestTag: 'update' };
      const r = await this.#checks(turn);
      if (r.ok || r.soft) return { ok: true, typeErrors: r.typeErrors || 0 };
      return { ok: false, stage: r.stage, error: r.error };
    });
  }

  /**
   * The fix turn after a Hatch update broke an app (afterUpdate.mjs): one turn
   * in the app's own session, queued like any turn (one at a time per app, at
   * most 2 apps working), recorded as a normal change with Undo ("Fix after
   * the Hatch update"). Announced with 'started', so the bar and the Getting
   * fixed screen show its steps. Resolves {commit, answer} or {error, needs?}.
   */
  async fixAfterUpdate({ appId, requestId, error, version }) {
    if (!apps.isApp(appId)) return { error: 'no such app' };
    if (Date.now() < this.limitedUntil) return { error: 'usage limit', needs: 'limit', detail: { resetsAt: this.limitedUntil } };
    const name = apps.readManifest(appId)?.name ?? appId;
    const turn = { requestId, appId, text: S.updateFixText, isNew: false, name: null, cancelled: false, fixed: false, rounds: 0, firstBundle: false, steps: [], afterUpdate: true, selfTestTaps: 0, selfTestTag: 'update' };
    turn.claudeText = this.#afterUpdatePrompt(appId, String(error || 'the app stopped working').slice(0, 4000), version);
    this.turns.set(requestId, turn);
    this.emit({ type: 'started', requestId, appId, isNew: false, name, summary: S.updateFixing, style: 'dispatch', afterUpdate: true });
    await this.#enqueue(appId, requestId, () => this.#runTurn(turn)).finally(() => this.turns.delete(requestId));
    return turn.result || { error: 'stopped' };
  }

  #afterUpdatePrompt(appId, error, version) {
    const log = apps.logTail(appId, 40);
    return (
      `Hatch was updated to version ${version} and this app stopped working:\n\n${error}\n\n` +
      (log ? `Last lines of /sdcard/Hatch/logs/${appId}.log:\n${log}\n\n` : '') +
      `Fix it so it works as before; keep the owner's changes. Follow "After a Hatch update" in CLAUDE.md: ` +
      `the kit and the host's libraries may have changed (../../sdk/kit.d.ts, ../../sdk/hatch.d.ts), so adapt this app's code to them with the smallest change. ` +
      `Keep how it looks and works, never change stored data or its shape` +
      (appId === 'home' ? `, and do not touch layout.json (the owner's icons and pages)` : '') +
      `. Do not reply about the error; say what the app does now.` +
      importedContext(appId, appSource(appId)) +
      SUMMARY_ASK
    );
  }

  /**
   * Where a finished overnight change lands (SPEC 4.4). Today: at once, as a
   * normal history entry marked "Hatch-Auto: overnight" (autoApply true;
   * nightly.mjs does not start a pass when it is false). "Propose, then
   * approve in the morning" hooks in here: keep the diff in a proposal store
   * and git.discard instead of committing.
   */
  #landImprovement(turn, answer) {
    const m = String(turn.allText ?? answer).match(/^\s*SUMMARY:\s*(.+?)\s*:\s*(.+?)\s*$/im);
    const what = (m?.[1] || firstLine(answer) || 'A small improvement').slice(0, 80);
    const why = (m?.[2] || '').slice(0, 120);
    turn.summary = { what, why };
    const shown = String(answer).replace(/^\s*SUMMARY:.*$/im, '').trim();
    if (turn.landAs === 'rule') {
      return { message: `${what}\n\nHatch-Auto: rule\nHatch-Rule: ${String(turn.rule || '').slice(0, 60)}${why ? `\nHatch-Why: ${why}` : ''}`, answer: what, shown };
    }
    return {
      message: `${what}\n\nHatch-Auto: overnight${why ? `\nHatch-Why: ${why}` : ''}`,
      answer: why ? `${what}: ${why}` : what,
      shown,
    };
  }

  /** Ask Claude and plan; one more try when its answer does not validate. */
  async #planRule(text, from) {
    const ctx = { actions: listActions(), collections: getCatalog(), appId: from && apps.ID_RE.test(from) ? from : null, owner: rules.ownerFor(from) };
    let a = await rules.ask(text, ctx);
    if (a.op === 'error') return { kind: 'error', login: !!a.login };
    let p = rules.plan(a, { from });
    if (p.kind === 'invalid') {
      a = await rules.ask(text, { ...ctx, note: p.errors.join('; ') });
      p = a.op === 'error' ? { kind: 'error', login: !!a.login } : rules.plan(a, { from });
      if (p.kind === 'invalid') p = { kind: 'cant', line: rules.LINES.cant };
    }
    return p;
  }

  /**
   * A rule's `claude` step (SPEC 6.9): a background turn on one of the owner's
   * apps, at most rules.CLAUDE_PER_DAY a day, committed with a Hatch-Rule
   * trailer so Changes shows it and Undo works. Resolves {commit, line} or
   * {skipped} / {error}.
   */
  async ruleTask({ appId, prompt, rule, requestId, answer = null, notifications = null }) {
    if (!apps.isApp(appId) || !rules.isLocalApp(appId)) return { skipped: 'not one of your apps' };
    // "answer": Claude only reads and answers values for the rule's later steps (ruleAsk.mjs).
    if (Array.isArray(answer) && answer.length) {
      if (Date.now() < this.limitedUntil) return { error: 'usage limit' };
      if (!rules.claudeTake({ app: appId, rule, ask: true }).ok) return { skipped: 'daily limit' };
      return ruleAsk({ prompt, rule, fields: answer, notifications });
    }
    const take = rules.claudeTake({ app: appId, rule });
    if (!take.ok) return { skipped: 'daily limit' };
    const claudeText =
      `This is a background task from the automation "${rule}" in Hatch. Nobody is watching; nobody can answer questions.\n\n${prompt}${notificationsBlock(notifications)}\n\n` +
      `Make only the change asked for. Never delete or reset the person's data. ` +
      `End your reply with one line "SUMMARY: <what changed, under 8 plain words>: <why>".`;
    const r = await this.improve({ appId, requestId, text: `Automation: ${rule}`, claudeText, taps: 0, landAs: 'rule', rule });
    if (!r.commit) return { error: String(r.error || 'no change').slice(0, 200) };
    return { commit: r.commit, line: r.summary?.what ?? 'Changed', left: take.left };
  }

  /** The agent's edit to theme.json, checked and recorded (its own history and Undo). The change id, or null. */
  #landTheme(turn) {
    if (turn.themeBefore === undefined) return null;
    const now = readRaw(theme.themeFile());
    if (now === turn.themeBefore) return null;
    let next = null;
    let before = {};
    try {
      next = JSON.parse(now ?? '{}');
    } catch {}
    try {
      before = theme.validTheme(JSON.parse(turn.themeBefore ?? '{}'));
    } catch {}
    if (!next) {
      this.#putThemeBack(turn);
      turn.themeBefore = undefined;
      return null;
    }
    turn.themeBefore = undefined;
    const id = theme.applyTheme(next, turn.text, before);
    if (!id) theme.writeTheme(next); // same look: only keys theme.mjs allows stay in the file
    return id;
  }

  /** theme.json exactly as before the turn (a stopped or failed turn changes nothing). */
  #putThemeBack(turn) {
    if (turn.themeBefore === undefined) return;
    try {
      if (readRaw(theme.themeFile()) === turn.themeBefore) return;
      if (turn.themeBefore === null) fs.rmSync(theme.themeFile(), { force: true });
      else fs.writeFileSync(theme.themeFile(), turn.themeBefore);
    } catch {}
  }

  /** PREFERENCES.md the same: every later turn reads it, so a line from a turn that changed nothing must not stay. */
  async #putPreferencesBack(turn) {
    if (turn.before && !isReceived(turn.appId)) await git.revertFile('PREFERENCES.md', turn.before).catch(() => {});
  }

  async #stopped(turn) {
    if (turn.before) {
      await this.#findExtras(turn).catch(() => {});
      const createdGone = [...(turn.created ?? [])];
      await this.#revertExtras(turn).catch(() => {});
      if (createdGone.length) turn.closeApps = createdGone;
    }
    this.#putThemeBack(turn);
    await this.#putPreferencesBack(turn);
    const removed = await this.#discard(turn.appId).catch(() => false);
    if (!removed) await this.#bundle(turn.appId).catch(() => {});
    apps.appendChat(turn.appId, { role: 'stopped', requestId: turn.requestId });
    this.emit({ type: 'done', requestId: turn.requestId, appId: turn.appId, commit: null, stopped: true, removed, ...(turn.closeApps ? { closeApps: turn.closeApps } : {}) });
  }

  /**
   * Back to the last committed version. An app that never had a working
   * version has nothing to go back to, so its folder is removed (git.discard)
   * and stays removed: no chat line or warm claude brings it back. Returns
   * true when the app is gone.
   */
  async #discard(appId) {
    await git.discard(appId);
    if (fs.existsSync(apps.appDir(appId))) return false;
    this.pool.drop(appId);
    return true;
  }

  #fixPrompt(appId, check) {
    const log = apps.logTail(appId);
    const what =
      check.stage === 'crash'
        ? 'The app crashed while the person was using it, and they tapped "Fix it".'
        : `Your change did not work: ${check.stage === 'render' ? 'the app threw an error when it opened' : 'the app could not be built'}.`;
    return (
      `${what}\n\n` +
      `${check.error}\n\n` +
      (log ? `Last lines of /sdcard/Hatch/logs/${appId}.log:\n${log}\n\n` : '') +
      `Fix it with the smallest change that keeps what the person asked for. Do not reply about the error; say what the app does now.`
    );
  }


  /** The follow-up after failed checks (SPEC 4.4): same session, every failure at once, for every app the turn changed. */
  #checksFailedPrompt(appId, check) {
    const failed = check.failedApps?.length ? check.failedApps : [appId];
    const logs = check.stage === 'render' || check.stage === 'test'
      ? failed.map((id) => [id, apps.logTail(id, 40)]).filter(([, l]) => l)
      : [];
    return (
      `The checks failed:\n\n${check.error}\n\n` +
      logs.map(([id, log]) => `Last lines of /sdcard/Hatch/logs/${id}.log:\n${log}\n\n`).join('') +
      `Fix them with the smallest change that keeps what the person asked for. ` +
      `"${TEST_RUN_BLOCKED}: ..." is never an error: the test run leaves that phone feature out on purpose, so keep code that uses it. ` +
      `UI-thread code (worklets, useAnimatedStyle, gesture callbacks) may only call functions marked 'worklet'; use scheduleOnRN for anything else. ` +
      `Do not reply about the errors; say what the app does now.`
    );
  }

  /** One claude turn on the app's warm process; streams text and steps to the client. */
  async #claudeTurn(turn, text) {
    const { appId, requestId } = turn;
    const s = apps.session(appId);
    const proc = this.pool.get(appId, apps.appDir(appId), s, { received: isReceived(appId) });
    turn.proc = proc;
    turn.final = false;
    let lastLine = '';
    let answer = '';
    const writes = new Set();
    const pending = new Map();
    const started = Date.now();
    const warm = proc.alive;
    const result = await proc.run(text, (ev) => {
      if (ev.kind === 'text') {
        const said = ev.text.match(EARLY_RE);
        if (said) {
          ev = { ...ev, text: ev.text.slice(said[0].length) };
          if (!turn.auto && !turn.style) {
            if (said[1].toLowerCase() === 'change') this.#dispatching(turn);
            else {
              turn.style = 'chat';
              this.emit({ type: 'style', requestId, appId, style: 'chat' });
            }
          }
          if (!ev.text.trim()) return;
        }
        // The reply is the text after the last tool use: what Claude says
        // between tools ("Good. Now the notes.") is working talk, not the answer.
        answer += (answer ? '\n' : '') + ev.text;
        // Every text of the turn, for the SUMMARY line (it may come before the last tool use).
        turn.allText = (turn.allText ? `${turn.allText}\n` : '') + ev.text;
        this.emit({ type: 'text', requestId, delta: ev.text });
      } else if (ev.kind === 'tool') {
        answer = '';
        pending.set(ev.id, ev);
        const line = stepLine(ev);
        const st = sheetStep(ev);
        if (st) this.#step(turn, st, false);
        this.emit({ type: 'tool', requestId, appId, summary: line ?? lastLine, step: ev.name, steps: collapseSteps(turn.steps) });
        if (line) turn.status = line;
        if (line) lastLine = line;
      } else if (ev.kind === 'toolResult') {
        const tool = pending.get(ev.id);
        pending.delete(ev.id);
        if (tool && /^(Write|Edit|MultiEdit|Bash)$/.test(tool.name) && !ev.isError) {
          writes.add(tool.input?.file_path);
          // A write into another app's folder (a home screen button for this app):
          // that app shows as being changed, and its watcher waits for the checks.
          const other = otherAppOf(tool.input?.file_path, appId);
          if (other && turn.hatch && !turn.existed?.has(other)) {
            // A new app taking shape: its icon appears once app.json is there.
            if (/app\.json$/.test(String(tool.input?.file_path))) this.#adoptCreated(turn, other, { final: false });
          } else if (other) this.#touching(turn, other);
          if (tool.name !== 'Bash') this.#dispatching(turn);
          this.#scheduleLiveBundle(turn);
        }
      } else if (ev.kind === 'login') {
        turn.needs = { needs: 'login' };
      } else if (ev.kind === 'limit') {
        this.limitedUntil = ev.resetsAt || Date.now() + 15 * 60 * 1000;
        turn.needs = { needs: 'limit', detail: { resetsAt: ev.resetsAt } };
      }
    });
    const ms = Date.now() - started;
    turn.timing = { ...(turn.timing || {}), [`turn${turn.fixed ? 'Fix' : ''}Ms`]: ms, warm };
    // Which model made this turn, in the app's log and hatchd's (SPEC 4.1: Hatch picks the model).
    turn.model = proc.model ?? proc.asked ?? 'cli default';
    const kind = turn.reviewing ? 'review' : turn.fixed ? 'fix' : 'turn';
    appLog(appId, `${kind}: model ${turn.model}${proc.asked && proc.model && !proc.model.includes(proc.asked) ? ` (asked for ${proc.asked})` : ''}, ${Math.round(ms / 1000)} s${warm ? '' : ', cold start'}`);
    console.log(new Date().toISOString(), `${kind} ${appId}: model ${turn.model}, ${ms} ms`);
    if (result.isError) {
      const err = new Error(result.text || 'claude reported an error');
      if (turn.needs) Object.assign(err, turn.needs);
      else if (/not logged in|\/login/i.test(result.text)) err.needs = 'login';
      throw err;
    }
    if (!s.started) apps.saveSession(appId, { ...s, started: true });
    return answer || stripEarly(result.text);
  }

  // ---- bundling -------------------------------------------------------

  async #bundle(appId, extra = {}) {
    const seq = ++this.bundleSeq;
    const manifest = apps.readManifest(appId);
    const { actions: decl, errors: actionErrors } = readDeclared(manifest);
    // app.json "expires" (expiry.mjs) is checked with the actions: a bad date fails the turn's checks.
    const errors = [...actionErrors, ...(expiryProblem(manifest) ? [expiryProblem(manifest)] : [])];
    const declared = decl.length || errors.length ? { ids: decl.map((a) => a.id), errors } : null;
    const verify = async (code) => {
      const v = await smokeCheck(code, declared);
      if (v.skipped) this.untested.add(appId);
      else this.untested.delete(appId);
      if (v.skipped) appLog(appId, 'the smoke check did not run: its interpreter did not start; only the checks on the phone tried this build');
      return v;
    };
    const r = await bundleApp(apps.appDir(appId), { verify, banner: `// hatch-bundle ${seq}` });
    this.lastSeq.set(appId, seq);
    this.emit({ type: 'bundled', appId, ms: r.ms, bytes: r.bytes, seq, ...extra });
    return r;
  }

  /** Bundles (only a bundle that passes the smoke check is written), then waits briefly for the phone's first-render report. */
  async #bundleAndCheck(turn) {
    const { appId } = turn;
    if (!apps.hasEntry(appId)) return { ok: false, stage: 'bundle', error: 'app.json or index.tsx is missing' };
    // No more live bundles for this claude turn: one landing after this one
    // would race it (it is re-armed when the fix turn starts).
    clearTimeout(turn.liveTimer);
    turn.final = true;
    if (turn.liveBundle) await turn.liveBundle.catch(() => {});
    const waitRender = this.#waitRender(appId, turn, this.bundleSeq + 1);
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
    // Overnight turns always tap through the app, even if a window has it open.
    if ((!report || turn.auto) && (turn.selfTestTaps != null || (!this.open.has(appId) && !turn.isNew))) {
      // Not on screen: render it off screen (and, for overnight turns, tap
      // through it) on the phone (SPEC 4.4 check c).
      if (this.tester.available()) {
        this.emit({ type: 'tool', requestId: turn.requestId, appId, summary: S.tryingOut });
        const t = await this.tester.run(appId, { taps: turn.selfTestTaps ?? 0, tag: turn.selfTestTag ?? 'check' });
        turn.lastTest = t;
        const errs = realErrors(t);
        if (t && !t.skipped && errs.length) {
          const tapLabel = (e) => (e.afterTap ? `After tapping "${t.taps?.[e.afterTap - 1]?.label ?? e.afterTap}": ` : '');
          return { ok: false, stage: errs.some((e) => e.afterTap) ? 'test' : 'render', error: errs.slice(0, 4).map((e) => tapLabel(e) + e.error).join('\n\n').slice(0, 4000) };
        }
      }
    }
    return { ok: true };
  }

  /**
   * Every check before a change goes live (SPEC 4.4): bundle and smoke check,
   * then the typecheck and the UI-thread rule (child process) while the phone
   * renders the new build. Resolves {ok:true} or
   * {ok:false, stage, error, soft, typeErrors}: `error` is what Claude is told,
   * `soft` means only type errors are left.
   */
  async #checks(turn) {
    const { appId, requestId } = turn;
    this.emit({ type: 'tool', requestId, appId, summary: S.checking });
    turn.status = S.checking;
    const t0 = Date.now();
    const [render, stat] = await Promise.all([this.#bundleAndCheck(turn), this.#staticChecks(appId)]);
    const fails = [];
    let stage = null;
    if (!render.ok) {
      stage = render.stage;
      fails.push(
        render.stage === 'render'
          ? `The app threw an error when it opened:\n${render.error}`
          : render.stage === 'test'
            ? `A test run on the phone (tapping its buttons) found errors:\n${render.error}`
            : `The app could not be built:\n${render.error}`
      );
    }
    // rules.json (SPEC 6.9): the app's background rules must be valid, and name declared actions.
    const ruleErrors = rules.checkApp(appId);
    if (ruleErrors.length) {
      stage = stage || 'rules';
      fails.push(`rules.json (see "Rules" in CLAUDE.md):\n- ${ruleErrors.slice(0, 12).join('\n- ')}`);
    }
    // app.json "handles" (SPEC 6.6): what Hatch may open the app for, and that the code reads it.
    const handleErrors = checkHandles(apps.appDir(appId));
    if (handleErrors.length) {
      stage = stage || 'handles';
      fails.push(`app.json "handles" (see "Opened for something" in CLAUDE.md):\n- ${handleErrors.join('\n- ')}`);
    }
    if (stat.worklets && stat.worklets.ok === false) {
      stage = stage || 'worklets';
      fails.push(`UI-thread rule (this crashes all of Hatch on the phone):\n${stat.worklets.text}`);
    }
    const typeErrors = stat.typecheck && stat.typecheck.ok === false ? stat.typecheck.errors : 0;
    if (typeErrors) {
      stage = stage || 'types';
      fails.push(`TypeScript (checked against ../../sdk/kit.d.ts and ../../sdk/hatch.d.ts):\n${stat.typecheck.text}`);
    }
    // The app's own icon (icon.svg): never blocks a change (soft). Only an icon that
    // cannot be drawn falls back to the symbol; notes on how it reads at home-screen
    // size are advice, sent once per drawing so a kept icon never loops.
    let glyph = null;
    try {
      glyph = await refreshGlyph(apps.appDir(appId), config.root);
    } catch {}
    turn.glyph = glyph;
    const hard = fails.length > (typeErrors ? 1 : 0);
    const preview = glyph?.preview ? ` Hatch's picture of it: ${glyph.preview} (read it).` : '';
    if (glyph && !glyph.ok) {
      stage = stage || 'icon';
      fails.push(`The icon (icon.svg) cannot be drawn, so it shows the Material Symbol instead:\n- ${glyph.problems.join('\n- ')}\nFix icon.svg (see "The logo" in CLAUDE.md).`);
    } else if (glyph?.notes?.length && !(turn.iconNoted ||= new Set()).has(glyph.src)) {
      turn.iconNoted.add(glyph.src);
      stage = stage || 'icon';
      fails.push(`Notes on the icon (icon.svg is drawn as it is; improve it if you agree, or leave it):\n- ${glyph.notes.join('\n- ')}${preview}`);
    }
    turn.timing = { ...(turn.timing || {}), [`checks${turn.rounds}Ms`]: Date.now() - t0, [`static${turn.rounds}Ms`]: stat.wallMs ?? null };
    const skipped = [stat.error, stat.typecheck?.skipped, stat.worklets?.skipped].filter(Boolean);
    if (skipped.length) apps.appendChat(appId, { role: 'checks', skipped: skipped.join('; '), requestId });
    if (!fails.length) return { ok: true };
    return { ok: false, stage, error: fails.join('\n\n').slice(0, 6000), soft: !hard, typeErrors };
  }

  /** Checks (a) and (b) in a child process; an app that does not bundle is not checked. */
  async #staticChecks(appId) {
    if (!apps.hasEntry(appId) || process.env.HATCH_STATIC_CHECKS === 'off') return {};
    return staticChecks(apps.appDir(appId));
  }

  /**
   * Waits for the next {ok, error} render report for appId (null after
   * renderWaitMs). Only when the phone has the app open, or is about to open
   * it because this turn made it.
   */
  #waitRender(appId, turn, minSeq) {
    if (!this.open.has(appId) && !turn.isNew) return { promise: Promise.resolve(null), cancel() {} };
    let timer;
    const promise = new Promise((resolve) => {
      timer = setTimeout(() => {
        this.renderWaits.delete(appId);
        resolve(null);
      }, config.renderWaitMs);
      this.renderWaits.set(appId, (r) => {
        if (r.seq != null && r.seq < minSeq) return; // about an older build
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
  rendered({ appId, ok, error, seq }) {
    const r = this.renderWaits.get(appId);
    if (r) r({ ok: !!ok, error, seq: Number.isFinite(seq) ? seq : null });
  }

  /** While Claude writes files, try a bundle so the app appears (and changes) as it is built. */
  #scheduleLiveBundle(turn) {
    clearTimeout(turn.liveTimer);
    if (turn.final) return;
    turn.liveTimer = setTimeout(async () => {
      if (turn.cancelled || turn.final || !apps.hasEntry(turn.appId)) return;
      try {
        const prevOk = fs.existsSync(path.join(apps.appDir(turn.appId), 'dist', 'app.js'));
        turn.liveBundle = this.#bundle(turn.appId);
        await turn.liveBundle;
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
        if ([...this.turns.values()].some((t) => t.appId === appId || t.touched?.has(appId))) return; // the turn bundles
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
    if (appId === 'theme') {
      return this.#enqueue('theme', requestId, async () => {
        const made = theme.restoreTheme(commit);
        this.emit({ type: 'restored', requestId, appId, commit: made, to: commit, removed: false, theme: theme.readTheme() });
      });
    }
    return this.#enqueue(appId, requestId, async () => {
      // Changes made by one request across several apps (Hatch-Apps) go back together.
      const others = await this.#linkedRestore(appId, commit);
      const { existed } = await git.restoreTo(appId, commit);
      // A removed app coming back: its chat, session and bundle come back with it.
      if (existed) apps.unstashLeftovers(appId);
      if (existed) {
        try {
          await refreshGlyph(apps.appDir(appId), config.root); // the icon follows the restored icon.svg
        } catch {}
        await this.#bundle(appId).catch((e) => this.emit({ type: 'bundleError', appId, message: String(e?.message || e) }));
      } else {
        this.pool.drop(appId);
      }
      for (const id of others) {
        if (!fs.existsSync(apps.appDir(id))) {
          this.pool.drop(id);
          continue;
        }
        apps.unstashLeftovers(id);
        try {
          await refreshGlyph(apps.appDir(id), config.root);
        } catch {}
        if (apps.hasEntry(id)) await this.#bundle(id).catch((e) => this.emit({ type: 'bundleError', appId: id, message: String(e?.message || e) }));
      }
      let label = existed ? `Go back to ${commit}` : `Remove ${appId}`;
      if (others.length) label += `\n\nHatch-Apps: ${[appId, ...others].join(', ')}`;
      const made = await git.commitPaths([`${appId}/`, ...others.map((x) => `${x}/`)], label);
      if (existed) apps.appendChat(appId, { role: 'restore', commit: made, to: commit });
      for (const id of others) apps.appendChat(id, { role: 'restore', commit: made, to: commit, via: appId });
      this.emit({ type: 'restored', requestId, appId, commit: made, to: commit, removed: !existed, ...(others.length ? { apps: [appId, ...others] } : {}) });
    });
  }

  /**
   * Going back in appId to `commit` undoes the changes after it. Those that
   * also changed other apps (one request, several apps: Hatch-Apps) are undone
   * in those apps too: the app goes back to `commit` when nothing else changed
   * it since, otherwise just those changes are taken out (a reverse patch; an
   * app where that no longer applies is left as it is). Returns the other apps
   * it changed. Apps another turn is changing right now are left alone.
   */
  async #linkedRestore(appId, commit) {
    const undone = (await git.linkedCommits(appId, `${commit}..HEAD`)).filter((c) => c.apps.length > 1);
    if (!undone.length) return [];
    const busy = new Set([...this.turns.values()].flatMap((t) => [t.appId, ...(t.extras ?? [])]));
    const ids = [...new Set(undone.flatMap((c) => c.apps))].filter((id) => id !== appId && apps.ID_RE.test(id) && !busy.has(id) && !isReceived(id));
    const before = await git.dirtyFiles().catch(() => new Map());
    const done = [];
    for (const id of ids) {
      const linked = new Set(undone.filter((c) => c.apps.includes(id)).map((c) => c.commit));
      const since = await git.commitsIn(id, `${commit}..HEAD`);
      try {
        if (since.every((c) => linked.has(c))) {
          await git.restoreTo(id, commit);
          done.push(id);
          continue;
        }
        let okAll = true;
        for (const c of since.filter((x) => linked.has(x))) {
          if (!(await git.reverseCommit(id, c))) {
            okAll = false;
            break;
          }
        }
        if (okAll) done.push(id);
        else {
          await git.revertToDirty(id, before);
          appLog(appId, `going back: "${id}" changed since, so its part of the change stays`);
        }
      } catch (e) {
        appLog(appId, `going back: could not take "${id}" back: ${String(e?.message || e).slice(0, 200)}`);
      }
    }
    return done;
  }

  /**
   * Forget everything (owner 2026-12-08: one app's Claude got confused, and its history must
   * not reach other apps). Takes every conversation Claude had in the app (apps.forgetClaude),
   * its notes (NOTES.md) and the general preferences its turns added to PREFERENCES.md, which
   * every app reads. The two files go in one commit, so Go back can bring them back. The
   * app's own files and data stay. Not while a turn runs in it.
   */
  async forgetApp(appId) {
    if (this.busyApps().has(appId)) return { ok: false, busy: true };
    this.pool.drop(appId);
    apps.forgetClaude(appId);
    apps.newConversation(appId);
    const paths = [];
    const notes = path.join(apps.appDir(appId), 'NOTES.md');
    if (fs.existsSync(notes)) {
      fs.rmSync(notes);
      paths.push(`${appId}/NOTES.md`);
    }
    const prefs = path.join(config.apps, 'PREFERENCES.md');
    if (fs.existsSync(prefs)) {
      const added = new Set((await git.linesAddedBy(appId, 'PREFERENCES.md')).map((l) => l.trim()));
      const before = fs.readFileSync(prefs, 'utf8');
      const after = before.split('\n').filter((l) => !(l.trim() && added.has(l.trim()))).join('\n');
      if (after !== before) {
        fs.writeFileSync(prefs, after);
        paths.push('PREFERENCES.md');
      }
    }
    const name = apps.readManifest(appId)?.name ?? appId;
    const commit = paths.length ? await git.commitPaths(paths, `Forget what Claude learned in ${name}\n\nHatch-Summary: ${S.forgot(name)}\nHatch-From: ${appId}`) : null;
    appLog(appId, `forgot everything: conversations, ${paths.join(' and ') || 'no notes'}${commit ? ` (commit ${commit})` : ''}`);
    return { ok: true, commit };
  }

  /** A fresh session id; NOTES.md stays, so Claude keeps what it knows about the app (SPEC 4.2). */
  newConversation(appId) {
    this.pool.drop(appId);
    apps.appendChat(appId, { role: 'newConversation' });
    return apps.newConversation(appId);
  }

  /** App ids with a turn running or waiting in line now (the conversations list's running). */
  busyApps() {
    return new Set([...this.turns.values()].map((t) => t.appId));
  }

  /** Turns running now, for a client that connects late (a new app's window opens mid-turn). */
  liveTurns() {
    return [...this.turns.values()].filter((t) => !t.auto).map((t) => ({ requestId: t.requestId, appId: t.appId, isNew: t.isNew, name: t.name, text: t.text, status: t.status, style: t.style ?? 'dispatch', steps: collapseSteps(t.steps || []) }));
  }

  shutdown() {
    this.pool.stopAll();
    for (const id of [...this.open.keys()]) this.closeApp(id);
  }
}

/** Work holding the wake lock that is not a turn (a sign-in waiting for its code). */
export function otherWork() {
  return otherHolds;
}

/**
 * Holds the wake lock (and, in the v2 engine, the foreground service) for work
 * that is not a turn, such as a sign-in waiting for its code. Returns release().
 */
export function holdWake() {
  otherHolds++;
  wakeLock(turnsWorking);
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    otherHolds--;
    wakeLock(turnsWorking);
  };
}

/**
 * Keeps the phone's CPU awake while any turn runs. Taken when the first turn
 * starts, released after the last. In Termux: termux-wake-lock. In the v2
 * engine (inside Hatch): a "@@hatch:wake:1|0" line on stdout, which Hatch reads
 * to hold a wake lock and its foreground service. Elsewhere a no-op.
 */
let locked = false;
let turnsWorking = 0;
let otherHolds = 0;
function wakeLock(working) {
  turnsWorking = working;
  const want = working + otherHolds > 0;
  if (want === locked) return;
  if (process.env.HATCH_ENGINE === 'v2') {
    locked = want;
    console.log(`@@hatch:wake:${want ? 1 : 0}`);
    return;
  }
  if (!process.env.TERMUX_VERSION) return;
  locked = want;
  try {
    const p = spawn(want ? 'termux-wake-lock' : 'termux-wake-unlock', [], { stdio: 'ignore', detached: true });
    p.on('error', () => {});
    p.unref();
  } catch {}
}

/** The app's own files (not dist/, .hatch/, node_modules/), for putting a dropped look-over back. */
function snapshot(dir) {
  const files = new Map();
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (!rel && /^(dist|\.hatch|node_modules|\.git)$/.test(e.name)) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), r);
      else if (e.isFile()) files.set(r, fs.readFileSync(path.join(d, e.name)));
    }
  };
  try {
    walk(dir, '');
  } catch {}
  return files;
}

function snapshotChanged(dir, before) {
  const now = snapshot(dir);
  if (now.size !== before.size) return true;
  for (const [f, b] of now) if (!before.get(f)?.equals(b)) return true;
  return false;
}

function restoreSnapshot(dir, before) {
  const now = snapshot(dir);
  for (const f of now.keys()) if (!before.has(f)) fs.rmSync(path.join(dir, f), { force: true });
  for (const [f, b] of before) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), b);
  }
}

/**
 * What the person pointed at in the app (point-at, SPEC 4.0): the kit
 * component, its key props and where it is in the source. Goes to Claude only;
 * the chat keeps the person's own words.
 */
export function pointedAt(target) {
  if (!target || typeof target !== 'object') return null;
  const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').slice(0, n);
  const props = target.props && typeof target.props === 'object'
    ? Object.entries(target.props).slice(0, 8).map(([k, v]) => `${clip(k, 40)}=${JSON.stringify(typeof v === 'string' ? clip(v, 80) : v)}`).join(' ')
    : '';
  // Bundles built from /sdcard name files from the engine's home; keep the part inside the app.
  const file = target.source && target.source.fileName ? String(target.source.fileName).replace(/^.*\/apps\/[^/]+\//, '') : '';
  const src = file
    ? ` in ${clip(file, 160)}${target.source.lineNumber ? ` line ${Number(target.source.lineNumber)}` : ''}${target.source.columnNumber ? `, column ${Number(target.source.columnNumber)}` : ''}`
    : '';
  const comp = clip(target.component || 'element', 60);
  return `\n\n(While saying this, the person pointed at "${clip(target.label || 'this part', 40)}" on screen: <${comp}${props ? ' ' + props : ''}>${src}. "This" means that element.)`;
}

/** Every folder in the apps repo now (app or not). */
function appFolders() {
  try {
    return new Set(fs.readdirSync(config.apps, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name));
  } catch {
    return new Set();
  }
}

/** The id of another app folder a written file belongs to ("../home/index.tsx" from a turn on "vaping"), or null. */
export function otherAppOf(file, appId) {
  if (typeof file !== 'string' || !file) return null;
  const abs = path.resolve(apps.appDir(appId), file);
  const rel = path.relative(config.apps, abs);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  const id = rel.split(path.sep)[0];
  return id !== appId && rel.includes(path.sep) && apps.ID_RE.test(id) ? id : null;
}

/** Ids a new app may not take: every folder, and every removed app (Bring back must never land on a new app). */
function takenIds() {
  let removed = [];
  try {
    removed = fs.readdirSync(path.dirname(apps.removedDir('x')));
  } catch {}
  return [...new Set([...appFolders(), ...removed, ...apps.RESERVED])].filter((x) => !x.startsWith('.')).sort().join(', ') || 'none';
}

/** A file's text, or null when it is not there. */
function readRaw(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}
