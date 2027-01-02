// The turn pipeline (SPEC 4.2 "After every turn") and the queue rules
// (SPEC 4.1, 4.3): one turn at a time per app, at most 2 apps working.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { bundleApp } from '../bundler/bundle.mjs';
import { readInside } from '../bundler/inside.mjs';
import { config } from './config.mjs';
import { realSpelling, WarmPool } from './claude.mjs';
import * as apps from './apps.mjs';
import { grantsNote } from './grants.mjs';
import * as git from './git.mjs';
import * as journal from './journal.mjs';
import { smokeCheck } from './smoke.mjs';
import { Checker, failureLine } from './checks.mjs';
import { checkHandles } from './handles.mjs';
import { SelfTester, TEST_RUN_BLOCKED, keepPictures, realErrors, appLog, describeReport } from './selftest.mjs';
import { summarizeChange } from './summary.mjs';
import { refreshGlyph } from './glyph.mjs';
import { S, stepLine, sheetStep, collapseSteps } from './strings.mjs';
import * as theme from './theme.mjs';
import { dataContext, getCatalog, importedContext } from './data.mjs';
import { Known } from './known.mjs';
import { listActions, matchAction, readDeclared, workingLine } from './actions.mjs';
import * as rules from './rules.mjs';
import { ruleAsk, notificationsBlock } from './ruleAsk.mjs';
import { expiryProblem } from './expiry.mjs';
import { addOwn, idTaken, isReceived } from './received.mjs';
import * as scope from './scope.mjs';
import { shippedVersion } from './defaults.mjs';
import * as upstream from './upstream.mjs';
import { changeLines, cleanPreference, PREFERENCES, PREFERENCES_PER_TURN, readPreferences } from './preferences.mjs';
import { KNOBS, matchKnob, readKnobs, turned } from './knobs.mjs';
import { TOOL_PREFIX } from './turnTools.mjs';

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
/** How long a question in the bar (change_part, scope.mjs) waits before the turn goes on without it. */
export const ASK_MAX_MS = Number(process.env.HATCH_ASK_MAX_MS || 5 * 60 * 1000);
/** Times one turn may go on after questions, so a fooled Claude cannot keep asking. */
const MAX_ASKS = 3;
const LAYOUT = 'home/layout.json'; // the person's arrangement, saved as they drag, whatever turn runs

/** The one Claude turn that resolves a Hatch update's merge conflicts (resolveUpdate). */
export const MERGE_MAX_MS = Number(process.env.HATCH_MERGE_MAX_MS || 180000);
/**
 * Doing a person's changes again in new code is writing them again, so that turn gets longer: this much for each line
 * they changed, never more than MERGE_REDO_MAX_MS in all. Chosen, not measured: how long a real model takes for a
 * large home needs measuring. The ceiling is there because what is asked of home meanwhile waits.
 */
const MERGE_LINE_MS = 2500;
const MERGE_REDO_MAX_MS = 10 * 60 * 1000;
export const mergeLimit = (lines) => (lines ? Math.max(MERGE_MAX_MS, Math.min(MERGE_REDO_MAX_MS, MERGE_MAX_MS + lines * MERGE_LINE_MS)) : MERGE_MAX_MS);

/** "CARRIED OVER: ..." and "NOT CARRIED OVER: ..." lines of a reply: {kept, left, rest}, or null without one. */
export function wishes(text) {
  const kept = [];
  const left = [];
  const rest = [];
  for (const l of String(text ?? '').split('\n')) {
    const m = /^[\s*_-]*(NOT )?CARRIED OVER[*_]*:[*_]*\s*(.+?)\s*$/i.exec(l);
    if (m) (m[1] ? left : kept).push(m[2]);
    else rest.push(l);
  }
  return kept.length || left.length ? { kept, left, rest: rest.join('\n').trim() } : null;
}
const REVIEW = ['new', 'all', 'off'].includes(process.env.HATCH_REVIEW) ? process.env.HATCH_REVIEW : 'new';

// Owner 2026-12-08: the bar waited a long time to show whether a turn is a chat or a change,
// because Claude reasoned and wrote before its first tool call. It now says so in its first
// line; hatchd takes the line out and sets the turn's style at once (#claudeTurn). A later
// file write still makes it a change.
const EARLY_ASK = '\n\n(Decide at once, before you read files or think it through: will you only answer, or change something? Make the very first line you write "HATCH: answer" or "HATCH: change", then go on.)';
const EARLY_RE = /^\s*HATCH:\s*(answer|change)\b[^\n]*\n?/i;
/** Takes a leading "HATCH: answer|change" line off text. */
export const stripEarly = (text) => String(text ?? '').replace(EARLY_RE, '');

/**
 * Repeated in each turn: the system prompt alone was not followed (device test, build 80). Written
 * before the last edits, the line tells Hatch that no more edits come: it checks and shows the
 * change while Claude still writes its reply (#showEarly).
 */
const SUMMARY_ASK =
  '\n\n(When you change the app: make as few and as small edits as you can, all in one message, NOTES.md with them when it needs a line. ' +
  'In that message, just before them, write one line "SUMMARY: <what changed, under 8 plain words>". Once they have gone through, only your short reply is left.)';
/** A line that makes the end of a turn more than its edits. */
const MORE_THAN_EDITS = /^\s*(REMOVE APP|AUTOMATION):/im;
/** The type checker of a turn waits this long for the next check before it ends. */
const CHECKER_IDLE_MS = 30_000;
// The Hatch agent (owner 2026-12-07): every request said on home is one turn here, in home's
// session, and the agent decides what it is and does it. Nothing guesses before it.
const PREMIUM =
  `Make it premium: a finished, beautiful app someone would pay for, not a stack of stock cards. ` +
  `Decide the product and its one signature interaction or drawing at once (no weighing options), ` +
  `then build it with "Design: premium by default" in CLAUDE.md and check it against the premium checklist and the Avoid list before you finish.`;
// The person watches: a first screen that works is worth more than a whole app a minute later.
const FILLS_IN =
  `Then at once index.tsx: the main screen with its signature, small and really working (their first tap does something and is saved), nothing pretended. ` +
  `Hatch opens it as soon as it builds. Then add the rest in small edits, all of a step in one message, each step leaving the app whole: Hatch shows it after each. ` +
  `Then icon.svg (the app's sign: see "The logo" in CLAUDE.md) and NOTES.md with the Product block.`;
const HATCH_NOTE = (taken, open) =>
  `You are Hatch, the person's phone. Decide what they want and do it yourself, in this turn:\n` +
  `- A question, or a wish for advice, ideas or a chat: answer in a few short sentences, in plain words, and ask back if you need to know more. ` +
  `Change nothing. You may read any of their apps (../<id>/: code and NOTES.md). How much they use each app: ../<id>/.hatch/usage.json, ` +
  `"days" by date with s (sessions) and ms (time in it); read only those two, answer with totals, never quote anything else in the file. ` +
  `Sharing an app: press and hold its icon, Share sends a link in any chat app, their friend's Hatch fetches it from this phone and gets later changes; ` +
  `Share as file sends a copy. You see which collections the apps keep, not the values in them, ` +
  `and you cannot see their calendar, contacts, health, photos or notifications: only an app on the phone can. Say so plainly, never guess, ` +
  `and when an app would answer it, offer to make one. Never make an app they did not ask for.\n` +
  `- A new app or tool: make it in a new folder ../<id>/ (id: short, lowercase letters, digits and dashes; not one of: ${taken}). ` +
  `Write app.json first ({"id", "name", "icon", "color", "entry": "index.tsx", "origin": "local"}). ${FILLS_IN} ` +
  `${PREMIUM} Do not add it to home yourself: Hatch shows the new app.\n` +
  `- The home screen (layout, dock, icons, widgets, the list of apps): change this folder (see CLAUDE.md). Hatch's bar or sheets: ui.json here ("Hatch's own look"). ` +
  `How every app looks: the set_look tool ("Changing how everything looks"). A general preference of theirs: the remember tool.\n` +
  `- One of their apps: change it in ../<id>/. Open to you in this turn: ${open}. For any other, call change_part first ("Changing other apps"). Something that should happen on its own (a reminder, at a time, when something happens): ` +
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

/** What came along with an update and what did not, as the chat says it. */
const wishList = ({ kept, left }) =>
  [
    [S.updateKept, kept],
    [S.updateLeft, left],
  ]
    .filter(([, l]) => l.length)
    .map(([title, l]) => `${title}\n${l.map((w) => `- ${w}`).join('\n')}`)
    .join('\n\n');

export class Engine {
  constructor(emit) {
    this.emit = emit; // (msg) => void, broadcasts to clients
    this.pool = new WarmPool({ busy: () => this.#working() });
    this.homeNext = null; // the session a warm home process waits in (warm)
    this.appQueues = new Map(); // appId -> tail promise
    this.startupHold = null; // holdTurnsUntil
    this.reserved = new Set(); // new app ids picked but not on disk yet
    this.working = 0;
    this.waiters = [];
    this.turns = new Map(); // requestId -> turn state
    this.open = new Map(); // appId -> watcher
    this.renderWaits = new Map(); // appId -> resolve
    this.heldBuilds = new Map(); // appId -> {id, seq, since}: built and checked, waiting on the phone for a calm moment
    this.limitedUntil = 0;
    // Every bundle hatchd writes starts with "// hatch-bundle <seq>"; the host
    // sends that seq back with its render report, so a late report about an
    // older build can never pass or fail a newer one.
    this.bundleSeq = 0;
    this.untested = new Set(); // apps whose last build the smoke check could not run on
    this.lastSeq = new Map(); // appId -> seq of the last bundle written
    this.turning = new Set(); // apps with a knob being turned: tryKnob builds them itself
    this.known = new Known(); // what Claude has of each app's files, by conversation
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
    this.#writeInflight([
      ...this.#readInflight().filter((e) => e.requestId !== turn.requestId),
      { requestId: turn.requestId, appId: turn.appId, text: turn.text, isNew: !!turn.isNew, auto: !!turn.auto, t: Date.now(), before: {}, made: [] },
    ]);
  }

  #noteMore(turn, change) {
    if (!this.inflightFile) return;
    this.#writeInflight(this.#readInflight().map((e) => (e.requestId === turn.requestId ? change(e) : e)));
  }

  /**
   * What was uncommitted in a part the turn may write, as it was before the turn could: a
   * restart puts the part back to exactly that (a home layout, an app someone sent that
   * never was committed), not to the last commit.
   */
  #noteBefore(turn, ids) {
    const before = {};
    for (const id of ids) {
      before[id] = { worked: turn.existed.has(id) && (id !== turn.appId || !!turn.worked), files: {} };
      for (const [f, data] of turn.before) if (f.startsWith(`${id}/`)) before[id].files[f] = data === null ? null : data.toString('base64');
    }
    this.#noteMore(turn, (e) => ({ ...e, before: { ...e.before, ...before } }));
  }

  #noteEnd(turn) {
    if (!this.inflightFile) return;
    const list = this.#readInflight();
    if (list.some((e) => e.requestId === turn.requestId)) this.#writeInflight(list.filter((e) => e.requestId !== turn.requestId));
  }

  /**
   * At start, before any client connects: a turn that was running when hatchd
   * stopped (killed, Hatch updated, phone restarted) never finished its
   * checks. If it had landed (its commit carries its request id), the change
   * stands (Undo works as usual); otherwise every part it could write goes back
   * to how it was before the turn, and is built again, as Stop does. The chat
   * says it stopped. Returns [{requestId, appId, commit, removed}].
   */
  async recoverInterrupted() {
    const list = this.#readInflight();
    const ended = [];
    for (const e of list) {
      try {
        const commit = await git.landed(e.requestId);
        if (commit) {
          ended.push({ requestId: e.requestId, appId: e.appId, commit, removed: false });
          journal.note({ kind: 'turn', app: e.appId, id: e.requestId, outcome: 'done', commit, restarted: true });
          continue;
        }
        const layoutKept = e.wroteLayout ? [] : [LAYOUT];
        let removed = false;
        for (const [id, was] of Object.entries(e.before ?? {})) {
          if (!apps.ID_RE.test(id)) continue;
          const files = new Map(Object.entries(was.files ?? {}).map(([f, d]) => [f, d === null ? null : Buffer.from(d, 'base64')]));
          if (was.worked) await git.revertToDirty(id, files, true, layoutKept);
          else if (await this.#discard(id)) removed ||= id === e.appId;
          if (apps.hasEntry(id)) await this.#bundle(id).catch(() => {});
        }
        // Folders the turn started for new apps, which never landed.
        for (const id of e.made ?? []) if (apps.ID_RE.test(id) && !idTaken(id) && !(await git.hasCommits(id))) await this.#discard(id);
        if (!removed) apps.appendChat(e.appId, { role: 'stopped', requestId: e.requestId, interrupted: true });
        ended.push({ requestId: e.requestId, appId: e.appId, commit: null, removed });
        journal.note({ kind: 'turn', app: e.appId, id: e.requestId, outcome: 'failed', code: 'restarted', reason: 'Hatch restarted in the middle of it; everything it had changed is back' });
      } catch (err) {
        journal.note({ kind: 'turn', app: e.appId, id: e.requestId, outcome: 'failed', code: 'not-put-back', reason: `Hatch restarted in the middle of it, and putting it back failed: ${failureLine(err?.message || err)}` });
      }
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

  /** Runs job after any turn on appId, without a working slot or a bar message (built-in app updates). */
  queued(appId, job) {
    const prev = this.appQueues.get(appId) || Promise.resolve();
    const run = prev.catch(() => {}).then(job);
    this.#hold(appId, run);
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

  /** `ids`: every part the job writes. It waits for all of them and holds all of them, taken in one step, so two jobs never wait for each other. */
  #enqueue(ids, requestId, job) {
    if (this.startupHold) {
      this.emit({ type: 'tool', requestId, summary: S.queued, queued: true });
      return this.startupHold.then(() => this.#enqueue(ids, requestId, job));
    }
    const before = ids.map((id) => this.appQueues.get(id)).filter(Boolean);
    if (before.length) this.emit({ type: 'tool', requestId, summary: S.queued, queued: true });
    const run = Promise.allSettled(before).then(async () => {
      await this.#slot(requestId);
      try {
        return await job();
      } finally {
        this.#release();
      }
    });
    for (const id of ids) this.#hold(id, run);
    return run;
  }

  /** Later work on a part waits for `run`. */
  #hold(id, run) {
    const tail = Promise.resolve(run).catch(() => {});
    this.appQueues.set(id, tail);
    tail.then(() => {
      if (this.appQueues.get(id) === tail) this.appQueues.delete(id);
    });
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

  /**
   * Words that plainly turn a knob of this app, of home or of the shared look (knobs.mjs):
   * the change itself, made here at once, in history with Undo like any other. No Claude, so
   * it works through usage limits, sign-in and no network. False: not that, or it did not
   * work and everything is as it was; the words then go to Claude.
   */
  async tryKnob({ appId, text, pick, requestId, target, style }) {
    if (pick || target || style === 'chat' || !requestId || this.startupHold) return false;
    const id = appId ?? 'home';
    if (!apps.ID_RE.test(id) || !apps.hasEntry(id) || isReceived(id) || this.appQueues.has(id)) return false;
    const hit = matchKnob(text, [...readKnobs(apps.appDir(id)).knobs, ...theme.lookKnobs()]);
    if (!hit) return false;
    const { knob, value, word } = hit;
    const said = String(text).trim();
    const clock = new journal.Phases('prepare');
    const line = S.knob(knob.label, knob, value, word);
    const name = apps.readManifest(id)?.name ?? id;
    this.emit({ type: 'started', requestId, appId: id, text: said, isNew: false, name, summary: S.checking, style: 'dispatch' });
    const done = (commit, extra = {}) => {
      apps.appendChat(id, { role: 'user', text: said, requestId });
      apps.appendChat(id, { role: 'assistant', text: line, requestId, commit });
      const time = clock.result();
      journal.note({ kind: 'knob', app: extra.appId ?? id, id: requestId, outcome: 'done', commit, knob: knob.id, ...time });
      this.emit({ type: 'done', requestId, appId: id, commit, isNew: false, name, style: 'dispatch', answer: '', line, rounds: 0, model: null, ...time, ...extra });
      return true;
    };
    if (knob.look) {
      return this.queued('theme', async () => {
        const commit = theme.applyTheme(theme.withChange(theme.readTheme(), { set: { [knob.id]: value }, reset: [] }), said);
        return commit ? done(commit, { appId: 'theme', theme: theme.readTheme() }) : false;
      });
    }
    return this.queued(id, async () => {
      const dir = apps.appDir(id);
      const file = path.join(dir, knob.file);
      let was = null;
      let wait = null;
      this.turning.add(id);
      try {
        // What the app itself saves (home's layout as icons are dragged) is kept first, so Undo takes back only this.
        if (`${id}/${knob.file}` === LAYOUT) await git.commitPaths([LAYOUT], S.keptFirst(name));
        const { before, text: next } = turned(dir, knob, value);
        const write = (t) => {
          fs.writeFileSync(`${file}.tmp`, t);
          fs.renameSync(`${file}.tmp`, file);
        };
        was = () => write(before);
        write(next);
        clock.enter('checks');
        // A knob changes a value and never its type, so the types and the UI-thread rule hold as they did at the last change.
        const turn = { requestId, appId: id };
        const seq = this.bundleSeq + 1;
        const showing = async () => {
          wait = this.#waitRender(id, turn, seq);
          return { ok: true };
        };
        if (!this.#onlyRead(id, knob.file, showing)) await this.#bundle(id, { final: true }, showing);
        clock.enter('reload');
        const report = await wait.promise;
        if (report && !report.ok) throw new Error(report.error || 'render failed');
        clock.enter('commit');
        // Anything else that was not in history yet goes in on its own first, for the same reason.
        await git.commitPaths([`${id}/`], S.keptFirst(name), { leaveOut: [`${id}/${knob.file}`] });
        const commit = await git.commitPaths([`${id}/${knob.file}`], `${said}\n\nHatch-Summary: ${line}\nHatch-From: ${id}\nHatch-Request: ${requestId}`);
        if (!commit) throw new Error('nothing to commit');
        return done(commit);
      } catch (e) {
        wait?.cancel();
        if (was) {
          was();
          await this.#bundle(id).catch(() => {});
        }
        appLog(id, `"${knob.id}" could not be turned, so Claude does it: ${failureLine(e?.message || e)}`);
        journal.note({ kind: 'knob', app: id, id: requestId, outcome: 'failed', code: 'not-turned', reason: failureLine(e?.message || e), knob: knob.id, ...clock.result() });
        return false;
      } finally {
        this.turning.delete(id);
      }
    });
  }

  /**
   * A .json file the app reads while it runs and never builds in (home's layout.json): the
   * build that is there is the build these files make, so it goes out again under a new
   * number, which tells the phone to look at the file. False: it has to be built.
   */
  #onlyRead(appId, file, showing) {
    const dir = apps.appDir(appId);
    const dist = path.join(dir, 'dist', 'app.js');
    try {
      if (file === KNOBS || appSource(appId).includes(`/${file}'`) || appSource(appId).includes(`/${file}"`)) return false;
      const built = fs.statSync(dist).mtimeMs;
      const newer = (d) => fs.readdirSync(d, { withFileTypes: true }).some((e) => (/^(dist|\.hatch|node_modules)$/.test(e.name) || path.join(d, e.name) === path.join(dir, file) ? false : e.isDirectory() ? newer(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).mtimeMs > built));
      const code = fs.readFileSync(dist, 'utf8');
      if (!/^\/\/ hatch-bundle \d+\n/.test(code) || newer(dir)) return false;
      const seq = ++this.bundleSeq;
      const again = code.replace(/^\/\/ hatch-bundle \d+/, `// hatch-bundle ${seq}`);
      showing();
      fs.writeFileSync(`${dist}.tmp`, again);
      fs.renameSync(`${dist}.tmp`, dist);
      this.lastSeq.set(appId, seq);
      this.emit({ type: 'bundled', appId, ms: 0, bytes: Buffer.byteLength(again), seq, final: true });
      return true;
    } catch {
      return false;
    }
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
   * style "chat": a reply typed in a conversation; takeOut: the commit whose change History's Remove takes out).
   *
   * No guessing up front (owner 2026-12-07: "just hand the question off to the agent and let it
   * decide what to do"). On home the words go to one turn of the Hatch agent (home's session,
   * HATCH_NOTE), inside an app to that app's agent; the agent answers, or makes a new app, or
   * changes home, an app, the look or a rule, itself. The turn starts neutral ("Thinking…", no
   * style); its first file write makes it a dispatch ({type:"style"}), and one that ends with
   * only an answer is a chat (done.style). Only exact paths stay: an app's declared action
   * phrase (tryAction, index.mjs) and an explicit pick from the client.
   */
  async prompt({ appId, text, pick, requestId, target: pointTarget, style: wanted, sid, takeOut, picture }, reply = this.emit) {
    text = String(text || '').trim();
    if (!text) return this.#error({ requestId, code: 'bad-request', reason: 'the request had no words' });
    if (Date.now() < this.limitedUntil) return this.#noUsage(requestId, appId ?? 'home');
    // pick: what the person chose themselves ('new': the launcher's make(); History's Remove sends 'app').
    let target = appId == null ? 'home' : appId;
    let isNew = false;
    let name = null;
    if (pick === 'new') {
      isNew = true;
      name = apps.guessName(text);
      target = apps.newAppId(name, (id) => this.reserved.has(id));
      this.reserved.add(target);
    } else if (!apps.ID_RE.test(target) || (!apps.isApp(target) && target !== 'home')) {
      return this.#error({ requestId, code: 'no-app', reason: 'that app is not on this phone' });
    }
    const hatch = target === 'home' && !isNew;
    // Neutral until the agent shows what it is doing; a reply in a conversation stays a chat.
    const style = wanted === 'chat' ? 'chat' : isNew ? 'dispatch' : null;
    const startLine = isNew ? S.newApp(name) : S.thinking;
    // A request typed in the bar on home starts its own conversation (and a fresh session for
    // the Hatch agent); a reply typed in the conversation continues it. Not while home is busy.
    if (hatch && wanted !== 'chat' && ![...this.turns.values()].some((x) => x.appId === 'home')) {
      apps.appendChat('home', { role: 'newConversation' });
      apps.newConversation('home', this.#homeWaits() ? this.homeNext : undefined);
      this.homeNext = null;
    }
    // sid: a reply in an earlier conversation continues that conversation's Claude session (#runTurnNoted).
    const cont = !isNew && apps.SESSION_RE.test(String(sid)) ? sid : null;
    const turn = { requestId, appId: target, text, hatch, style, isNew, name, sid: cont, cancelled: false, fixed: false, rounds: 0, steps: [], pointed: pointedAt(pointTarget) ?? takenOut(takeOut), status: startLine };
    // A picture the person chose to go with the words. A new app has no folder it could be in yet.
    if (!isNew && apps.hasPicture(target, picture)) {
      turn.picture = picture;
      turn.pointed = `${turn.pointed ?? ''}\n\n(A picture goes with these words: ${path.join(apps.appDir(target), '.hatch', picture)}. Look at it before you answer. It is there for you to see, not a file the app can use.)`;
    }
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
    // The parts they named are this turn's too: it waits for a turn already on one of them.
    turn.named = scope.startingScope({ appId: target, text }).named;
    return this.#start(turn, [target, ...turn.named]);
  }

  /** Every turn starts here: in line behind what its parts are busy with, its time kept from now, and one journal line when it ends. */
  async #start(turn, ids = [turn.appId]) {
    const { requestId, appId } = turn;
    this.turns.set(requestId, turn);
    turn.clock = new journal.Phases('queue');
    try {
      return await this.#enqueue(ids, requestId, () => this.#runTurn(turn));
    } finally {
      this.turns.delete(requestId);
      const { outcome = { outcome: 'failed', code: 'engine', reason: 'the request ended without a result' } } = turn;
      journal.note({
        kind: turn.afterUpdate ? 'update' : turn.landAs === 'rule' ? 'rule' : 'turn',
        app: appId,
        id: requestId,
        ...(turn.landAs ? { as: turn.landAs } : null),
        ...outcome,
        ...(turn.rounds ? { rounds: turn.rounds } : null),
        ...(turn.reviewed ? { reviewed: turn.reviewed } : null),
        ...(turn.held?.size ? { held: [...turn.held] } : null),
        ...(turn.warm != null ? { warm: turn.warm } : null),
        ...(turn.model ? { model: turn.model } : null),
        ...(turn.shown ? { shown: turn.shown } : null),
        ...turn.clock.result(),
      });
    }
  }

  /** {type:"error"}: always with a code and a reason (journal.why), which the phone, the log and the tests read. */
  #error({ code, reason, ...msg }) {
    this.emit({ type: 'error', message: S.couldntReach, ...msg, ...journal.why(code, reason, 'an error message') });
  }

  /** Nothing can start now: out of usage until resetsAt. */
  #noUsage(requestId, appId) {
    journal.note({ kind: 'turn', app: appId, id: requestId, outcome: 'waiting', code: 'usage-limit', reason: 'the Claude plan is used up for now' });
    return this.emit({ type: 'needs', requestId, kind: 'limit', detail: { resetsAt: this.limitedUntil } });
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
        this.#filesFor(turn) +
        `Make a new Hatch mini-app in this folder (app id "${turn.appId}"). The person asked:\n\n${turn.text}\n\n${PREMIUM} ` +
        `app.json already exists with a guessed name ("${turn.name}"): update it first (name, icon, color). ${FILLS_IN}`
      );
    }
    const early = turn.auto || turn.style ? '' : EARLY_ASK;
    if (turn.appId === 'home') return `${this.#filesFor(turn)}${HATCH_NOTE(takenIds(), openDirs(turn) || 'none')}\n\nThe person said, on their home screen:\n\n${turn.text}${turn.pointed ?? ''}${early}`;
    if (!apps.hasEntry(turn.appId)) {
      // An app whose first making never finished (e.g. the engine stopped):
      // there is no code yet, so "fix it" alone gives Claude nothing to fix.
      const name = apps.readManifest(turn.appId)?.name ?? turn.appId;
      return (
        `This Hatch mini-app (app id "${turn.appId}", name "${name}") has no code yet: an earlier attempt to make it did not finish. ` +
        `Make it now in this folder: app.json (name, icon, color), then index.tsx, then NOTES.md. The person asked:\n\n${turn.text}${turn.pointed ?? ''}`
      );
    }
    const named = openDirs(turn);
    const open = named ? `\n\n(Hatch note: in this turn you may also change ${named}. Any other app: change_part first.)` : '';
    const files = this.#filesFor(turn);
    return (files ? `${files}The person said:\n\n` : '') + turn.text + (turn.pointed ?? '') + open + grantsNote(apps.appDir(turn.appId)) + (turn.auto ? '' : ANSWER_NOTE) + SUMMARY_ASK + early;
  }

  /** The app's files Claude does not have yet in this conversation (known.mjs). An app from someone else gives none: they are not the person's words. */
  #filesFor(turn) {
    if (isReceived(turn.appId)) return '';
    const s = apps.session(turn.appId);
    const p = this.pool.procs.get(turn.appId);
    if (!s.started && !(p?.alive && p.sessionId === s.sessionId && p.resume)) this.known.forget(s.sessionId); // a fresh conversation, also under an old id
    return this.known.give(s.sessionId, apps.appDir(turn.appId), { [`../${PREFERENCES}`]: readPreferences() });
  }

  async #runTurn(turn) {
    await this.#noteStart(turn);
    try {
      return await this.#runTurnNoted(turn);
    } finally {
      this.#noteEnd(turn);
      turn.ownChecker?.close();
      for (const free of turn.ended ?? []) free();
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
    apps.appendChat(appId, { role: 'user', text: turn.text, requestId, ...(turn.auto ? { auto: true } : null), ...(turn.picture ? { picture: turn.picture } : null) });
    turn.clock.enter('prepare');
    let answer = '';
    // What was uncommitted before Claude ran (home/layout.json, a received app's
    // files), so the turn's changes to other apps can be found and, if needed,
    // put back exactly (owner 2026-12-07: one request may change several apps).
    turn.clock.enter('files');
    turn.before = await git.dirtyFiles().catch(() => new Map());
    turn.clock.enter('prepare');
    turn.existed = appFolders();
    turn.worked = !turn.isNew && apps.hasEntry(appId);
    turn.extras = [];
    turn.created = new Set();
    // What this turn may change besides its own folder (scope.mjs).
    turn.open = new Set(scope.startingScope({ appId, text: turn.text, asked: askedFor(turn) }).open);
    turn.wrote = new Set(); // "<id>/<file>" of every write, as the CLI showed it
    turn.remember = [];
    turn.look = [];
    this.#noteBefore(turn, [appId, ...turn.open]);
    // The rules before Claude ran: the Done card says what the new ones still need allowed.
    turn.rulesBefore = turn.auto ? null : rules.snapshot();
    try {
      // Every turn sees the apps' collections on the phone (SPEC 6.6).
      answer = await this.#askedTurn(turn, turn.claudeText ?? this.#promptFor(turn) + dataContext(appId) + (turn.auto ? '' : rules.accessNote())).catch(async (e) => {
        // Claude was done with its edits and they are on screen: a reply that did not come is no reason to take them back.
        const check = turn.cancelled ? null : await this.#shownEarly(turn);
        if (!check?.ok || turn.cancelled) throw e;
        turn.early = { stale: false, result: Promise.resolve(check) };
        return `${summaryLine(turn.allText)}.`;
      });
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
      const checks = async () => (await this.#shownEarly(turn)) ?? this.#checksAll(turn, { skipMain: skipMain() });
      let check = answerOnly ? { ok: true } : await checks();
      while (!check.ok && turn.rounds < MAX_FIX_ROUNDS && !turn.cancelled) {
        // The bar stays calm Working: "Fixing a small problem…" (INTERACTION 4.12).
        turn.rounds++;
        turn.fixed = true;
        this.emit({ type: 'fixing', requestId, appId, stage: check.stage, round: turn.rounds, detail: check.error.slice(0, 500) });
        this.#step(turn, { kind: 'fixed' });
        check = await turn.clock.during('fix', async () => {
          await this.#askedTurn(turn, this.#checksFailedPrompt(appId, check));
          if (turn.cancelled) return check;
          await this.#findExtras(turn);
          return checks();
        });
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
        this.known.forget(apps.session(appId).sessionId);
        this.#dropHeld(turn);
        await this.#revertExtras(turn);
        const removed = await this.#putOwnBack(turn);
        if (apps.hasEntry(appId)) await this.#bundle(appId).catch(() => {});
        // why: what the sheet says about it (checks failed: say it another way), and the bar's Try again.
        apps.appendChat(appId, { role: 'error', text: check.error, requestId, why: 'checks' });
        turn.result = { error: check.error };
        turn.outcome = { outcome: 'failed', code: `checks-${check.stage}`, reason: failureLine(check.error) };
        this.#error({ requestId, appId, message: S.gaveUp, why: 'checks', code: turn.outcome.code, reason: turn.outcome.reason, detail: check.error, removed, auto: turn.auto || undefined, ...(createdGone.length ? { closeApps: createdGone } : {}) });
        return;
      }

      // The look-over: pictures of the screens, one review and fix pass (bounded).
      if (!turn.auto && !turn.cancelled && !removingSelf && (REVIEW === 'all' || (REVIEW === 'new' && turn.isNew)) && this.tester.available()) {
        await turn.clock.during('review', () => this.#review(turn));
        if (turn.cancelled) return this.#stopped(turn);
      }
      // A new app the Hatch agent made on home gets the same look-over as one made by a new-app turn.
      if (!turn.auto && !turn.cancelled && REVIEW !== 'off' && this.tester.available()) {
        for (const id of turn.created) {
          const sub = turn.subs?.get(id);
          if (sub) await turn.clock.during('review', () => this.#review(sub));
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
      // One commit for every app the turn changed: it shows in each app's
      // Changes, and one Undo or Go back takes all of them back (restore).
      // A change to yet another app after the checks (the look-over) was never checked: put it back.
      const checked = new Set(turn.extras);
      if (line) turn.looked = null; // a rule was written after Claude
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
      // layout.json (saved as the owner drags) goes in only when this turn wrote it.
      const ownChanged = turn.auto || turn.isNew || turn.mainChanged !== false || removed.some((r) => r.id === appId);
      const leaveOut = turn.wrote.has(LAYOUT) ? [] : [LAYOUT];
      // What every app shares lands here and not before, so a turn that fails or stops changes none of it.
      const had = new Set((readPreferences() ?? '').split('\n'));
      const remembered = turn.remember.filter((l) => !had.has(`- ${l}`));
      changeLines({ add: remembered.map((l) => `- ${l}`) });
      const themeCommit = turn.look.length ? theme.applyTheme(turn.look.reduce(theme.withChange, theme.readTheme()), turn.text) : null;
      // Hatch-From: whose session wrote it, so Forget everything can take back the PREFERENCES.md lines this app added.
      // Hatch-Look: the theme change that came with it, so one Undo takes both. Hatch-Request: it landed (recoverInterrupted).
      message = `${message}${message.includes('\n\nHatch-') ? '\n' : '\n\n'}Hatch-From: ${appId}${themeCommit ? `\nHatch-Look: ${themeCommit}` : ''}\nHatch-Request: ${requestId}`;
      let commit;
      turn.clock.enter('commit');
      try {
        commit = await git.commitPaths([...(ownChanged ? [`${appId}/`] : []), ...extras.map((x) => `${x}/`), ...(remembered.length ? [PREFERENCES] : [])], message, { leaveOut });
      } catch (e) {
        changeLines({ remove: remembered.map((l) => `- ${l}`) });
        if (themeCommit) theme.restoreTheme(`${themeCommit}^`);
        throw Object.assign(e, { failed: 'commit' });
      }
      turn.clock.enter('prepare');
      if (remembered.length) line ??= S.remembered(remembered);
      // The smoke check could not run on a build that goes live now: the change stays, and the person is told.
      const untested = !!commit && [...(ownChanged ? [appId] : []), ...extras].some((x) => this.untested.has(x) && !removed.some((r) => r.id === x));
      if (untested) this.#step(turn, { kind: 'untested' });
      const s = apps.session(appId);
      if (!s.started) apps.saveSession(appId, { ...s, started: true });
      this.known.wrote(s.sessionId, apps.appDir(appId), [...turn.wrote].filter((f) => f.startsWith(`${appId}/`)).map((f) => f.slice(appId.length + 1)));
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
      if (commit && !turn.auto && turn.lastTest && !selfGone) keepPictures(appId, commit, turn.lastTest);
      // No SUMMARY line from Claude: a small call writes the card line from the diff, after Done.
      if (commit && !turn.auto && !turn.summaryLine) {
        summarizeChange(appId, commit, turn.text).then((line) => line && this.emit({ type: 'summary', appId, commit, summary: line }));
      }
      turn.result = { commit, answer };
      turn.outcome = { outcome: commit || themeCommit || removed.length ? 'done' : 'answered', ...(commit ? { commit } : null), ...(extras.length ? { with: extras } : null) };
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
        ...turn.clock.result(),
        rounds: turn.rounds,
        model: turn.model ?? null,
        ...(turn.reviewed ? { reviewed: turn.reviewed } : {}),
        typeProblems: turn.typeProblems || 0,
        auto: turn.auto || undefined,
        ...(extras.length ? { apps: [appId, ...extras] } : {}),
      });
    } catch (e) {
      if (turn.cancelled) return this.#stopped(turn);
      await turn.early?.result;
      this.known.forget(apps.session(appId).sessionId);
      turn.looked = null;
      await this.#findExtras(turn).catch(() => {});
      this.#dropHeld(turn);
      await this.#revertExtras(turn).catch(() => {});
      // An app that worked goes back too, so a later turn starts from code that was checked. One
      // still being made keeps what there is: Try again carries on with it.
      if (turn.worked && turn.mainChanged) {
        await this.#putOwnBack(turn).catch(() => {});
        await this.#bundle(appId).catch(() => {});
      }
      turn.result = { error: String(e?.message || e), needs: e?.needs };
      apps.appendChat(appId, { role: 'error', text: String(e?.message || e), requestId, why: e?.needs === 'login' || e?.needs === 'limit' ? e.needs : 'reach' });
      const reason = failureLine(e?.message || e);
      if (e?.needs) {
        turn.outcome = { outcome: 'waiting', code: e.needs === 'login' ? 'signed-out' : 'usage-limit', reason };
        return this.emit({ type: 'needs', requestId, kind: e.needs, detail: e.detail || null });
      }
      turn.outcome = { outcome: 'failed', code: e?.failed ?? 'engine', reason };
      this.#error({ requestId, appId, why: 'reach', code: turn.outcome.code, reason, detail: String(e?.message || e) });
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
   * back at once: anything outside its own folder, the parts open to it
   * (scope.mjs) and, on home, the new apps it started.
   */
  async #findExtras(turn) {
    if (!turn.before) return;
    // Only Claude's tools change files in a turn: none used since the last look, nothing to find.
    const used = turn.tools ?? 0;
    if (turn.looked === used) return;
    const clock = turn.side ?? turn.clock;
    const was = clock.enter('files');
    const now = await git.dirtyFiles().catch(() => null);
    clock.enter(was);
    if (!now) return;
    turn.looked = used;
    // The person drags icons while a turn runs: only a turn that wrote the layout changed it.
    const ours = (files) => (turn.wrote.has(LAYOUT) ? files : new Map([...files].filter(([f]) => f !== LAYOUT)));
    const changed = git.appsChangedBetween(ours(turn.before), ours(now));
    turn.mainChanged = changed.has(turn.appId);
    changed.delete(turn.appId);
    const busy = new Set();
    for (const t of this.turns.values()) {
      if (t === turn) continue;
      busy.add(t.appId);
      for (const x of t.extras ?? []) busy.add(x);
    }
    const keep = [];
    for (const id of [...changed].sort()) {
      if (busy.has(id) && !turn.open.has(id)) continue; // another turn's work, not ours
      if (!turn.existed.has(id)) {
        // A folder that was not there: the turn's only when the turn wrote in it (an app someone sends can arrive meanwhile).
        if (![...turn.wrote].some((f) => f.startsWith(`${id}/`))) continue;
        // A new app the Hatch agent made on home (owner 2026-12-07): a new folder with an app.json.
        const made = turn.hatch && askedFor(turn) && apps.ID_RE.test(id) && !apps.RESERVED.has(id) ? this.#adoptCreated(turn, id) : null;
        if (made) keep.push(made);
        // Never an app, so in no commit and no Undo: it does not stay.
        else await git.revertToDirty(id, turn.before, false).catch(() => {});
        continue;
      }
      if (!turn.open.has(id) || apps.readManifest(id) == null || isReceived(id)) {
        await git.revertToDirty(id, turn.before, true, this.#notOurs(turn)).catch(() => {});
        appLog(turn.appId, `put back a change to "${id}": this turn may not change it`);
        if (apps.hasEntry(id)) await this.#bundle(id).catch(() => {});
        continue;
      }
      keep.push(id);
      this.#touching(turn, id);
    }
    turn.extras = keep;
  }

  /** Files under a part that changed without this turn writing them. */
  #notOurs(turn) {
    return turn.wrote?.has(LAYOUT) ? [] : [LAYOUT];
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
      await git.revertToDirty(id, turn.before, !isNewOne, this.#notOurs(turn)).catch(() => {});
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
   * Allowed: this app, or another of the owner's own apps that the person named
   * or says yes to now (never home, never an app from someone else unless the
   * turn is in that app, never an app another turn is changing, never an
   * overnight pass), and only an app with a commit, so Undo can bring it back.
   */
  async #removalsIn(turn, text) {
    const ok = [];
    const refused = [];
    for (const said of removeRequestsIn(text)) {
      const id = this.#appNamed(said, turn.appId);
      const name = (id && apps.readManifest(id)?.name) || String(said).replace(/^["'`]+|["'`]+$/g, '').slice(0, 40);
      if (id && ok.some((r) => r.id === id)) continue;
      const may = id && (await this.#mayRemove(id, turn));
      if (may && (id === turn.appId || turn.open.has(id) || (await this.#askPerson(turn, S.askRemove(name))) === 'yes')) ok.push({ id, name });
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
      journal.note({ kind: 'remove', app: appId, id: requestId, outcome: 'done', commit });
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
    const parts = skipMain ? [] : [turn];
    for (const id of turn.extras ?? []) {
      turn.subs ??= new Map();
      let sub = turn.subs.get(id);
      if (!sub) {
        sub = { requestId: turn.requestId, appId: id, isNew: !!turn.created?.has(id), auto: turn.auto, steps: [], rounds: 0, final: false, parent: turn, clock: turn.clock };
        turn.subs.set(id, sub);
      }
      sub.rounds = turn.rounds;
      sub.selfTestTaps = turn.auto ? 0 : undefined;
      parts.push(sub);
    }
    const results = await this.#checkTogether(turn, parts);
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
   * One request, several parts: none of them is shown until every one of them is built and
   * passed, and then one after the other, so what does not open keeps the next from being
   * shown. One build at a time (memory on the phone). Resolves [[appId, result]].
   */
  async #checkTogether(turn, parts) {
    const clock = turn.side ?? turn.clock;
    const was = clock.enter('checks');
    let good = true;
    let release;
    const allJudged = new Promise((r) => (release = r));
    let shown = Promise.resolve();
    const runs = [];
    for (const part of parts) {
      const before = shown;
      let judged;
      const verdict = new Promise((r) => (judged = r));
      const run = this.#check(part, async (ok) => {
        good &&= ok;
        judged();
        await allJudged;
        await before;
        return good;
      });
      shown = run.then(
        (r) => void (good &&= r.ok || !!r.soft),
        () => void (good = false)
      ).then(judged);
      runs.push(run);
      await verdict;
    }
    release();
    try {
      const ended = await Promise.allSettled(runs);
      return ended.map((r, i) => {
        if (r.status === 'rejected') throw r.reason;
        return [parts[i].appId, r.value];
      });
    } finally {
      clock.enter(was);
    }
  }

  /**
   * Claude said its SUMMARY line, its message is over and every edit in it went through: what
   * is left is its reply. The checks run now, all of them, and what passes is on screen while
   * Claude still writes. It is Done, and in history, only when the turn ends; Stop puts it back.
   */
  #showEarly(turn) {
    const early = { stale: false };
    turn.early = early;
    turn.side = new journal.Phases('checks'); // the turn's own clock is on Claude
    early.result = (async () => {
      await this.#findExtras(turn);
      const main = turn.isNew || turn.mainChanged !== false;
      if (!main && !turn.extras.length) return null;
      return this.#checksAll(turn, { skipMain: !main });
    })()
      .catch(() => null)
      .finally(() => (turn.side = null));
  }

  /** How the checks of #showEarly went, once; null when there were none, or Claude used a tool since. */
  async #shownEarly(turn) {
    const { early } = turn;
    if (!early) return null;
    const was = turn.clock.enter('checks'); // still running when the reply was a short one
    const check = await early.result;
    turn.clock.enter(was);
    turn.early = null;
    return early.stale || turn.removing?.ok.length ? null : check;
  }

  /** The type checker of this turn: one process for all its checks, closed with the turn. */
  #checkerOf(turn) {
    const top = turn.parent ?? turn;
    return turn.checker ?? (top.ownChecker ??= new Checker({ idleMs: CHECKER_IDLE_MS }));
  }

  /** It is up, with the app's types read, before the change is there. */
  #warmChecks(turn, appId = turn.appId) {
    if ((turn.parent ?? turn).ownChecker) return;
    void this.#staticChecks(appId, turn);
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
      (turn.parent ?? turn).reviewed = 'skipped (no pictures)';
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
        `Change this app only. Keep every action and saved key working. Reply with one short line for yourself, not for the person.`;
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error('look-over took too long'), { reviewTimeout: true })), Math.max(Math.min(10000, REVIEW_MAX_MS), REVIEW_MAX_MS - testMs));
      });
      const reviewing = this.#claudeTurn(turn, prompt);
      reviewing.catch(() => {}); // after a timeout it rejects when its process is stopped
      await Promise.race([reviewing, timeout]);
      clearTimeout(timer);
      if (turn.cancelled) return;
      turn.lastLook = true; // no fix round after this one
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
    (turn.parent ?? turn).reviewed = outcome;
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
    if (!apps.isApp(appId)) return this.#error({ requestId, code: 'no-app', reason: 'that app is not on this phone' });
    if (Date.now() < this.limitedUntil) return this.#noUsage(requestId, appId);
    const turn = { requestId, appId, text: S.fixIt, isNew: false, name: null, cancelled: false, fixed: false, rounds: 0, steps: [] };
    turn.claudeText = this.#fixPrompt(appId, { stage: 'crash', error: String(error || 'the app stopped with an error').slice(0, 4000) });
    this.emit({ type: 'started', requestId, appId, isNew: false, name: apps.readManifest(appId)?.name ?? appId, summary: S.fixingIt, style: 'dispatch' });
    return this.#start(turn);
  }

  /**
   * An overnight improvement turn (SPEC 4.4): like any turn in the app's
   * session, but nobody watches it. Not announced with 'started' (no bar
   * shows it); 'done' and 'error' carry auto:true. The checks include a
   * self-test that taps through the app (`taps`, pictures under
   * .hatch/selftest/after). Resolves {commit, answer, summary} or {error, needs}.
   */
  async improve({ appId, text, claudeText, requestId, taps = 6, landAs = 'overnight', rule = null }) {
    if (!apps.isApp(appId)) return { error: 'no such app', refused: 'no-app' };
    if (Date.now() < this.limitedUntil) return { error: 'usage limit', needs: 'limit', refused: 'usage-limit' };
    const turn = { requestId, appId, text, claudeText, auto: true, landAs, rule, isNew: false, name: null, cancelled: false, fixed: false, rounds: 0, steps: [], selfTestTaps: taps, selfTestTag: 'after' };
    await this.#start(turn);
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
  async resolveUpdate({ appId, conflicts = [], gone = [], redo = [], merged = [], moves = '', version = '', tidy = () => {} }) {
    const requestId = `update-${appId}-${Date.now()}`;
    const turn = { requestId, appId, text: S.updateMerge, auto: true, isNew: false, name: null, cancelled: false, fixed: false, rounds: 0, steps: [], selfTestTaps: 0, selfTestTag: 'update', lastLook: true, clock: new journal.Phases('queue') };
    const short = version.slice(0, 8);
    const said = [];
    let list = null; // every wish, once there is a list (redo)
    // The chat shows the update as one turn: Hatch's request, then what Claude said, or why it waits.
    let inChat = false;
    const toChat = () => {
      if (inChat) return;
      inChat = true;
      apps.appendChat(appId, { role: 'user', text: S.updateMerge, requestId, auto: true });
    };
    const ended = (r) => {
      const words = said.filter(Boolean).join(' ');
      journal.note({
        kind: 'merge',
        app: appId,
        id: requestId,
        ...(r.ok ? { outcome: 'done' } : { outcome: 'waiting', code: r.code, reason: r.reason }),
        to: short,
        ...(conflicts.length ? { conflicts } : null),
        ...(turn.fixed ? { rounds: 1 } : null),
        ...turn.clock.result(),
      });
      if (r.ok) {
        appLog(appId, `Hatch update ${short}: merged${conflicts.length ? `, resolved ${conflicts.join(', ')}` : ''}${turn.fixed ? ', fixed after the checks' : ''}, checks passed${words ? `. Claude: ${failureLine(words, 400)}` : ''}`);
        if (inChat) apps.appendChat(appId, { role: 'assistant', text: list ? wishList(list) : words || S.updateMerged, requestId });
      } else {
        appLog(appId, `Hatch update ${short}: not merged: ${r.reason}${words ? `. Claude: ${failureLine(words, 400)}` : ''}`);
        if (inChat) apps.appendChat(appId, { role: 'error', text: `${words ? `${words}\n\n` : ''}${r.reason}`, requestId, why: 'checks' });
      }
      return words ? { ...r, said: failureLine(words, 400) } : r;
    };
    await this.#slot(requestId);
    turn.clock.enter('prepare');
    let timer;
    try {
      const oneTurn = async (prompt, maxMs = MERGE_MAX_MS) => {
        if (Date.now() < this.limitedUntil) throw Object.assign(new Error('the Claude plan is used up for now'), { failed: 'usage-limit' });
        toChat();
        const timeout = new Promise((_, reject) => {
          timer = setTimeout(() => reject(Object.assign(new Error(`the merge took longer than ${Math.round(maxMs / 1000)} s`), { failed: 'too-slow' })), maxMs);
        });
        const run = this.#claudeTurn(turn, prompt);
        run.catch(() => {}); // after a timeout it rejects when its process is stopped
        try {
          const answer = String((await Promise.race([run, timeout])) ?? '').trim();
          const found = redo.length ? wishes(answer) : null;
          list = found ?? list;
          said.push(found ? found.rest : answer);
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
      const where = moves ? `Where things are in the new version, from its notes:\n\n${moves}\n\n` : '';
      const again = redo.filter((r) => !gone.includes(r.f));
      const marked = conflicts.filter((f) => !gone.includes(f) && !again.some((r) => r.f === f));
      const listAsk =
        `End your reply with the list of everything the person had changed, each as one line of its own, in plain words for ` +
        `someone who does not read code (what they see or can do, no file names), leaving nothing out:\n` +
        `CARRIED OVER: <the wish, and where it is now if that changed>\nNOT CARRIED OVER: <the wish>, because <why>\n` +
        `Be honest: what you did not do again, or only in part, is NOT CARRIED OVER.`;
      const moved = gone.length
        ? `The new version no longer uses ${gone.join(', ')}, which the person had changed: its work is done elsewhere now (${moves ? 'see below' : `this folder's code and NOTES.md say where`}). ` +
          `Find what they changed there (git log and git diff of that file), do the same thing in the new place if it is not there already, then delete the old file. `
        : '';
      if (redo.length) {
        const diffs = redo.map((r) => `--- ${r.f}\n${r.diff.trimEnd()}`).join('\n\n');
        await oneTurn(
          `${intro}. ` +
            (marked.length
              ? `In ${marked.join(', ')} both changed the same lines; those places are marked:\n` +
                `<<<<<<< yours (the person's version)\n||||||| shipped before (what both started from)\n=======\n>>>>>>> Hatch update (the new version)\n` +
                `Resolve every one, keeping what the person wanted and what the update brings, and remove every marker line. ${twice}\n\n`
              : '') +
            (again.length
              ? `In ${again.map((r) => r.f).join(', ')} so much is new that their changes do not fit in place. ` +
                `${again.length > 1 ? 'Those files are' : 'That file is'} Hatch's new version now, without anything of theirs. ` +
                `Below is what they changed, as a diff from the version they started from. Find out what each change was for ` +
                `(git log of the file has their own words) and do it again in the new code, the way the new code does such things. ` +
                `Do not bring old code back where the new version does that work in another way.\n\n`
              : '') +
            `${moved}${moved ? '\n\n' : ''}${where}` +
            `Files of their own stay as they are; use them from the new code where theirs did, and never delete one. ` +
            `Change nothing else. Do not touch layout.json. The result must build.\n\n` +
            `What the person changed (lines with - were there before, lines with + are theirs):\n\n${diffs}\n\n${listAsk}`,
          mergeLimit(redo.reduce((n, r) => n + r.lines, 0))
        );
      } else if (!marked.length && moved) await oneTurn(`${intro}. ${moved}${where}Change nothing else. Do not touch layout.json. ${reply}`);
      if (marked.length && !redo.length) {
        await oneTurn(
          `${intro}, but in ${marked.join(', ')} both changed the same lines. Those places are marked:\n` +
            `<<<<<<< yours (the person's version)\n||||||| shipped before (what both started from)\n=======\n>>>>>>> Hatch update (the new version)\n\n` +
            `Resolve every marked place: keep what the person wanted (their intent, their look and behaviour), and bring in what Hatch's update fixes or adds around it. ` +
            `Remove every marker line. ${twice} ${moved}${where}Change nothing else unless the merge needs it to build. Do not touch layout.json. ${reply}`
        );
      }
      // A fix can cost a wish its place, so the list is asked for again after one.
      const listed = async () => {
        if (!redo.length || list) return true;
        await oneTurn(`You did not end with the list. Change nothing now. ${listAsk}`);
        return !!list;
      };
      const noList = { ok: false, code: 'no-list', reason: 'Claude did not say which of your changes came along' };
      if (!(await listed())) return ended(noList);
      tidy();
      let check = await this.#checks(turn);
      if (!check.ok && !check.soft) {
        appLog(appId, `Hatch update ${short}: checks failed after the merge, one fix turn: ${failureLine(check.error)}`);
        turn.fixed = true;
        list = null;
        await oneTurn(
          `${intro} (files: ${merged.join(', ') || 'none'}${conflicts.length ? `; the marked places are resolved` : ''}). The merged code does not pass the checks:\n\n${check.error}\n\n` +
            `${twice} Fix it with the smallest change that keeps both the person's changes and Hatch's update. Do not touch layout.json. ${redo.length ? listAsk : reply}`
        );
        if (!(await listed())) return ended(noList);
        tidy();
        check = await this.#checks(turn);
      }
      if (!check.ok && !check.soft) return ended({ ok: false, code: `checks-${check.stage}`, reason: `checks: ${failureLine(check.error)}` });
      return ended({ ok: true });
    } catch (e) {
      return ended({ ok: false, code: e?.failed ?? (e?.cut ? 'cut-off' : 'engine'), reason: failureLine(e?.message || e), ...(e?.cut ? { cut: true } : null) });
    } finally {
      clearTimeout(timer);
      turn.ownChecker?.close();
      this.#release();
    }
  }

  /** Builds an app again from its files (after a Hatch update put the owner's version back). */
  rebundle(appId) {
    return this.#bundle(appId);
  }

  /** One static-check process for many checkApp calls; close() it after the last. */
  checker() {
    return new Checker();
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
   * or {ok:false, stage, error}. `checker`: one process for the static checks
   * of every app of the run (checker()), else one for this app.
   */
  checkApp(appId, checker = null) {
    return this.queued(appId, async () => {
      if (!apps.hasEntry(appId)) return { ok: false, stage: 'bundle', error: 'app.json or index.tsx is missing' };
      const turn = { requestId: `check-${appId}-${Date.now()}`, appId, auto: true, isNew: false, steps: [], rounds: 0, selfTestTaps: 0, selfTestTag: 'update', lastLook: true, checker, clock: new journal.Phases('checks') };
      const r = await this.#checks(turn);
      turn.ownChecker?.close();
      journal.note({ kind: 'check', app: appId, ...(r.ok || r.soft ? { outcome: 'done' } : { outcome: 'failed', code: `checks-${r.stage}`, reason: failureLine(r.error) }), ...turn.clock.result() });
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
    const turn = { requestId, appId, text: S.updateFixText, isNew: false, name: null, cancelled: false, fixed: false, rounds: 0, steps: [], afterUpdate: true, selfTestTaps: 0, selfTestTag: 'update' };
    turn.claudeText = this.#afterUpdatePrompt(appId, String(error || 'the app stopped working').slice(0, 4000), version);
    this.emit({ type: 'started', requestId, appId, isNew: false, name, summary: S.updateFixing, style: 'dispatch', afterUpdate: true });
    await this.#start(turn);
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
    if (!apps.isApp(appId) || !rules.isLocalApp(appId)) return { skipped: 'not one of your apps', code: 'not-yours' };
    // "answer": Claude only reads and answers values for the rule's later steps (ruleAsk.mjs).
    if (Array.isArray(answer) && answer.length) {
      if (Date.now() < this.limitedUntil) return { error: 'usage limit', code: 'usage-limit' };
      if (!rules.claudeTake({ app: appId, rule, ask: true }).ok) return { skipped: 'daily limit', code: 'daily-limit' };
      const r = await ruleAsk({ prompt, rule, fields: answer, notifications });
      return r.error ? { ...r, code: 'claude' } : r;
    }
    const take = rules.claudeTake({ app: appId, rule });
    if (!take.ok) return { skipped: 'daily limit', code: 'daily-limit' };
    const claudeText =
      `This is a background task from the automation "${rule}" in Hatch. Nobody is watching; nobody can answer questions.\n\n${prompt}${notificationsBlock(notifications)}\n\n` +
      `Make only the change asked for. Never delete or reset the person's data. ` +
      `End your reply with one line "SUMMARY: <what changed, under 8 plain words>: <why>".`;
    const r = await this.improve({ appId, requestId, text: `Automation: ${rule}`, claudeText, taps: 0, landAs: 'rule', rule });
    if (!r.commit) return { error: String(r.error || 'no change').slice(0, 200), ...(r.refused ? { code: r.refused } : { turned: true }) };
    return { turned: true, commit: r.commit, line: r.summary?.what ?? 'Changed', left: take.left };
  }

  async #stopped(turn) {
    turn.outcome = { outcome: 'stopped' };
    await turn.early?.result;
    this.known.forget(apps.session(turn.appId).sessionId);
    turn.looked = null;
    this.#dropHeld(turn);
    if (turn.before) {
      await this.#findExtras(turn).catch(() => {});
      const createdGone = [...(turn.created ?? [])];
      await this.#revertExtras(turn).catch(() => {});
      if (createdGone.length) turn.closeApps = createdGone;
    }
    const removed = await this.#putOwnBack(turn).catch(() => false);
    if (!removed) await this.#bundle(turn.appId).catch(() => {});
    apps.appendChat(turn.appId, { role: 'stopped', requestId: turn.requestId });
    this.emit({ type: 'done', requestId: turn.requestId, appId: turn.appId, commit: null, stopped: true, removed, ...(turn.closeApps ? { closeApps: turn.closeApps } : {}) });
  }

  /** The turn's own app as it was before the turn; a new one that never worked is removed (true). */
  async #putOwnBack(turn) {
    if (!turn.worked) return this.#discard(turn.appId);
    await git.revertToDirty(turn.appId, turn.before, true, this.#notOurs(turn));
    return false;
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

  /** What the CLI lets this turn do (claude.mjs turnPolicy). */
  #walls(turn) {
    const received = isReceived(turn.appId);
    if (received) return { received };
    const open = [...(turn.open ?? [])].sort();
    const asked = askedFor(turn);
    // On home a turn may start new apps: every folder that was there before it is closed unless open.
    const closed = turn.hatch && asked ? [...turn.existed].filter((id) => id !== turn.appId && !open.includes(id)).sort() : null;
    return { received, open, closed, alone: !asked };
  }

  /**
   * A claude turn, and what follows a change_part call in it: the bar asks the person, and
   * with a Yes Claude goes on in the same session with that part open too. The CLI's rules
   * are fixed when it starts, so going on is another process (WarmPool.get), and the tool
   * tells Claude to end its reply instead of waiting inside the call.
   */
  async #askedTurn(turn, text) {
    turn.asks = new Map();
    let answer = await this.#claudeTurn(turn, text);
    while (turn.asks.size && !turn.cancelled) {
      turn.askRounds = (turn.askRounds ?? 0) + 1;
      const said = [];
      for (const [id, reply] of turn.asks) {
        const was = turn.clock.enter('asking');
        let r = await reply;
        turn.clock.enter(was);
        if (r === 'yes' && !turn.open.has(id) && id !== turn.appId) {
          if (this.appQueues.has(id)) r = 'busy'; // taken while the question was up
          else await this.#openPart(turn, id);
        }
        said.push(
          r === 'yes'
            ? `They said yes: in this turn you may now change ../${id} too.`
            : r === 'busy'
              ? `../${id} is being changed by another request right now: leave it, and tell them to ask again in a moment.`
              : `${r === 'no' ? 'They said no' : 'Nobody answered'}: leave ../${id} as it is.`
        );
      }
      if (turn.cancelled) break;
      turn.asks = new Map();
      turn.allText = stripSummary(turn.allText);
      answer = await this.#claudeTurn(turn, `(From Hatch, about your change_part call) ${said.join(' ')} Now finish what they asked, and say in your reply if something had to be left out.${SUMMARY_ASK}`);
    }
    turn.asks = null;
    return answer;
  }

  /** The part is this turn's from now on: later turns on it wait, and a restart puts it back as it is now. */
  async #openPart(turn, id) {
    this.#hold(id, new Promise((res) => (turn.ended ??= []).push(res)));
    const now = await git.dirtyFiles().catch(() => new Map());
    for (const f of [...turn.before.keys()]) if (f.startsWith(`${id}/`)) turn.before.delete(f);
    for (const [f, data] of now) if (f.startsWith(`${id}/`)) turn.before.set(f, data);
    turn.open.add(id);
    this.#noteBefore(turn, [id]);
  }

  /** One question in the bar, in Hatch's words: 'yes', 'no', or null (nobody answered, or the turn was stopped). One at a time. */
  #askPerson(turn, question) {
    const run = (turn.asking ?? Promise.resolve()).then(
      () =>
        new Promise((resolve) => {
          if (turn.cancelled) return resolve(null);
          const ask = `${turn.requestId}:${(turn.askSeq = (turn.askSeq ?? 0) + 1)}`;
          const options = [{ pick: 'yes', label: S.yes }, { pick: 'no', label: S.no }];
          const done = (pick) => {
            clearTimeout(timer);
            turn.question = null;
            this.emit({ type: 'chosen', requestId: turn.requestId, appId: turn.appId, ask, pick });
            resolve(pick);
          };
          const timer = setTimeout(() => done(null), ASK_MAX_MS);
          turn.question = { ask, question, options, done };
          this.emit({ type: 'choose', requestId: turn.requestId, appId: turn.appId, ask, question, options });
        })
    );
    turn.asking = run;
    return run;
  }

  /** {type:"answer", requestId, ask, pick}: what the person tapped. */
  answer({ requestId, ask, pick }) {
    const q = this.turns.get(requestId)?.question;
    if (!q || q.ask !== ask || !q.options.some((o) => o.pick === pick)) return false;
    q.done(pick);
    return true;
  }

  /** A call of one of Hatch's own tools that the CLI accepted (turnTools.mjs answerShared said it makes sense; checked again here). */
  #toolUsed(turn, name, input) {
    if (!turn.remember || !askedFor(turn) || isReceived(turn.appId)) return;
    if (name === 'change_part') {
      const p = scope.partCalled(input?.part);
      if (!p || p.received || !turn.asks || turn.asks.has(p.id)) return;
      // Claude ends its reply after this tool, so every call gets an answer, also one that needs no question.
      if (p.id === turn.appId || turn.open.has(p.id)) turn.asks.set(p.id, 'yes');
      else if ((turn.askRounds ?? 0) < MAX_ASKS) turn.asks.set(p.id, this.appQueues.has(p.id) ? 'busy' : this.#askPerson(turn, S.askChange(p.name)));
    } else if (name === 'remember') {
      const { line } = cleanPreference(input?.preference);
      if (line && !turn.remember.includes(line) && turn.remember.length < PREFERENCES_PER_TURN) turn.remember.push(line);
    } else if (name === 'set_look') {
      const { change } = theme.lookChange(input);
      if (!change) return;
      turn.look.push(change);
      this.#dispatching(turn);
      this.#step(turn, { kind: 'changed', part: 'the look' });
    }
  }

  /** One claude turn on the app's warm process; streams text and steps to the client. */
  async #claudeTurn(turn, text) {
    const { appId, requestId } = turn;
    const s = apps.session(appId);
    const proc = this.pool.get(appId, apps.appDir(appId), s, this.#walls(turn));
    turn.proc = proc;
    turn.final = false;
    let lastLine = '';
    let answer = '';
    const pending = new Map();
    let message = {}; // Claude's message now: {over, summary, wrote, failed}
    const top = turn.parent ?? turn;
    const maybeDone = () => {
      if (!message.over || pending.size || !message.wrote || message.failed) return;
      if (!message.summary) return this.#liveBuild(turn);
      if (turn.cancelled || turn.early || turn.auto || turn.reviewing || turn.asks?.size || turn.needs || MORE_THAN_EDITS.test(turn.allText)) return;
      this.#showEarly(turn);
    };
    const started = Date.now();
    const warm = proc.alive;
    turn.warm ??= warm;
    const was = turn.clock.enter(warm ? 'claude' : 'start');
    const result = await proc.run(text, (ev) => {
      if (message.over && (ev.kind === 'text' || ev.kind === 'tool')) message = {};
      if (ev.kind === 'ready') turn.clock.enter('claude');
      else if (ev.kind === 'said') {
        message.over = true;
        maybeDone();
      } else if (ev.kind === 'text') {
        const said = ev.text.match(EARLY_RE);
        if (said) {
          ev = { ...ev, text: ev.text.slice(said[0].length) };
          if (!turn.auto && !turn.style) {
            if (said[1].toLowerCase() === 'change') {
              this.#dispatching(turn);
              if (!turn.hatch) this.#warmChecks(turn);
            } else {
              turn.style = 'chat';
              this.emit({ type: 'style', requestId, appId, style: 'chat' });
            }
          }
          if (!ev.text.trim()) return;
        }
        // The reply is the text after the last tool use: what Claude says
        // between tools ("Good. Now the notes.") is working talk, not the answer.
        if (summaryLine(ev.text)) message.summary = true;
        answer += (answer ? '\n' : '') + ev.text;
        // Every text of the turn, for the SUMMARY line (it may come before the last tool use).
        turn.allText = (turn.allText ? `${turn.allText}\n` : '') + ev.text;
        this.emit({ type: 'text', requestId, delta: ev.text });
      } else if (ev.kind === 'tool') {
        answer = '';
        pending.set(ev.id, ev);
        top.tools = (top.tools ?? 0) + 1;
        if (turn.early) turn.early.stale = true;
        // Noted before the write happens, so a restart in the middle of it knows.
        if (/^(Write|Edit|MultiEdit)$/.test(ev.name)) {
          this.#writing(turn, ev.input?.file_path);
          if (/\.tsx?$/.test(ev.input?.file_path)) this.#warmChecks(turn, otherAppOf(ev.input.file_path, appId) ?? appId);
        }
        const line = stepLine(ev);
        const st = sheetStep(ev);
        if (st) this.#step(turn, st, false);
        this.emit({ type: 'tool', requestId, appId, summary: line ?? lastLine, step: ev.name, steps: collapseSteps(turn.steps) });
        if (line) turn.status = line;
        if (line) lastLine = line;
      } else if (ev.kind === 'toolResult') {
        const tool = pending.get(ev.id);
        pending.delete(ev.id);
        if (tool?.name.startsWith(TOOL_PREFIX) && !ev.isError) this.#toolUsed(turn, tool.name.slice(TOOL_PREFIX.length), tool.input);
        if (tool && /^(Write|Edit|MultiEdit)$/.test(tool.name) && !ev.isError) {
          // A write into another app's folder (a home screen button for this app):
          // that app shows as being changed, and its watcher waits for the checks.
          const other = otherAppOf(tool.input?.file_path, appId);
          if (other && turn.hatch && !turn.existed?.has(other)) {
            // A new app taking shape: its icon appears once app.json is there.
            if (/app\.json$/.test(String(tool.input?.file_path))) this.#adoptCreated(turn, other, { final: false });
          } else if (other) this.#touching(turn, other);
          this.#dispatching(turn);
          this.#liveBuild(turn, { first: true });
          message.wrote = true;
        }
        if (ev.isError) message.failed = true;
        maybeDone();
      } else if (ev.kind === 'login') {
        turn.needs = { needs: 'login' };
      } else if (ev.kind === 'limit') {
        this.limitedUntil = ev.resetsAt || Date.now() + 15 * 60 * 1000;
        turn.needs = { needs: 'limit', detail: { resetsAt: ev.resetsAt } };
      }
    })
      .catch((e) => Promise.reject(Object.assign(e, { failed: 'claude' })))
      .finally(() => turn.clock.enter(was));
    const ms = Date.now() - started;
    // Which model made this turn, in the app's log and hatchd's (SPEC 4.1: Hatch picks the model).
    turn.model = proc.model ?? proc.asked ?? 'cli default';
    const kind = turn.reviewing ? 'review' : turn.fixed ? 'fix' : 'turn';
    appLog(appId, `${kind}: model ${turn.model}${proc.asked && proc.model && !proc.model.includes(proc.asked) ? ` (asked for ${proc.asked})` : ''}, ${Math.round(ms / 1000)} s${warm ? '' : ', cold start'}`);
    console.log(new Date().toISOString(), `${kind} ${appId}: model ${turn.model}, ${ms} ms`);
    if (result.isError) {
      const err = Object.assign(new Error(result.text || 'claude reported an error'), { failed: 'claude' });
      if (turn.needs) Object.assign(err, turn.needs);
      else if (/not logged in|\/login/i.test(result.text)) err.needs = 'login';
      throw err;
    }
    if (!s.started) apps.saveSession(appId, { ...s, started: true });
    return answer || stripEarly(result.text);
  }

  /** A write the CLI is about to try: which file of which part. */
  #writing(turn, file) {
    if (!turn.wrote) return;
    const rel = inApps(file, turn.appId);
    if (!rel || turn.wrote.has(rel)) return;
    turn.wrote.add(rel);
    const id = rel.split('/')[0];
    if (rel === LAYOUT) this.#noteMore(turn, (e) => ({ ...e, wroteLayout: true }));
    else if (turn.hatch && !turn.existed.has(id)) this.#noteMore(turn, (e) => (e.made.includes(id) ? e : { ...e, made: [...e.made, id] }));
  }

  // ---- bundling -------------------------------------------------------

  /** `gate`: a last check once the code passed the smoke check; what it rejects is not written, so it never reaches the screen. */
  async #bundle(appId, extra = {}, gate = null) {
    const seq = ++this.bundleSeq;
    const manifest = apps.readManifest(appId);
    const { actions: decl, errors: actionErrors } = readDeclared(manifest);
    // app.json "expires" (expiry.mjs) is checked with the actions: a bad date fails the turn's checks.
    const errors = [...actionErrors, ...(expiryProblem(manifest) ? [expiryProblem(manifest)] : [])];
    const declared = decl.length || errors.length ? { ids: decl.map((a) => a.id), errors } : null;
    const verify = async (code) => {
      const v = await smokeCheck(code, declared);
      if (v.skipped) appLog(appId, 'the smoke check did not run: its interpreter did not start; only the checks on the phone tried this build');
      const r = v.ok && gate ? await gate() : v;
      if (!r.ok) return r;
      // A slow build that started before one that is there already has older files in it (a
      // watcher's, when a change comes right after an Undo): it never takes the newer one's place.
      if ((this.lastSeq.get(appId) ?? 0) > seq) {
        late = true;
        return { ok: false, error: 'a newer build is there' };
      }
      this.lastSeq.set(appId, seq);
      if (v.skipped) this.untested.add(appId); // about the build that is there, never one that came too late
      else this.untested.delete(appId);
      return r;
    };
    let late = false;
    let r;
    try {
      r = await bundleApp(apps.appDir(appId), { verify, banner: `// hatch-bundle ${seq}` });
    } catch (e) {
      if (late) return null;
      throw e;
    }
    this.emit({ type: 'bundled', appId, ms: r.ms, bytes: r.bytes, seq, ...extra });
    return r;
  }

  /**
   * Bundles, then waits briefly for the phone's first-render report. Only a bundle
   * that passes the smoke check and `gate` is written, and so shown to the person;
   * one the gate holds back is {ok: true, kept: true}: its problems are in #checks.
   */
  async #bundleAndCheck(turn, gate) {
    const { appId } = turn;
    if (!apps.hasEntry(appId)) return { ok: false, stage: 'bundle', error: 'app.json or index.tsx is missing' };
    // No more live bundles for this claude turn: one landing after this one
    // would race it (it is re-armed when the fix turn starts).
    const top = turn.parent ?? turn;
    clearTimeout(top.liveTimer);
    top.final = true;
    if (top.liveBundle) await top.liveBundle.catch(() => {});
    let waitRender = null;
    let kept = false;
    const seq = this.bundleSeq + 1;
    try {
      await this.#bundle(appId, { final: true }, async () => {
        kept = !(await gate());
        if (kept) return { ok: false, error: 'held back' };
        waitRender = this.#waitRender(appId, turn, seq); // its time starts when the build is written
        return { ok: true };
      });
    } catch (e) {
      waitRender?.cancel();
      if (kept) return { ok: true, kept: true };
      return { ok: false, stage: 'bundle', error: String(e?.message || e).slice(0, 4000) };
    }
    const live = (top.live ??= new Set());
    if (turn.isNew && !live.has(appId)) {
      live.add(appId);
      this.emit({ type: 'appReady', requestId: turn.requestId, appId });
    }
    const clock = top.side ?? turn.clock;
    const was = clock.enter('reload');
    const report = await waitRender?.promise;
    if (report?.waitedMs) clock.move('calm', report.waitedMs);
    if (report?.held) this.#holds(turn, report);
    clock.enter(was);
    if (!report?.held) top.shown = top.clock.elapsed;
    if (report && !report.ok) return { ok: false, stage: 'render', error: report.error || 'render failed' };
    // Overnight turns always tap through the app, even if a window has it open. An open app whose
    // person is in the middle of something (`held`) shows the build later: it is tried off screen now.
    if ((!report || report.held || turn.auto) && (report?.held || turn.selfTestTaps != null || (!this.open.has(appId) && !turn.isNew))) {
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
   * with the typecheck and the UI-thread rule (child process) beside it, then the
   * phone renders the new build. A build that fails any of them is not shown: the
   * person keeps the version they are using until a fix round passes. Resolves {ok:true} or
   * {ok:false, stage, error, soft, typeErrors}: `error` is what Claude is told,
   * `soft` means only type errors are left.
   */
  async #checks(turn) {
    return (await this.#checkTogether(turn, [turn]))[0][1];
  }

  /** `together(ok)`: told how this part did before it is shown; resolves whether it may be. */
  async #check(turn, together) {
    const { appId, requestId } = turn;
    this.emit({ type: 'tool', requestId, appId, summary: S.checking });
    turn.status = S.checking;
    const statics = this.#staticChecks(appId, turn);
    // rules.json (SPEC 6.9): the app's background rules must be valid, and name declared actions.
    const ruleErrors = rules.checkApp(appId);
    // app.json "handles" (SPEC 6.6): what Hatch may open the app for, and that the code reads it.
    const handleErrors = checkHandles(apps.appDir(appId));
    const knobErrors = readKnobs(apps.appDir(appId)).errors;
    const passes = async () => {
      const s = await statics;
      if (ruleErrors.length || handleErrors.length || knobErrors.length || s.worklets?.ok === false) return false;
      // Type errors alone are accepted in the end (SPEC 4.4): held back only while a fix round can still come.
      return s.typecheck?.ok !== false || turn.rounds >= MAX_FIX_ROUNDS || !!turn.lastLook;
    };
    // After Stop nothing new comes on screen.
    const gate = async () => (await together(await passes())) && !(turn.parent ?? turn).cancelled && !(turn.parent ?? turn).early?.stale;
    const [render, stat] = await Promise.all([this.#bundleAndCheck(turn, gate), statics]);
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
    if (ruleErrors.length) {
      stage = stage || 'rules';
      fails.push(`rules.json (see "Rules" in CLAUDE.md):\n- ${ruleErrors.slice(0, 12).join('\n- ')}`);
    }
    if (handleErrors.length) {
      stage = stage || 'handles';
      fails.push(`app.json "handles" (see "Opened for something" in CLAUDE.md):\n- ${handleErrors.join('\n- ')}`);
    }
    if (knobErrors.length) {
      stage = stage || 'knobs';
      fails.push(`${KNOBS} (see "Knobs" in CLAUDE.md):\n- ${knobErrors.slice(0, 12).join('\n- ')}`);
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
    const skipped = [stat.error, stat.typecheck?.skipped, stat.worklets?.skipped].filter(Boolean);
    if (skipped.length) apps.appendChat(appId, { role: 'checks', skipped: skipped.join('; '), requestId });
    if (!fails.length) return { ok: true };
    return { ok: false, stage, error: fails.join('\n\n').slice(0, 6000), soft: !hard, typeErrors };
  }

  /** Checks (a) and (b) in the turn's child process; an app that does not bundle is not checked. */
  async #staticChecks(appId, turn) {
    if (!apps.hasEntry(appId) || process.env.HATCH_STATIC_CHECKS === 'off') return {};
    return this.#checkerOf(turn).check(apps.appDir(appId));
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

  /** {type:"rendered", appId, ok, error?, held?, waitedMs?} from the host after a (re)load; held: ready, waiting for the person to pause. */
  rendered({ appId, ok, error, seq, held, waitedMs }) {
    const r = this.renderWaits.get(appId);
    const report = { ok: !!ok, error, held: !!held, seq: Number.isFinite(seq) ? seq : null, waitedMs: waitedMs > 0 ? Number(waitedMs) : 0 };
    if (r) r(report);
    if (!report.held) this.#cameIn(appId, report);
  }

  /** The phone keeps this build for a calm moment. A newer one takes its place in the same wait. */
  #holds(turn, report) {
    const { appId } = turn;
    const since = this.heldBuilds.get(appId)?.since ?? performance.now() - report.waitedMs;
    this.heldBuilds.set(appId, { id: turn.requestId, seq: report.seq, since });
    ((turn.parent ?? turn).held ??= new Set()).add(appId);
  }

  /** A build that waited is on screen, or did not open: its own journal line, as its turn has long ended. */
  #cameIn(appId, { ok, error, seq }) {
    const h = this.heldBuilds.get(appId);
    if (!h || (seq != null && h.seq != null && seq < h.seq)) return;
    this.heldBuilds.delete(appId);
    const end = ok ? { outcome: 'done' } : { outcome: 'failed', code: 'checks-render', reason: failureLine(error || 'render failed') };
    journal.note({ kind: 'shown', app: appId, id: h.id, ...end, waitedMs: Math.round(performance.now() - h.since) });
  }

  /** What this turn built goes back: nothing of it will come in. */
  #dropHeld(turn) {
    for (const [appId, h] of this.heldBuilds) if (h.id === turn.requestId) this.heldBuilds.delete(appId);
    turn.held?.clear();
  }

  /**
   * A new app, made by a new-app turn or by the Hatch agent on home, appears as soon as its
   * files first build, and fills in as Claude goes on: after that a build goes out where a
   * message of Claude's ends, since its edits belong together. What comes on screen passed the
   * smoke check, the types and the UI-thread rule; what does not is just not shown yet. Never
   * for an app that was there: each build shown is a change under the person.
   */
  #liveBuild(turn, { first = false } = {}) {
    clearTimeout(turn.liveTimer);
    if (turn.parent || turn.auto || turn.reviewing) return;
    turn.live ??= new Set();
    const ids = (turn.isNew ? [turn.appId] : [...(turn.created ?? [])]).filter((id) => apps.hasEntry(id) && !(first && turn.live.has(id)));
    if (!ids.length) return;
    turn.liveTimer = setTimeout(() => {
      if (turn.liveBundle || turn.cancelled || turn.final) return;
      turn.liveBundle = (async () => {
        for (const id of ids) {
          const used = turn.tools;
          const ok = await this.#bundle(id, {}, async () => {
            const s = await this.#staticChecks(id, turn);
            // Edited since: this build is of files that are not there any more.
            return { ok: s.worklets?.ok !== false && s.typecheck?.ok !== false && !turn.cancelled && !turn.final && (first || turn.tools === used), error: 'not yet' };
          }).catch(() => null); // Mid-turn files are often incomplete; the checks at the end decide.
          if (!ok || turn.live.has(id)) continue;
          turn.live.add(id);
          turn.shown ??= turn.clock.elapsed;
          this.emit({ type: 'appReady', requestId: turn.requestId, appId: id });
        }
      })().finally(() => (turn.liveBundle = null));
    }, first ? 300 : 0);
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
        if (this.turning.has(appId)) return;
        if ([...this.turns.values()].some((t) => t.appId === appId || t.touched?.has(appId))) return; // the turn bundles
        clearTimeout(timer);
        const build = async () => {
          if (this.turning.has(appId)) return; // built with the knob
          // A turn in another app may be writing here (home's button for it): hatchd hears of
          // the first write after it is on disk. Its checks build it; half of it is never shown.
          if (this.turns.size) {
            timer = setTimeout(build, 2000);
            return;
          }
          try {
            await this.#bundle(appId);
          } catch (e) {
            this.emit({ type: 'bundleError', appId, message: String(e?.message || e).slice(0, 2000) });
          }
        };
        timer = setTimeout(build, 150);
      });
    } catch {
      return;
    }
    this.open.set(appId, { close: () => (clearTimeout(timer), watcher.close()) });
  }

  closeApp(appId) {
    this.#cameIn(appId, { ok: true, seq: null }); // it is there the next time the app opens
    this.open.get(appId)?.close();
    this.open.delete(appId);
  }

  // ---- other requests -------------------------------------------------

  cancel(requestId) {
    const t = this.turns.get(requestId);
    if (!t) return false;
    t.cancelled = true;
    t.question?.done(null);
    if (t.proc) this.pool.drop(t.appId);
    return true;
  }

  async restore({ appId, commit, requestId }) {
    if (appId === 'theme') {
      return this.#enqueue(['theme'], requestId, async () => {
        const made = theme.restoreTheme(commit);
        journal.note({ kind: 'restore', app: appId, id: requestId, outcome: made ? 'done' : 'same', to: commit });
        this.emit({ type: 'restored', requestId, appId, commit: made, to: commit, removed: false, theme: theme.readTheme() });
      });
    }
    return this.#enqueue([appId], requestId, async () => {
      // Changes made by one request across several apps (Hatch-Apps) go back together.
      const others = await this.#linkedRestore(appId, commit);
      // One change taken back takes back what it changed for every app too: preferences and the look.
      const shared = await git.onlyChangeSince(appId, commit, PREFERENCES);
      const prefs = !!shared && changeLines({ add: shared.removed, remove: shared.added });
      const look = shared?.look ? theme.undoChange(shared.look) : null;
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
      label += `\n\n${others.length ? `Hatch-Apps: ${[appId, ...others].join(', ')}\n` : ''}Hatch-From: ${appId}${look ? `\nHatch-Look: ${look}` : ''}`;
      const made = await git.commitPaths([`${appId}/`, ...others.map((x) => `${x}/`), ...(prefs ? [PREFERENCES] : [])], label);
      // A built-in app: the version Hatch last gave it goes back too, so its next update is merged from the right one.
      await upstream.wentBack(appId, commit, shippedVersion(appId)?.known ?? {}).catch((e) => appLog(appId, `going back: ${String(e?.message || e).slice(0, 200)}`));
      journal.note({ kind: 'restore', app: appId, id: requestId, outcome: made ? 'done' : 'same', to: commit, ...(others.length ? { with: others } : null) });
      if (existed) apps.appendChat(appId, { role: 'restore', commit: made, to: commit });
      for (const id of others) apps.appendChat(id, { role: 'restore', commit: made, to: commit, via: appId });
      this.emit({ type: 'restored', requestId, appId, commit: made, to: commit, removed: !existed, ...(look ? { theme: theme.readTheme() } : {}), ...(others.length ? { apps: [appId, ...others] } : {}) });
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
    if (this.#working().has(appId)) return { ok: false, busy: true };
    this.pool.drop(appId);
    apps.forgetClaude(appId);
    apps.newConversation(appId);
    const paths = [];
    const notes = path.join(apps.appDir(appId), 'NOTES.md');
    if (fs.existsSync(notes)) {
      fs.rmSync(notes);
      paths.push(`${appId}/NOTES.md`);
    }
    if (readPreferences() !== null && changeLines({ remove: await git.linesAddedBy(appId, PREFERENCES) })) paths.push(PREFERENCES);
    const name = apps.readManifest(appId)?.name ?? appId;
    const commit = paths.length ? await git.commitPaths(paths, `Forget what Claude learned in ${name}\n\nHatch-Summary: ${S.forgot(name)}\nHatch-From: ${appId}`) : null;
    appLog(appId, `forgot everything: conversations, ${paths.join(' and ') || 'no notes'}${commit ? ` (commit ${commit})` : ''}`);
    return { ok: true, commit };
  }

  /** A fresh session id; NOTES.md stays, so Claude keeps what it knows about the app (SPEC 4.2). */
  newConversation(appId) {
    // Hatch's own work on the app (an update being merged) ends on its process; the next turn starts another.
    if (this.busyApps().has(appId) || !this.#working().has(appId)) this.pool.drop(appId);
    apps.appendChat(appId, { role: 'newConversation' });
    return apps.newConversation(appId);
  }

  /** A process is up for home's next conversation. */
  #homeWaits() {
    const p = this.homeNext && this.pool.procs.get('home');
    return !!p && p.alive && p.sessionId === this.homeNext;
  }

  /**
   * The person is about to ask something here (the bar was touched): its Claude process
   * starts now, so the request does not wait for that. With the walls the request would
   * have; if it turns out to need others, it starts its own as always. chat: a reply in
   * the conversation, else on home a request starts a new one (prompt).
   */
  warm({ appId, chat }) {
    const id = appId ?? 'home';
    if (!apps.ID_RE.test(String(id)) || !apps.hasEntry(id) || this.#working().has(id) || Date.now() < this.limitedUntil) return false;
    const hatch = id === 'home';
    const turn = { appId: id, hatch, existed: appFolders(), open: new Set(scope.startingScope({ appId: id, text: '', asked: true }).open) };
    const fresh = hatch && !chat;
    if (fresh && !this.#homeWaits()) this.homeNext = crypto.randomUUID();
    this.pool.warm(id, apps.appDir(id), fresh ? { sessionId: this.homeNext, started: false } : apps.session(id), this.#walls(turn));
    return true;
  }

  /** App ids with a turn running or waiting in line now (the conversations list's running). */
  busyApps() {
    return new Set([...this.turns.values()].map((t) => t.appId));
  }

  /** Apps something is at work on: a person's turn, or Hatch's own work in the app's queue (a built-in app's update). */
  #working() {
    return new Set([...this.busyApps(), ...this.appQueues.keys()]);
  }

  /** Nothing runs or waits in line. */
  atRest() {
    return !this.working && !this.#working().size && !this.startupHold;
  }

  /** Turns running now, for a client that connects late (a new app's window opens mid-turn). */
  liveTurns() {
    return [...this.turns.values()].filter((t) => !t.auto).map((t) => ({ requestId: t.requestId, appId: t.appId, isNew: t.isNew, name: t.name, text: t.text, status: t.status, style: t.style ?? 'dispatch', steps: collapseSteps(t.steps || []), ...(t.question ? { choose: { ask: t.question.ask, question: t.question.question, options: t.question.options } } : {}) }));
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

/** History's Remove: which change the person means, for Claude only (their words name it, without the code). */
export function takenOut(commit) {
  if (typeof commit !== 'string' || !/^[0-9a-f]{4,40}$/.test(commit)) return null;
  return `\n\n(Hatch note: the person tapped Remove on the change made in commit ${commit}. Remove what that change added and keep everything else as it is.)`;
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

/** A written file as "<id>/<file>" in the apps repo, or null when it is not in an app. Links and /sdcard's other spelling count as what they are. */
function inApps(file, appId) {
  if (typeof file !== 'string' || !file) return null;
  const rel = path.relative(realSpelling(config.apps), realSpelling(path.resolve(apps.appDir(appId), file))).split(path.sep).join('/');
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) && rel.includes('/') ? rel : null;
}

/** The id of another app folder a written file belongs to ("../home/index.tsx" from a turn on "vaping"), or null. */
export function otherAppOf(file, appId) {
  const id = inApps(file, appId)?.split('/')[0];
  return id && id !== appId && apps.ID_RE.test(id) ? id : null;
}

/** Someone asked for this turn and is there to answer (not overnight, a rule, an update, or the look-over of a new app). */
const askedFor = (turn) => !turn.auto && !turn.afterUpdate && !turn.parent;

/**
 * The parts open to a turn, for its prompt: "../water, ../home", or ''. Folder ids only: a
 * part's name is written by turns and people, and nothing like that goes into Hatch's own words.
 */
const openDirs = (turn) => [...(turn.open ?? [])].map((id) => `../${id}`).join(', ');

/** Ids a new app may not take: every folder, and every removed app (Bring back must never land on a new app). */
function takenIds() {
  let removed = [];
  try {
    removed = fs.readdirSync(path.dirname(apps.removedDir('x')));
  } catch {}
  return [...new Set([...appFolders(), ...removed, ...apps.RESERVED])].filter((x) => !x.startsWith('.')).sort().join(', ') || 'none';
}
