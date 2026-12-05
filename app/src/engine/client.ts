// The connection to hatchd (SPEC 4.3) and the turn state every Hatch bar
// reads. One instance per JS runtime: the grid and every mini-app surface
// share it, so a turn started on the grid keeps showing Working inside the
// app it opens.
import HatchRuntime from '../../../modules/hatch-runtime';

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
  error: string | null;
  needs: { kind: 'login' | 'limit'; resetsAt?: number | null } | null;
  choose: { question: string; options: { pick: string; label: string }[] } | null;
  t: number;
};

export type EngineState = {
  connected: boolean;
  loggedIn: boolean | null;
  /** True when the engine never answered and needs setting up or restarting. */
  down: boolean;
  login: { stage: 'idle' | 'starting' | 'url' | 'done' | 'failed'; url: string | null };
  turns: Turn[];
};

type Listener = () => void;
type MsgListener = (m: any) => void;

const URL = 'ws://127.0.0.1:7457';
const PING_EVERY = 10_000;
const PONG_WITHIN = 5_000;

let ws: WebSocket | null = null;
let state: EngineState = { connected: false, loggedIn: null, down: false, login: { stage: 'idle', url: null }, turns: [] };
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

function set(patch: Partial<EngineState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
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
  if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg));
  else {
    queue.push(msg);
    connect();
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
    case 'hello':
      failures = 0;
      set({ connected: true, down: false, loggedIn: m.loggedIn ?? state.loggedIn });
      // Tell hatchd which apps are on screen (watch mode survives reconnects).
      for (const a of openApps.keys()) ws?.send(JSON.stringify({ type: 'open', appId: a }));
      while (queue.length) ws?.send(JSON.stringify(queue.shift()));
      return;
    case 'pong':
      lastPong = Date.now();
      return;
    case 'started':
      return id && updateTurn(id, { appId: m.appId, isNew: !!m.isNew, name: m.name, status: m.summary, phase: 'working', choose: null });
    case 'tool':
      return id && updateTurn(id, (t) => ({ status: m.summary || t.status, kicks: t.kicks + (m.step ? 1 : 0) }));
    case 'text':
      return id && updateTurn(id, (t) => ({ answer: t.answer ? `${t.answer}\n${m.delta}` : m.delta }));
    case 'appReady':
      // A new app opens as soon as it has app.json and a first bundle (SPEC 4.2).
      if (id && state.turns.some((t) => t.requestId === id && t.from === null)) HatchRuntime.openApp(m.appId, null, null);
      return;
    case 'done':
      if (!id) return;
      if (m.stopped) return updateTurn(id, { phase: 'done', status: 'Stopped.', commit: null }); // bar.stopped
      return updateTurn(id, { phase: 'done', commit: m.commit ?? null, name: m.name ?? null, answer: m.answer || '' });
    case 'error':
      return id && updateTurn(id, { phase: 'error', error: m.message || 'That didn’t work.' });
    case 'needs':
      if (m.kind === 'login') set({ loggedIn: false });
      return id && updateTurn(id, { phase: 'needs', needs: { kind: m.kind, resetsAt: m.detail?.resetsAt ?? null } });
    case 'choose':
      return id && updateTurn(id, { phase: 'choosing', choose: { question: m.question, options: m.options } });
    case 'login':
      if (m.stage === 'url') set({ login: { stage: 'url', url: m.url } });
      else if (m.stage === 'done') set({ login: { stage: 'done', url: null }, loggedIn: true });
      else if (m.stage === 'failed') set({ login: { stage: 'failed', url: null } });
      return;
    case 'restored':
      return;
  }
}

export function connect() {
  wanted = true;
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
  sock.onopen = () => sock.send(JSON.stringify({ type: 'hello', token }));
  sock.onmessage = (e) => {
    try {
      handle(JSON.parse(String(e.data)));
    } catch {}
  };
  sock.onclose = () => {
    if (ws === sock) ws = null;
    if (state.connected) set({ connected: false });
    failures++;
    // After a few failed tries, start hatchd through Termux (silently, at most once a minute).
    if (failures >= 2 && Date.now() - restartedAt > 60_000) {
      restartedAt = Date.now();
      try {
        if (HatchRuntime.termuxStatus().permission) HatchRuntime.startHatchd(false);
      } catch {}
    }
    if (failures >= 4 && !state.down) set({ down: true });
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
  try {
    HatchRuntime.startHatchd(true);
  } catch {}
  failures = 0;
  set({ down: false });
  setTimeout(connect, 1500);
}

let seq = 0;
function newRequestId() {
  seq += 1;
  return `${Date.now().toString(36)}-${seq}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Sends a request from the bar. `from` is the app on screen, or null on home. */
export function ask(text: string, from: string | null, pick?: 'new' | 'home', reuseId?: string): string {
  const requestId = reuseId ?? newRequestId();
  const turn: Turn = {
    requestId,
    text,
    appId: from,
    from,
    isNew: false,
    name: null,
    phase: 'working',
    status: from ? 'Getting started…' : 'Getting started…', // bar.status.start
    kicks: 0,
    answer: '',
    commit: null,
    error: null,
    needs: null,
    choose: null,
    t: Date.now(),
  };
  set({ turns: [...state.turns.filter((t) => t.requestId !== requestId).slice(-19), turn] });
  send({ type: 'prompt', appId: from, text, pick, requestId });
  return requestId;
}

export function cancel(requestId: string) {
  send({ type: 'cancel', requestId });
}

/** Undo = restore the app to the commit before this turn's commit. */
export function undo(turn: Turn) {
  if (!turn.appId || !turn.commit) return;
  send({ type: 'restore', appId: turn.appId, commit: `${turn.commit}^`, requestId: newRequestId() });
  dismiss(turn.requestId);
}

export function dismiss(requestId: string) {
  set({ turns: state.turns.filter((t) => t.requestId !== requestId) });
}

export function startLogin() {
  set({ login: { stage: 'starting', url: null } });
  send({ type: 'login' });
}

export function sendLoginCode(code: string) {
  send({ type: 'loginCode', code });
}

/** Watch mode on while an app is on screen (ref-counted: an app can be open once per surface). */
export function appOpened(appId: string) {
  openApps.set(appId, (openApps.get(appId) ?? 0) + 1);
  send({ type: 'open', appId });
}

export function appClosed(appId: string) {
  const n = (openApps.get(appId) ?? 1) - 1;
  if (n <= 0) {
    openApps.delete(appId);
    send({ type: 'close', appId });
  } else openApps.set(appId, n);
}

/** First render after a (re)load; hatchd auto-fixes once on failure. */
export function reportRender(appId: string, ok: boolean, error?: string) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'rendered', appId, ok, error }));
}
