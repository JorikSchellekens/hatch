// The connection to hatchd (SPEC 4.3) and the turn state every Hatch bar
// reads. One instance per JS runtime: the grid and every mini-app surface
// share it, so a turn started on the grid keeps showing Working inside the
// app it opens.
import { AppState } from 'react-native';
import HatchRuntime from '../../../modules/hatch-runtime';
import { hatchEngine, restartV2 } from './hatchEngine';
import type { AllowItem } from '../bar/allow';
import type { ActionContext } from '../runtime/actions';

export type BarPhase = 'idle' | 'working' | 'done' | 'needs' | 'error' | 'choosing';

export type Turn = {
  requestId: string;
  text: string;
  /** App the turn runs in (null until hatchd decides, for requests said on home). */
  appId: string | null;
  /** Where the request was made: null = home/grid, else that app. */
  from: string | null;
  isNew: boolean;
  name: string | null;
  phase: BarPhase;
  status: string;
  kicks: number;
  answer: string;
  commit: string | null;
  /** History's Remove: the commit it takes out (takeOut). */
  takeOut?: string;
  error: string | null;
  needs: { kind: 'login' | 'limit'; resetsAt?: number | null } | null;
  /** Hatch asks before it goes on ("Also change Home?"); answer() sends the pick. */
  choose: { ask: string; question: string; options: { pick: string; label: string }[] } | null;
  /** The turn's steps so far, collapsed into plain lines by hatchd (for the sheet). */
  steps: string[];
  /** Auto-fix is running: calm Working, never red (INTERACTION 4.12). */
  fixing: boolean;
  /** What started it: a request, Undo, Go back to here, the crash screen's Fix it, or an app's action (SPEC 6.8). */
  kind: 'ask' | 'undo' | 'goBack' | 'fix' | 'action';
  /** An action that returned an undo: the bar offers Undo without a commit. */
  undoable: boolean;
  /** Undo and Go back run time backwards: the wave flows right to left (INTERACTION 0.5). */
  reverse: boolean;
  /** Text for Done when the engine gives none (Undo, Go back). */
  doneText: string | null;
  /** Started by another Hatch window (home made a new app; this window shows it). */
  remote: boolean;
  /** A new app's first good version is on screen ("First look. Still making it…"). */
  firstLook: boolean;
  /** Stop was pressed: the half-done change was thrown away (owner decision 5). */
  stopped: boolean;
  /**
   * How the turn shows (owner 2026-12-07: the agent decides, nothing guesses before it):
   * null while it is thinking; 'dispatch' once it changes files (Working, Done, Undo);
   * 'chat' when it ends with only an answer (the conversation sheet opens with it), or
   * for a reply typed in the sheet.
   */
  style: TurnStyle | null;
  /** Apps this turn removed (hatchd: a `REMOVE APP:` line). The bar's own app among them: its window closes after Undo's time. */
  removedApps?: string[];
  /** The app this turn opened (hatchd: an `OPEN APP:` line): its answer does not open the conversation sheet. */
  openedApp?: string;
  /** A rule said in the bar (SPEC 6.9): its Done line is read, and Undo restores the app that owns the rule. */
  rule?: boolean;
  /** What the rules this turn wrote still need allowed (hatchd rules.turnNeeds): the Done card shows the first with Allow. */
  allow?: AllowItem[];
  /** Why it failed (hatchd error.why): "checks" (put back; say it another way) or "reach". */
  why?: 'checks' | 'reach' | null;
  /** Said in the app's own place: Try again goes to that app too. */
  toApp?: boolean;
  /** A reply typed in a conversation (askChat), and that conversation's Claude session: Try again lands there too. */
  reply?: boolean;
  sid?: string | null;
  /** The picture that went with the words: its file in the app's .hatch/ (bar/picture.tsx). */
  picture?: string;
  t: number;
};

/** What the turn turned out to be: a conversation (chat), or a change (dispatch). */
export type TurnStyle = 'chat' | 'dispatch';

/** One conversation of the last 7 days (hatchd filters), newest first, for the home sheet. */
export type ConversationItem = {
  id: string;
  appId: string;
  name: string;
  start: number;
  last: number;
  title: string;
  turns: number;
  running: boolean;
  commits: number;
  /** The Claude session this conversation is; a reply with it continues it. Missing on conversations from before sessions were kept. */
  sid?: string;
};

/** What the person pointed at (point-at); hatchd adds it to Claude's prompt only. */
export type PointTarget = { component: string; label: string; props: Record<string, unknown>; source: { fileName?: string; lineNumber?: number; columnNumber?: number } | null };

/** One entry of the conversation sheet (hatchd apps.readTurns). */
export type ChatItem =
  | {
      kind: 'turn';
      requestId: string;
      t: number;
      prompt: string;
      steps: string[];
      answer: string;
      commit: string | null;
      status: 'running' | 'done' | 'error' | 'stopped';
      error?: string;
      /** Why it failed (hatchd readTurns): checks kept failing, usage limit, sign-in, or Claude out of reach. */
      why?: 'checks' | 'limit' | 'login' | 'reach';
      /** Stopped by a restart of the engine, not by Stop. */
      interrupted?: boolean;
      /** The picture that went with the words, as in Turn. */
      picture?: string;
    }
  | { kind: 'restore'; t: number; commit: string | null; to: string }
  | { kind: 'newConversation'; t: number };

/**
 * One change. `auto`: an overnight change (SPEC 4.4), `why` its reason from usage.
 * `lines`: the lines it touched per file (newest changes only), for zooming the
 * history picture to the changed part.
 */
export type HistoryItem = { commit: string; time: number; message: string; auto?: boolean; why?: string | null; /** Claude's one-line summary of the change (cards show it). */ summary?: string | null; lines?: Record<string, [number, number][]> | null };
export type RecentItem = { appId: string; name: string; icon: string | null; color: string | null; time: number; message: string | null };

/** A removed app that can come back (hatchd git.removedApps): going back to `${commit}^` brings it back. */
export type RemovedItem = { appId: string; name: string; color: string | null; commit: string; time: number };

/**
 * An app being worked on, ready, or needing the owner (hatchd appStatus.mjs),
 * for when they asked and moved away. `why` for needs: failed, interrupted,
 * signin, limit. `removed`: a new app that never worked (no icon any more).
 */
export type AppStatusItem = {
  appId: string;
  name: string;
  state: 'working' | 'ready' | 'needs';
  isNew: boolean;
  why: 'failed' | 'interrupted' | 'signin' | 'limit' | null;
  removed: boolean;
  text: string;
  t: number;
};

/**
 * Getting fixed (SPEC 3.3, hatchd afterUpdate.mjs): an app a Hatch update
 * broke. `state`: checking (built and checked again), fixing (Claude is on it,
 * `status` is the live line), fixed, failed (the fix did not work; `why`
 * failed or interrupted), needs (`why` login or limit), reverted (went back to
 * before the update). `canGoBack`: its version from before the update exists
 * and still builds.
 */
export type UpdateFixItem = {
  appId: string;
  name: string;
  state: 'checking' | 'fixing' | 'fixed' | 'failed' | 'needs' | 'reverted';
  why: 'failed' | 'interrupted' | 'login' | 'limit' | null;
  status: string | null;
  requestId: string | null;
  attempts: number;
  canGoBack: boolean;
  resetsAt: number | null;
  commit: string | null;
};
export type UpdateFix = { version: string | null; previous: string | null; at: number; items: UpdateFixItem[] };

export type EngineState = {
  connected: boolean;
  loggedIn: boolean | null;
  /** True when the engine never answered and needs setting up or restarting. */
  down: boolean;
  login: { stage: 'idle' | 'starting' | 'url' | 'done' | 'failed'; url: string | null };
  turns: Turn[];
  /** Apps being worked on, ready, or needing the owner (survives restarts: hatchd keeps it). */
  appStatus: AppStatusItem[];
  /** Apps being fixed after a Hatch update (the Getting fixed screen), or null before hatchd said. */
  updateFix: UpdateFix | null;
  /** What hatchd does after its own start (built-in apps, rules...), or null: the phone is busy with it. */
  startup: string | null;
};

type Listener = () => void;
type MsgListener = (m: any) => void;

const URL = 'ws://127.0.0.1:7457';
// COPY.md keys (kept here so the engine client has no UI imports).
const STATUS_START = 'Getting started…'; // bar.status.start
const STATUS_FIXING = 'Fixing a small problem…'; // bar.status.fixing
const STATUS_FIRST_LOOK = 'First look. Still making it…'; // bar.status.firstLook
const STATUS_UNDOING = 'Undoing…'; // bar.status.undoing
const STATUS_GOING_BACK = 'Going back…'; // bar.status.goingBack
const STOPPED_KEPT = 'Stopped. Your app is as it was.'; // bar.stopped.kept
const DONE_FIXED = 'Fixed'; // bar.done.fixed
const DONE = 'Done'; // bar.done
const ACTION_UNDONE = 'Undone'; // bar.action.undone
const ERROR_SHORT = 'That didn’t work.'; // bar.error.short
const actionError = (error: string, name: string) =>
  error === 'timeout'
    ? `${name} took too long.` // bar.action.timeout
    : error === 'missing'
      ? `${name} can’t do that any more.` // bar.action.missing
      : `${name} couldn’t do that.`; // bar.action.failed
/** The hatchd this APK ships (hatchd/src/config.mjs VERSION; bun run check keeps them equal). */
export const HATCHD_VERSION = '0.8.75';
let upgradeTried = false;
const PING_EVERY = 10_000;
const PONG_WITHIN = 5_000;

let ws: WebSocket | null = null;
let state: EngineState = { connected: false, loggedIn: null, down: false, login: { stage: 'idle', url: null }, turns: [], appStatus: [], updateFix: null, startup: null };
const listeners = new Set<Listener>();
const msgListeners = new Set<MsgListener>();
const queue: object[] = [];
let failures = 0;
let restartedAt = 0;
let lastPong = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let pingTimer: ReturnType<typeof setInterval> | null = null;
let wanted = false;
const openApps = new Map<string, number>();
/** What this window shows now (an app id, or "home"), told to hatchd for the ready and needs lines. */
const visibleNow = new Set<string>();
const visibleListeners = new Set<() => void>();

/** Called when what this window shows changes (the bar announces news only while its window is in front). */
export function onVisibleChange(l: () => void): () => void {
  visibleListeners.add(l);
  return () => {
    visibleListeners.delete(l);
  };
}

/** Runs an app's action in this React instance (runtime/actionHost.ts registers it). */
export type ActionRunner = (
  appId: string,
  action: string,
  params: Record<string, unknown>,
  context?: ActionContext,
) => Promise<{ ok: boolean; text?: string; error?: string; undo?: (() => void | Promise<void>) | null; ms: number }>;
let actionRunner: ActionRunner | null = null;
export function setActionRunner(fn: ActionRunner | null) {
  actionRunner = fn;
}
/** Undo closures of actions the bar ran, by requestId (the bar's Undo lasts 10 s). */
const actionUndos = new Map<string, { fn: () => void | Promise<void>; t: number }>();

async function runActionTurn(requestId: string, m: { appId: string; name?: string; action: string; params?: Record<string, unknown> }) {
  const name = m.name || m.appId;
  const r = actionRunner ? await actionRunner(m.appId, m.action, m.params ?? {}) : { ok: false, error: 'failed', ms: 0 };
  if (r.ok) {
    for (const [k, v] of actionUndos) if (Date.now() - v.t > 60_000) actionUndos.delete(k);
    if (r.undo) actionUndos.set(requestId, { fn: r.undo, t: Date.now() });
    updateTurn(requestId, { phase: 'done', commit: null, doneText: r.text || DONE, undoable: !!r.undo });
  } else {
    updateTurn(requestId, { phase: 'error', error: actionError(r.error ?? 'failed', name) });
  }
  send({ type: 'actionResult', requestId, appId: m.appId, action: m.action, ok: r.ok, text: r.ok ? r.text : undefined, error: r.ok ? undefined : r.error, ms: r.ms });
}

/** hatchd's runAction (automations): no turn and no bar, just the result back. */
async function runActionHeadless(m: { requestId: string; appId: string; action: string; params?: Record<string, unknown> }) {
  const r = actionRunner ? await actionRunner(m.appId, m.action, m.params ?? {}, { via: 'rule' }) : { ok: false, error: 'failed', ms: 0 };
  send({ type: 'actionResult', requestId: m.requestId, appId: m.appId, action: m.action, ok: r.ok, text: r.ok ? r.text : undefined, error: r.ok ? undefined : r.error, ms: r.ms });
}

/** Test builds: the state adb asked for, over the real one (testState.ts). */
let shown: Partial<EngineState> | null = null;

function set(patch: Partial<EngineState>) {
  state = { ...state, ...patch, ...shown };
  listeners.forEach((l) => l());
}

/** A turn another window started (hatchd broadcasts every turn); shown by the bar of the app it runs in. */
/** New apps hatchd took away (a stopped or failed turn of the Hatch agent): their windows close. */
function closeApps(ids: unknown) {
  if (!Array.isArray(ids)) return;
  for (const gone of ids) {
    try {
      HatchRuntime.closeApp(String(gone));
    } catch {}
  }
}

function adopt(m: { requestId: string; appId: string | null; isNew?: boolean; name?: string | null; text?: string; status?: string; summary?: string; steps?: string[]; style?: string; choose?: Turn['choose'] }) {
  const asking: Partial<Turn> = m.choose ? { phase: 'choosing', choose: m.choose } : {};
  if (!m.requestId) return;
  if (state.turns.some((t) => t.requestId === m.requestId)) {
    // Asked or answered while this client was away.
    updateTurn(m.requestId, (t) => (m.choose ? asking : t.phase === 'choosing' ? { phase: 'working', choose: null } : {}));
    return;
  }
  addTurn({
    ...localTurn(m.requestId, m.text ?? '', '__remote__'),
    appId: m.appId,
    isNew: !!m.isNew,
    name: m.name ?? null,
    status: m.status || m.summary || STATUS_START,
    steps: m.steps ?? [],
    remote: true,
    ...asking,
    style: m.style === 'chat' || m.style === 'dispatch' ? m.style : null,
  });
}

/** Opens an app (a new app on its first version, or one the agent opened); the home bar replaces it to grow the app out of the pill. */
let appOpener: (appId: string) => void = (appId) => HatchRuntime.openApp(appId, null, null);
export function setAppOpener(fn: ((appId: string) => void) | null) {
  appOpener = fn ?? ((appId) => HatchRuntime.openApp(appId, null, null));
}
/** Opens one of the owner's Hatch apps the way a new app opens (the bar's "open gym"). */
export function openAppNow(appId: string) {
  appOpener(appId);
}

function updateTurn(requestId: string, patch: Partial<Turn> | ((t: Turn) => Partial<Turn>)) {
  let changed = false;
  const turns = state.turns.map((t) => {
    if (t.requestId !== requestId) return t;
    changed = true;
    return { ...t, ...(typeof patch === 'function' ? patch(t) : patch), t: Date.now() };
  });
  if (changed) set({ turns });
}

/** A change to this app is running, waiting in line or waiting for an answer, here or in another window. */
export const changing = (appId: string) => state.turns.some((t) => (t.appId ?? t.from) === appId && (t.phase === 'working' || t.phase === 'choosing' || t.phase === 'needs')) || state.appStatus.some((e) => e.appId === appId && e.state !== 'ready');

export function getState() {
  return state;
}

export function subscribe(l: Listener) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Raw hatchd messages (sheet, history, login screens). */
export function onMessage(l: MsgListener) {
  msgListeners.add(l);
  return () => {
    msgListeners.delete(l);
  };
}

export function send(msg: object) {
  // Only after hatchd accepted our hello: before that it drops every message
  // (and closes with 4001 on a token mismatch), so queue until 'hello' flushes.
  // A sign-in tap was lost this way on the owner's phone (2026-12-06).
  if (ws && ws.readyState === 1 && state.connected) ws.send(JSON.stringify(msg));
  else {
    queue.push(msg);
    connect();
  }
}

/** Asked here, but the engine has not been reached yet: it goes out as soon as it answers. */
export const unsent = (requestId: string) => queue.some((q: any) => q?.requestId === requestId);

/** A request that waits for the engine's first setup on this phone (the download): the bar says so. */
export function gettingReady(requestId: string) {
  if (state.connected || !unsent(requestId)) return false;
  try {
    const s = hatchEngine.status();
    return s.engine === 'v2' && (s.phase === 'downloading' || s.phase === 'preparing');
  } catch {
    return false;
  }
}

/**
 * The first sign of a request (the bar or its text field was touched): hatchd starts
 * Claude for it now. Never queued: without hatchd the request itself starts everything.
 */
export function warm(appId: string | null, chat = false) {
  if (ws && ws.readyState === 1 && state.connected && !(appId && isAndroidApp(appId))) ws.send(JSON.stringify({ type: 'warm', appId, ...(chat ? { chat } : null) }));
}

let lastBoot: string | null = null;

/**
 * After hatchd restarts, a turn this bar still shows as working is over:
 * hatchd's `ended` says whether it had landed (Done, with Undo) or was thrown
 * away ("Stopped. Your app is as it was."); one hatchd never started (still
 * queued here, or lost in the restart) stops the same way. Only on a new
 * hatchd (boot changed): a plain reconnect keeps every turn.
 */
function endCutOffTurns(m: { boot?: string; turns?: { requestId: string }[]; ended?: { requestId: string; appId: string; commit: string | null; removed?: boolean }[] }) {
  const boot = typeof m.boot === 'string' ? m.boot : null;
  const restarted = boot !== null && lastBoot !== null && boot !== lastBoot;
  if (boot) lastBoot = boot;
  if (!restarted) return;
  const running = new Set((m.turns ?? []).map((t) => t.requestId));
  const ended = new Map((m.ended ?? []).map((e) => [e.requestId, e]));
  const waiting = new Set(queue.map((q: any) => q?.requestId).filter(Boolean));
  for (const t of state.turns) {
    if ((t.phase !== 'working' && t.phase !== 'choosing') || t.kind === 'action' || running.has(t.requestId) || waiting.has(t.requestId)) continue;
    // A change to an Android app this window runs: it goes on here and is claimed again (runtime/androidTurn.ts).
    if (isAndroidApp(t.appId) && !t.remote) continue;
    const e = ended.get(t.requestId);
    if (e?.commit) {
      updateTurn(t.requestId, { phase: 'done', fixing: false, commit: e.commit, appId: e.appId ?? t.appId });
      continue;
    }
    if (e?.removed && e.appId) {
      try {
        HatchRuntime.closeApp(e.appId);
      } catch {}
    }
    updateTurn(t.requestId, { phase: 'done', fixing: false, status: STOPPED_KEPT, doneText: STOPPED_KEPT, commit: null, stopped: true });
  }
}

function handle(m: any) {
  msgListeners.forEach((l) => {
    try {
      l(m);
    } catch {}
  });
  const id = m.requestId as string | undefined;
  switch (m.type) {
    case 'startup':
      return set({ startup: m.step ?? null });
    case 'hello':
      failures = 0;
      set({ connected: true, down: false, loggedIn: m.loggedIn ?? state.loggedIn, startup: m.startup ?? null });
      // Turns already running (this window opened mid-turn, e.g. a new app's first look).
      if (Array.isArray(m.turns)) m.turns.forEach(adopt);
      // hatchd restarted (Hatch updated, the engine was killed) while this bar waited.
      endCutOffTurns(m);
      if (Array.isArray(m.appStatus)) set({ appStatus: m.appStatus });
      if (m.updateFix && Array.isArray(m.updateFix.items)) set({ updateFix: pickUpdateFix(m.updateFix) });
      // After a Hatch update the old hatchd keeps running (start.sh only syncs
      // the new files when it starts). Copy the files, then restart it once.
      if (m.version !== HATCHD_VERSION && !upgradeTried) {
        upgradeTried = true;
        HatchRuntime.installEngineFiles()
          .catch(() => 0)
          .then(() => startEngine(true));
      }
      // Tell hatchd which apps are on screen (watch mode survives reconnects).
      for (const a of openApps.keys()) ws?.send(JSON.stringify({ type: 'open', appId: a }));
      for (const a of visibleNow) ws?.send(JSON.stringify({ type: 'visible', appId: a, visible: true }));
      while (queue.length) ws?.send(JSON.stringify(queue.shift()));
      return;
    case 'pong':
      lastPong = Date.now();
      return;
    case 'appStatus':
      if (Array.isArray(m.items)) set({ appStatus: m.items });
      return;
    case 'updateFix':
      if (Array.isArray(m.items)) set({ updateFix: pickUpdateFix(m) });
      return;
    case 'selfTest':
      // hatchd asks for an off-screen test run of an app (SPEC 4.4).
      runSelfTest(m);
      return;
    case 'started':
      if (id && !state.turns.some((t) => t.requestId === id)) return adopt(m);
      return id && updateTurn(id, { appId: m.appId, isNew: !!m.isNew, name: m.name, status: m.summary, phase: 'working', choose: null, style: m.style === 'chat' || m.style === 'dispatch' ? m.style : null });
    case 'style':
      // The turn started changing files: it shows as a dispatch from now on.
      return id && (m.style === 'chat' || m.style === 'dispatch') && updateTurn(id, { style: m.style });
    case 'tool':
      // Text before a tool is working talk; the reply is what comes after the last tool (as in hatchd).
      return id && updateTurn(id, (t) => ({ status: m.summary || t.status, kicks: t.kicks + (m.step ? 1 : 0), steps: m.steps ?? t.steps, answer: '' }));
    case 'fixing':
      // INTERACTION 4.12: Hatch is fixing it by itself, so calm Working, no red, no haptic.
      return id && updateTurn(id, { phase: 'working', fixing: true, status: STATUS_FIXING });
    case 'text':
      // The "SUMMARY: ..." line is for the history card, not the reply (SPEC 4.4).
      return id && updateTurn(id, (t) => {
        const delta = String(m.delta ?? '').replace(/^\s*(SUMMARY|REMOVE APP|OPEN APP):.*$/gim, '').trim();
        return delta ? { answer: t.answer ? `${t.answer}\n${delta}` : delta } : {};
      });
    case 'appCreated':
      // The placeholder app.json is written: home shows the icon (and the drop flies to it).
      return id && updateTurn(id, { appId: m.appId, isNew: true, name: m.name ?? null });
    case 'appReady':
      // A new app opens as soon as it has app.json and a first bundle (SPEC 4.2).
      if (id) updateTurn(id, (t) => (t.isNew ? { firstLook: true, status: STATUS_FIRST_LOOK } : {}));
      // Only while a window of this instance (home, or the app that asked) is in front: opened
      // with the owner in another app, the window starts behind it, unseen (build 108).
      if (id && visibleNow.size > 0 && state.turns.some((t) => t.requestId === id && t.from === null)) appOpener(m.appId);
      return;
    case 'done':
      if (!id) return;
      if (m.stopped && m.removed && m.appId) {
        // Stopped before a new app ever worked: hatchd removed it.
        try {
          HatchRuntime.closeApp(m.appId);
        } catch {}
      }
      closeApps(m.closeApps);
      if (m.stopped) return updateTurn(id, { phase: 'done', status: STOPPED_KEPT, doneText: STOPPED_KEPT, commit: null, stopped: true });
      // Apps the turn removed: their windows close. The turn's own app keeps its window until Undo's time is up (HatchBar).
      if (Array.isArray(m.removedApps)) {
        for (const gone of m.removedApps) {
          if (gone === m.appId) continue;
          try {
            HatchRuntime.closeApp(String(gone));
          } catch {}
        }
      }
      // The agent opened an app (hatchd: an `OPEN APP:` line): the window that asked opens it, while it is in front.
      const opened = typeof m.openApp === 'string' && visibleNow.size > 0 && state.turns.some((t) => t.requestId === id && !t.remote) ? m.openApp : null;
      if (opened) appOpener(opened);
      // `line`: hatchd's own Done line (a rule made or changed, SPEC 6.9), shown as is.
      // A rule's Undo restores the app that owns it, which can differ from the one it was said in.
      return updateTurn(id, (t) => ({
        phase: 'done',
        ...(m.rule ? { rule: true, ...(m.appId ? { appId: String(m.appId) } : {}) } : {}),
        // Only the look changed: Undo is the theme's.
        ...(m.appId === 'theme' ? { appId: 'theme' } : {}),
        ...(m.style === 'chat' || m.style === 'dispatch' ? { style: m.style } : {}),
        // A chat is only an answer: never a change with Undo, whatever commit came with it (build 222).
        commit: m.style === 'chat' ? null : m.commit ?? null,
        name: m.name ?? t.name,
        answer: m.answer || '',
        doneText: m.line || (t.fixing && t.kind === 'fix' ? DONE_FIXED : t.doneText),
        ...(Array.isArray(m.removedApps) && m.removedApps.length ? { removedApps: m.removedApps.map(String) } : {}),
        ...(opened ? { openedApp: opened } : {}),
        ...(Array.isArray(m.allow) && m.allow.length ? { allow: m.allow as AllowItem[] } : {}),
      }));
    case 'error':
      // A new app that never worked is removed by hatchd; close its window too.
      closeApps(m.closeApps);
      if (m.removed && m.appId) {
        try {
          HatchRuntime.closeApp(m.appId);
        } catch {}
      }
      return id && updateTurn(id, { phase: 'error', fixing: false, error: m.message || 'That didn’t work.', why: m.why === 'checks' || m.why === 'reach' ? m.why : null });
    case 'needs':
      if (m.kind === 'login') set({ loggedIn: false });
      return id && updateTurn(id, { phase: 'needs', needs: { kind: m.kind, resetsAt: m.detail?.resetsAt ?? null } });
    case 'choose':
      return id && updateTurn(id, { phase: 'choosing', choose: { ask: m.ask, question: m.question, options: m.options } });
    case 'chosen':
      // Answered (in any window), timed out, or stopped.
      return id && updateTurn(id, (t) => (t.choose?.ask === m.ask ? { phase: 'working', choose: null } : {}));
    case 'action':
      // "add a glass": hatchd matched an app's action; run it here, without opening the app (SPEC 6.8).
      if (!id || !state.turns.some((t) => t.requestId === id)) return;
      updateTurn(id, { appId: m.appId, name: m.name ?? null, kind: 'action', phase: 'working', status: m.status || STATUS_START, choose: null });
      runActionTurn(id, m);
      return;
    case 'runAction':
      if (m.requestId && m.appId && m.action) runActionHeadless(m);
      return;
    case 'login':
      if (m.stage === 'url') set({ login: { stage: 'url', url: m.url } });
      else if (m.stage === 'done') set({ login: { stage: 'done', url: null }, loggedIn: true });
      else if (m.stage === 'failed') set({ login: { stage: 'failed', url: null } });
      return;
    case 'restored':
      // Undo and Go back: Done with Undo of the restore itself (its commit's parent is where we were).
      return id && updateTurn(id, { phase: 'done', commit: m.commit ?? null, appId: m.appId ?? null });
  }
}

async function runSelfTest(m: { testId: string; appId: string; dir: string; taps: number; timeoutMs?: number }) {
  let report: unknown;
  try {
    report = JSON.parse(await HatchRuntime.selfTest(m.appId, { dir: m.dir, taps: m.taps, timeoutMs: m.timeoutMs }));
  } catch (e) {
    report = { ok: false, error: String((e as Error)?.message ?? e) };
  }
  send({ type: 'selfTestResult', testId: m.testId, report });
}

/**
 * Starts (restart: restarts) hatchd in the engine in use: the v2 engine inside
 * Hatch (hatchEngine), or Termux through RUN_COMMAND when Hatch fell back to it.
 */
function startEngine(restart: boolean) {
  try {
    if (hatchEngine.status().engine === 'v2') {
      if (restart) restartV2();
      else hatchEngine.start();
      return;
    }
    if (HatchRuntime.termuxStatus().permission) HatchRuntime.startHatchd(restart);
  } catch {}
}

/** The v2 engine is still downloading or starting: not "down", just not there yet. */
function v2Busy() {
  try {
    const s = hatchEngine.status();
    return s.engine === 'v2' && s.phase !== 'ready' && s.phase !== 'failed';
  } catch {
    return false;
  }
}

let engineStarted = false;
/** Last time the token was handed to hatchd after an auth close (4001). */
let tokenHandedAt = 0;
const TOKEN_HANDOVER_EVERY = 10_000;

/**
 * Connect now: forget earlier failures and the backoff, clear "down". Used when
 * Hatch comes to the foreground (engine setup ends by bringing Hatch back) and
 * when the engine reports ready.
 */
export function connectNow() {
  failures = 0;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (state.down) set({ down: false });
  if (wanted && (!ws || ws.readyState > 1)) connect();
}

/**
 * hatchd closed the socket with 4001: it does not have Hatch's token (setup.sh
 * starts it without one, or another hatchd holds the port). Hand the token over
 * at once, not under the once-a-minute restart throttle, but at most every 10 s.
 * Termux: start.sh --token stores it and restarts hatchd. v2: restart our hatchd,
 * which reads the token from Hatch's private storage (and asks a Termux hatchd
 * holding the port to stop). Returns true when it handed the token over.
 */
function handOverToken(): boolean {
  if (Date.now() - tokenHandedAt < TOKEN_HANDOVER_EVERY) return false;
  tokenHandedAt = Date.now();
  restartedAt = Date.now();
  startEngine(true);
  return true;
}

export function connect() {
  wanted = true;
  if (!engineStarted) {
    engineStarted = true;
    // Hatch starts its engine at launch; when it reports ready, connect at once.
    let was = hatchEngine.status().engine;
    hatchEngine.onStatus((s) => {
      // The built-in engine was tried again and gave up: Termux's was stopped for it.
      if (was === 'v2' && s.engine === 'termux') startEngine(false);
      was = s.engine;
      if (s.phase === 'ready') connectNow();
    });
    try {
      AppState.addEventListener('change', (a) => {
        if (a === 'active') connectNow();
      });
    } catch {}
    startEngine(false);
    // On Termux: the native side looks whether to try the built-in engine again (EngineRetry.kt).
    if (was === 'termux') void hatchEngine.start().catch(() => {});
  }
  if (ws && (ws.readyState === 0 || ws.readyState === 1)) return;
  if (reconnectTimer) return;
  let token: string;
  try {
    token = HatchRuntime.engineToken();
  } catch {
    // No storage access yet; try again later.
    scheduleReconnect();
    return;
  }
  const sock = new WebSocket(URL);
  ws = sock;
  // caps: this window can run self-tests for hatchd (SPEC 4.4, native SelfTest.kt).
  sock.onopen = () => sock.send(JSON.stringify({ type: 'hello', token, caps: { selfTest: typeof (HatchRuntime as any).selfTest === 'function' } }));
  sock.onmessage = (e) => {
    try {
      handle(JSON.parse(String(e.data)));
    } catch {}
  };
  sock.onclose = (e) => {
    if (ws === sock) ws = null;
    if (state.connected) set({ connected: false });
    if (e?.code === 4001 && handOverToken()) {
      // hatchd restarts with the token: try again shortly, without counting a failure.
      if (!reconnectTimer && wanted) {
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          connect();
        }, 1500);
      }
      return;
    }
    failures++;
    // After a few failed tries, start hatchd again (silently, at most once a minute).
    if (failures >= 2 && Date.now() - restartedAt > 60_000) {
      restartedAt = Date.now();
      startEngine(false);
    }
    if (failures >= 4 && !state.down && !v2Busy()) set({ down: true });
    scheduleReconnect();
  };
  sock.onerror = () => {};
  if (!pingTimer) {
    pingTimer = setInterval(() => {
      if (!ws || ws.readyState !== 1) return;
      const sentAt = Date.now();
      ws.send(JSON.stringify({ type: 'ping' }));
      setTimeout(() => {
        // No answer: treat the socket as dead so the restart path runs.
        if (lastPong < sentAt && ws && ws.readyState === 1) ws.close();
      }, PONG_WITHIN);
    }, PING_EVERY);
  }
}

function scheduleReconnect() {
  if (!wanted || reconnectTimer) return;
  const delay = Math.min(10_000, 500 * 2 ** Math.min(failures, 5));
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, delay);
}

/** Restart hatchd now (bar.needs.engineDown tap). */
export function restartEngine() {
  restartedAt = Date.now();
  startEngine(true);
  failures = 0;
  set({ down: false });
  setTimeout(connect, 1500);
}

let seq = 0;
function newRequestId() {
  seq += 1;
  return `${Date.now().toString(36)}-${seq}-${Math.random().toString(36).slice(2, 8)}`;
}

function localTurn(requestId: string, text: string, from: string | null): Turn {
  return {
    requestId,
    text,
    appId: from,
    from,
    isNew: false,
    name: null,
    phase: 'working',
    status: STATUS_START,
    kicks: 0,
    answer: '',
    commit: null,
    error: null,
    needs: null,
    choose: null,
    steps: [],
    fixing: false,
    kind: 'ask',
    undoable: false,
    reverse: false,
    doneText: null,
    remote: false,
    firstLook: false,
    stopped: false,
    style: null,
    t: Date.now(),
  };
}

function addTurn(turn: Turn) {
  set({ turns: [...state.turns.filter((t) => t.requestId !== turn.requestId).slice(-19), turn] });
}

/** Remove in an app's history: a turn on `appId` that takes out what `commit` added. `text` is what the person sees. */
export function takeOut(appId: string, text: string, commit: string, from: string | null): string {
  const requestId = newRequestId();
  addTurn({ ...localTurn(requestId, text, from), appId, takeOut: commit });
  send({ type: 'prompt', appId, text, requestId, pick: 'app', takeOut: commit });
  return requestId;
}

/** Said in an app's place: a change to that app, shown by the bar of the window it was said in. */
export function change(appId: string, text: string, from: string | null, picture?: string): string {
  const requestId = newRequestId();
  addTurn({ ...localTurn(requestId, text, from), appId, toApp: true, picture });
  send({ type: 'prompt', appId, text, requestId, pick: 'app', picture });
  return requestId;
}

/** Takes an app away, said in the bar with Undo, which puts it back as it was. False: hatchd did not do it, and nothing happened. */
export async function removeWithUndo(appId: string, name: string, doneText: string, from: string | null): Promise<boolean> {
  const r = await removeApp(appId).catch(() => null);
  if (!r?.ok) return false;
  dismissStatus(appId);
  addTurn({ ...localTurn(newRequestId(), '', from), appId, name, phase: 'done', status: '', style: 'dispatch', commit: r.commit, doneText, removedApps: [appId] });
  return true;
}

/** How this phone shows an old icon: round, as a lens, or as it was drawn. False when it could not. */
export async function iconLook(appId: string, look: 'lens' | 'own'): Promise<boolean> {
  return !!(await request<{ ok: boolean }>({ type: 'iconLook', appId, look }, (m) => m.type === 'iconLook' && m.appId === appId))?.ok;
}

/**
 * A reply typed in the conversation sheet: always a chat turn in `appId`
 * ("home" for home conversations). `from` is the window whose bar shows it.
 */
export function askChat(appId: string, text: string, from: string | null, sid?: string | null, picture?: string): string {
  const requestId = newRequestId();
  addTurn({ ...localTurn(requestId, text, from), appId, style: 'chat', reply: true, sid: sid ?? null, picture });
  // sid: a reply in an earlier conversation continues that conversation's Claude session.
  send({ type: 'prompt', appId, text, requestId, style: 'chat', ...(sid ? { sid } : null), picture });
  return requestId;
}

/** Sends a request from the bar. `from` is the app on screen, or null on home. */
export function ask(text: string, from: string | null, pick?: 'new', target?: PointTarget | null, picture?: string): string {
  const requestId = newRequestId();
  addTurn({ ...localTurn(requestId, text, from), picture });
  send({ type: 'prompt', appId: from, text, pick, requestId, target: target ?? undefined, picture });
  return requestId;
}

/** Something said before Claude could take it (onboarding/wishKeeper.ts), under the id it was kept with. */
export function askKept(requestId: string, text: string, isNew: boolean) {
  if (!state.turns.some((t) => t.requestId === requestId)) addTurn(localTurn(requestId, text, null));
  send({ type: 'prompt', appId: null, text, pick: isNew ? 'new' : undefined, requestId });
}

/** The person's answer to a question a running turn asked (Turn.choose). */
export function answer(turn: Turn, pick: string) {
  // An Android change's question goes back to the window running it.
  if (isAndroidApp(turn.appId)) {
    updateTurn(turn.requestId, { phase: 'working', choose: null });
    send({ type: 'androidTurn', op: 'choice', requestId: turn.requestId, pick });
  } else if (turn.choose) send({ type: 'answer', requestId: turn.requestId, ask: turn.choose.ask, pick });
}

/**
 * The same request again (Try again after a failure, or after signing in): a reply in a
 * conversation goes back to that conversation, a request from the bar goes as it was asked.
 * The failed turn leaves the bar.
 */
export function retryTurn(turn: Turn): string {
  dismiss(turn.requestId);
  if (isAndroidApp(turn.appId) && androidHandlers) return androidHandlers.retry(turn) ?? turn.requestId;
  if (turn.takeOut && turn.appId) return takeOut(turn.appId, turn.text, turn.takeOut, turn.from);
  if (turn.toApp && turn.appId) return change(turn.appId, turn.text, turn.from, turn.picture);
  if (turn.reply && turn.appId) return askChat(turn.appId, turn.text, turn.from, turn.sid ?? null, turn.picture);
  return ask(turn.text, turn.from, undefined, null, turn.picture);
}

/** The crash screen's "Fix it": one turn in the app's session with the error. */
export function fixApp(appId: string, error: string): string {
  const requestId = newRequestId();
  addTurn({ ...localTurn(requestId, 'Fix it', appId), status: 'Fixing it…', kind: 'fix', fixing: true }); // crash.fix, bar.error.fixing
  send({ type: 'fix', appId, error: error.slice(0, 4000), requestId });
  return requestId;
}

/** "Go back to here": the app (or "theme") as it was at `commit`. */
export function restoreTo(appId: string, commit: string, opts?: { from?: string | null; doneText?: string; kind?: 'goBack' | 'undo' }): string {
  const requestId = newRequestId();
  const kind = opts?.kind ?? 'goBack';
  // Shown by the bar of the window it was asked from (the app itself, or home for theme and History).
  const from = opts && 'from' in opts ? opts.from ?? null : appId;
  addTurn({
    ...localTurn(requestId, '', from),
    appId,
    kind,
    reverse: true,
    status: kind === 'undo' ? STATUS_UNDOING : STATUS_GOING_BACK,
    doneText: opts?.doneText ?? null,
  });
  send({ type: 'restore', appId, commit, requestId });
  return requestId;
}

/** An Undo or Go back of this app is running, or just ended: its new version is an older one. */
export function goingBack(appId: string): boolean {
  return state.turns.some((t) => t.appId === appId && t.reverse && Date.now() - t.t < 20_000);
}

/** Sends `msg` and resolves with the next reply matching `match` (null after `ms`). */
export function request<T = any>(msg: object, match: (m: any) => boolean, ms = 8000): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      off();
      resolve(null);
    }, ms);
    const off = onMessage((m) => {
      if (!match(m)) return;
      clearTimeout(timer);
      off();
      resolve(m as T);
    });
    send(msg);
  });
}

export async function editApkCopy(id: string, text: string, buildError?: string, turn?: string) {
  const requestId = `${id}:${buildError ? 'repair' : 'edit'}`;
  const result = await request<{ answer?: string; changed?: boolean; error?: string }>(
    { type: 'editApkCopy', id, text, requestId, buildError, turn },
    (m) => m.type === 'apkCopyEdited' && m.requestId === requestId,
    210_000,
  );
  if (!result) throw new Error('Hatch didn’t hear back from Claude. Try again.');
  if (result.error) throw new Error(result.error);
  return { answer: result.answer ?? '', changed: result.changed === true };
}

/**
 * One app's chat. window: the turns between start and end. sid: one conversation by its
 * session, or "current" for the app's conversation now (the window is the fallback for an
 * app whose chat is older than sessions).
 */
export async function chat(appId: string, window?: { start: number; end: number }, sid?: string | null): Promise<ChatItem[] | null> {
  const msg = { type: 'chat', appId, ...(window ? { start: window.start, end: window.end } : null), ...(sid ? { sid } : null) };
  // The engine echoes start/end and sid: match on them so two windows for one app never cross.
  const r = await request<{ turns?: ChatItem[] }>(msg, (m) => m.type === 'chat' && m.appId === appId && (m.sid ?? null) === (sid ?? null) && (window ? m.start === window.start && m.end === window.end : m.start === undefined));
  return r ? r.turns ?? [] : null;
}

/** Conversations of the last 7 days, newest first; with appId, every conversation of that one app. */
/** all: every conversation the phone keeps (home's Older conversations), not only the last week. */
export async function conversations(appId?: string | null, all = false): Promise<ConversationItem[] | null> {
  const r = await request<{ items?: ConversationItem[] }>(
    { type: 'conversations', ...(appId ? { appId } : null), ...(all ? { all: true } : null) },
    (m) => m.type === 'conversations' && (m.appId ?? null) === (appId ?? null) && !!m.all === all
  );
  return r ? r.items ?? [] : null;
}

export async function history(appId: string): Promise<HistoryItem[] | null> {
  const r = await request<{ items: HistoryItem[] }>({ type: 'history', appId }, (m) => m.type === 'history' && m.appId === appId);
  return r ? r.items : null;
}

/** A Hatch update that could not be merged with the owner's changes yet (hatchd defaults.mjs). */
/** `reason`: what stopped the last try (the check's own words). */
export type WaitingUpdate = { version: string; conflicts: string[]; reason?: string };

/** Changes plus the update waiting for Try again, if any. */
export async function historyFull(appId: string): Promise<{ items: HistoryItem[]; waiting: WaitingUpdate | null } | null> {
  const r = await request<{ items: HistoryItem[]; waiting?: WaitingUpdate | null }>({ type: 'history', appId }, (m) => m.type === 'history' && m.appId === appId);
  return r ? { items: r.items, waiting: r.waiting ?? null } : null;
}

/** Try again on a waiting Hatch update; hatchd answers with defaultRetried (broadcast). */
export function retryDefault(appId: string) {
  send({ type: 'retryDefault', appId });
}

export async function recent(): Promise<RecentItem[] | null> {
  return (await recentAndRemoved())?.items ?? null;
}

/** Recently made, and removed apps that can come back ("Bring back"). */
export async function recentAndRemoved(): Promise<{ items: RecentItem[]; removed: RemovedItem[] } | null> {
  const r = await request<{ items: RecentItem[]; removed?: RemovedItem[] }>({ type: 'recent' }, (m) => m.type === 'recent');
  return r ? { items: r.items, removed: Array.isArray(r.removed) ? r.removed : [] } : null;
}

/**
 * Remove from home, through hatchd: a commit, so Bring back can undo it.
 * Null when hatchd did not answer (the caller removes it natively instead).
 */
export async function removeApp(appId: string): Promise<{ ok: boolean; commit: string | null } | null> {
  if (!state.connected) return null;
  const requestId = newRequestId();
  return request<{ ok: boolean; commit: string | null }>({ type: 'removeApp', appId, requestId }, (m) => m.type === 'removeApp' && m.requestId === requestId, 15000);
}

/**
 * An app's lifetime (hatch.app.expire): at `at` (ms) hatchd puts it away like
 * Remove from home; null keeps it. Rejects with hatchd's reason.
 */
export async function setExpiry(appId: string, at: number | null): Promise<string | null> {
  if (!state.connected) throw new Error('the Hatch engine is not running');
  const requestId = newRequestId();
  const r = await request<{ ok: boolean; expires?: string | null; error?: string }>({ type: 'setExpiry', appId, at, requestId }, (m) => m.type === 'setExpiry' && m.requestId === requestId, 15000);
  if (!r?.ok) throw new Error(r?.error || 'could not set the expiry');
  return r.expires ?? null;
}

/** What Hatch learns from this app (SPEC 4.4): the digest the improve prompt would carry. */
export type Learns = { lines: string[]; enabled: boolean };

export async function learns(appId: string): Promise<Learns | null> {
  return request<Learns>({ type: 'learns', appId }, (m) => m.type === 'learns' && m.appId === appId);
}

export async function learnsClear(appId: string): Promise<Learns | null> {
  return request<Learns>({ type: 'learnsClear', appId }, (m) => m.type === 'learns' && m.appId === appId);
}

/** "Let Hatch improve this app". Off also stops recording usage for it. */
export async function improveSet(appId: string, enabled: boolean): Promise<Learns | null> {
  return request<Learns>({ type: 'improveSet', appId, enabled }, (m) => m.type === 'learns' && m.appId === appId);
}

export type ImproveSettings = { nightly: boolean; autoApply: boolean };

/** "Improve my apps overnight" (global). With no patch, reads it. */
export async function improveSettings(patch?: Partial<ImproveSettings>): Promise<ImproveSettings | null> {
  return request<ImproveSettings>({ type: 'improveSettings', patch }, (m) => m.type === 'improveSettings');
}

/** A rule as hatchd lists it (SPEC 6.9; id is "<app>/<id>"). Switches are native: hatch.automations.setEnabled. */
export type AutomationItem = { id: string; name: string; on: boolean; when: string; trigger: string; app: string };

export async function automations(): Promise<AutomationItem[] | null> {
  const r = await request<{ items: AutomationItem[] }>({ type: 'automations' }, (m) => m.type === 'automations');
  return r ? r.items : null;
}

export async function newConversation(appId: string): Promise<boolean> {
  const r = await request<{ ok: boolean }>({ type: 'newConversation', appId }, (m) => m.type === 'newConversation' && m.appId === appId);
  return !!r?.ok;
}

/** Forget everything Claude learned in one app (hatchd Engine.forgetApp). busy: a turn runs in it. */
export async function forgetApp(appId: string): Promise<{ ok: boolean; busy?: boolean }> {
  const r = await request<{ ok: boolean; busy?: boolean }>({ type: 'forgetApp', appId }, (m) => m.type === 'forgetApp' && m.appId === appId);
  return { ok: !!r?.ok, busy: !!r?.busy };
}

export function cancel(requestId: string) {
  send({ type: 'cancel', requestId });
}

// ---- changes to ordinary Android apps (hatchd androidTurns.mjs) ------------
// The window that asked runs the job (runtime/androidTurn.ts) and reports each
// step; hatchd turns them into the same messages as any turn, so the bar,
// the sheet, Stop, Done, the away line and the icon ring work as for Hatch apps.

export const ANDROID_PREFIX = 'android:';
export const androidAppId = (pkg: string) => `${ANDROID_PREFIX}${pkg}`;
export const isAndroidApp = (appId: string | null | undefined): appId is string => typeof appId === 'string' && appId.startsWith(ANDROID_PREFIX);
export const androidPackage = (appId: string) => appId.slice(ANDROID_PREFIX.length);

type AndroidHandlers = {
  /** Try again: the same request again. */
  retry(turn: Pick<Turn, 'appId' | 'name' | 'text' | 'from'>): string | null;
  /** Undo: put back the version before this change. Null when there is none. */
  undo(turn: Turn, doneText?: string): string | null;
};
let androidHandlers: AndroidHandlers | null = null;
/** Installed by the window that can run Android app changes (home). */
export function setAndroidHandlers(h: AndroidHandlers | null) {
  androidHandlers = h;
}
/**
 * Try again from a failed first copy's line (no copy to open): the words asked last time,
 * as a new turn shown on home's bar. Null when this window can't run it.
 */
export function retryAndroidApp(appId: string, name: string, text: string): string | null {
  if (!isAndroidApp(appId) || !androidHandlers || !text.trim()) return null;
  dismissStatus(appId);
  return androidHandlers.retry({ appId, name, text, from: null });
}

export function canUndoAndroid(): boolean {
  return androidHandlers !== null;
}

/** A change to an Android app starts: the bar of `from` (null: home) shows it like any turn. */
export function startAndroidTurn(pkg: string, name: string, text: string, from: string | null, summary: string, opts?: { reverse?: boolean; doneText?: string }): string {
  const requestId = newRequestId();
  addTurn({ ...localTurn(requestId, text, from), appId: androidAppId(pkg), name, status: summary, ...(opts?.reverse ? { kind: 'undo' as const, reverse: true, doneText: opts.doneText ?? null } : null) });
  send({ type: 'androidTurn', op: 'start', requestId, pkg, name, text, summary, undo: opts?.reverse });
  return requestId;
}

/** Re-sent after a reconnect, so hatchd knows this window still runs it. */
export function reclaimAndroidTurn(requestId: string, pkg: string, name: string, text: string, summary: string) {
  send({ type: 'androidTurn', op: 'start', requestId, pkg, name, text, summary });
}

export function androidStep(requestId: string, summary: string, detached = false) {
  send({ type: 'androidTurn', op: 'step', requestId, summary, ...(detached ? { detached: true } : null) });
}

export function androidChoose(requestId: string, question: string, options: { pick: string; label: string }[]) {
  send({ type: 'androidTurn', op: 'choose', requestId, question, options });
}

/** code: why it failed, for the journal. retry: a first copy failed (no copy to open); its line offers Try again instead of Open. */
export function androidEnd(requestId: string, end: { pkg?: string; name?: string; text?: string; commit?: string | null; answer?: string; error?: string; code?: string; why?: 'checks' | null; stopped?: boolean; retry?: boolean }) {
  if (end.error) send({ type: 'androidTurn', op: 'error', requestId, pkg: end.pkg, name: end.name, text: end.text, message: end.error, code: end.code, why: end.why ?? null, ...(end.retry ? { retry: true } : null) });
  else send({ type: 'androidTurn', op: 'done', requestId, pkg: end.pkg, name: end.name, text: end.text, commit: end.commit ?? null, answer: end.answer ?? '', stopped: end.stopped === true });
}

/** Undo = restore the app to the commit before this turn's commit. Runs as a reverse turn. */
export function undo(turn: Turn, doneText?: string): string | null {
  if (turn.kind === 'action') return undoAction(turn, doneText);
  if (isAndroidApp(turn.appId)) {
    if (!turn.commit || !androidHandlers) return null;
    dismiss(turn.requestId);
    return androidHandlers.undo(turn, doneText);
  }
  if (!turn.appId || !turn.commit) return null;
  dismiss(turn.requestId);
  return restoreTo(turn.appId, `${turn.commit}^`, { from: turn.remote ? turn.appId : turn.from, kind: 'undo', doneText });
}

/** Undo of an action: the action's own undo, shown as a reverse turn ending in Done. */
function undoAction(turn: Turn, doneText?: string): string | null {
  const u = actionUndos.get(turn.requestId);
  if (!u) return null;
  actionUndos.delete(turn.requestId);
  dismiss(turn.requestId);
  const requestId = newRequestId();
  addTurn({ ...localTurn(requestId, '', turn.from), appId: turn.appId, name: turn.name, kind: 'undo', reverse: true, status: STATUS_UNDOING, doneText: doneText ?? ACTION_UNDONE });
  Promise.resolve()
    .then(u.fn)
    .then(
      () => updateTurn(requestId, { phase: 'done', commit: null }),
      () => updateTurn(requestId, { phase: 'error', error: ERROR_SHORT })
    );
  return requestId;
}

export function dismiss(requestId: string) {
  set({ turns: state.turns.filter((t) => t.requestId !== requestId) });
}

export function startLogin() {
  set({ login: { stage: 'starting', url: null } });
  send({ type: 'login' });
  // Never leave the button doing nothing: no login page within 20 s means failed.
  setTimeout(() => {
    if (state.login.stage === 'starting') set({ login: { stage: 'failed', url: null } });
  }, 20_000);
}

export function sendLoginCode(code: string) {
  send({ type: 'loginCode', code });
}

/** Watch mode on while an app is on screen (ref-counted: an app can be open once per surface). */
export function appOpened(appId: string) {
  openApps.set(appId, (openApps.get(appId) ?? 0) + 1);
  send({ type: 'open', appId });
}

/**
 * This window shows `appId` ("home" for the home screen), or stopped showing it.
 * Showing an app clears its ready or needs line in hatchd; and while any window
 * shows something, hatchd posts no Android notification.
 */
/** This window told hatchd it shows `appId` ("home": the home screen is in front). */
export function isVisible(appId: string): boolean {
  return visibleNow.has(appId);
}

export function appVisible(appId: string, visible: boolean) {
  if (visible === visibleNow.has(appId)) return;
  if (visible) visibleNow.add(appId);
  else visibleNow.delete(appId);
  const live = !!ws && ws.readyState === 1 && state.connected;
  // Not queued while disconnected: hello sends what is on screen then.
  if (live) ws!.send(JSON.stringify({ type: 'visible', appId, visible }));
  if (visible && appId !== 'home') {
    // Opened by any route (icon, drawer, notification, Recents): its ready or needs line goes
    // here at once, and hatchd hears it even if the app is closed again before it reconnects.
    if (state.appStatus.some((e) => e.appId === appId && e.state !== 'working')) {
      set({ appStatus: state.appStatus.filter((e) => e.appId !== appId || e.state === 'working') });
      if (!live) send({ type: 'seen', appId });
    }
  }
  visibleListeners.forEach((l) => l());
}

/** The owner dismissed an app's ready or needs line (a new app that never worked has no icon to open). */
export function dismissStatus(appId: string) {
  set({ appStatus: state.appStatus.filter((e) => e.appId !== appId || e.state === 'working') });
  send({ type: 'seen', appId });
}

export function appClosed(appId: string) {
  const n = (openApps.get(appId) ?? 1) - 1;
  if (n <= 0) {
    openApps.delete(appId);
    send({ type: 'close', appId });
  } else openApps.set(appId, n);
}

/**
 * First render after a (re)load; hatchd auto-fixes once on failure. `seq` is
 * the build number from the bundle's "// hatch-bundle <seq>" first line, so
 * hatchd can ignore a late report about an older build.
 */
/** `held`: the build is ready but waits for a calm moment (runtime/versions.ts), so it was not drawn yet; `waitedMs`: how long it did. */
export function reportRender(appId: string, ok: boolean, error?: string, seq?: number | null, held?: boolean, waitedMs?: number) {
  if (ws && ws.readyState === 1 && state.connected) ws.send(JSON.stringify({ type: 'rendered', appId, ok, error, seq: seq ?? undefined, held, waitedMs }));
}

function pickUpdateFix(m: any): UpdateFix {
  return { version: m.version ?? null, previous: m.previous ?? null, at: Number(m.at) || 0, items: m.items };
}

/** The Getting fixed item for one app, or null. */
export function updateFixOf(appId: string, s: EngineState = state): UpdateFixItem | null {
  return s.updateFix?.items.find((x) => x.appId === appId) ?? null;
}

/**
 * The app's host shows its crash screen (or home its safe mode). Within a day
 * of a Hatch update hatchd starts one fix for it (afterUpdate.mjs); otherwise
 * it does nothing. Queued until hatchd answers, so a crash at start counts.
 */
export function reportCrash(appId: string, error: string, seq?: number | null) {
  send({ type: 'appCrashed', appId, error: String(error).slice(0, 4000), seq: seq ?? undefined });
}

/** Getting fixed: "Try again", one more fix turn. */
export function retryUpdateFix(appId: string) {
  send({ type: 'retryUpdateFix', appId });
}

/** Getting fixed: "Go back to before the update". Resolves true when it went back. */
export async function undoUpdate(appId: string): Promise<boolean> {
  const requestId = newRequestId();
  const r = await request<{ type: string }>({ type: 'undoUpdate', appId, requestId }, (m) => m.requestId === requestId && (m.type === 'restored' || m.type === 'error'), 90_000);
  return r?.type === 'restored';
}

/** For the updater: check every app now, as at the first start of a new APK (hatchd checkAfterUpdate). */
export function checkAfterUpdate(): Promise<{ results: { appId: string; ok: boolean; stage?: string; fixing?: boolean }[] } | null> {
  const requestId = newRequestId();
  return request({ type: 'checkAfterUpdate', requestId }, (m) => m.type === 'checkedAfterUpdate' && m.requestId === requestId, 10 * 60_000);
}

/** True while a turn is running for this app (the sheet's live view, the crash screen). */
export function runningTurn(appId: string): Turn | null {
  return state.turns.find((t) => t.appId === appId && t.phase === 'working') ?? null;
}

if (process.env.EXPO_PUBLIC_HATCH_TEST === '1') {
  const { watchTestState } = require('./testState') as typeof import('./testState');
  const launcher = (require('../../../modules/hatch-launcher') as typeof import('../../../modules/hatch-launcher')).default;
  watchTestState(
    () => launcher?.testState?.() ?? '',
    (text) => ({ ...localTurn(newRequestId(), text, null), t: Date.now() }),
    (patch) => {
      // What is said stands once and then goes its way (Done, Undo, gone); being signed in or not stays.
      const { turns = [], appStatus = [], ...stays } = patch ?? {};
      shown = patch ? stays : null;
      set({ turns, appStatus });
      // Back to the phone's own: what the engine says next fills it in.
      if (!patch) ws?.close();
    }
  );
}

/** Turns a knob of theme.json (hatchd theme.mjs), recorded so that it can be undone. False: not done. */
export async function setLook(look: { mode: 'auto' | 'light' | 'dark' }): Promise<boolean> {
  if (!state.connected) return false;
  const requestId = newRequestId();
  return !!(await request<{ ok: boolean }>({ type: 'setLook', look, requestId }, (m) => m.type === 'look' && m.requestId === requestId))?.ok;
}
