// The hatchd connection's recovery paths (owner report 2026-12-06: after Termux
// setup, hatchd ran with no token and Hatch only connected after a force restart).
import { beforeEach, expect, mock, test } from 'bun:test';

const calls: string[] = [];
let engineKind: 'v2' | 'termux' = 'termux';
let enginePhase = 'ready';
let appStateListener: ((s: string) => void) | null = null;
let statusListener: ((s: any) => void) | null = null;

mock.module('react-native', () => ({
  AppState: { addEventListener: (_: string, fn: (s: string) => void) => ((appStateListener = fn), { remove() {} }) },
}));
mock.module('../../../../modules/hatch-runtime', () => ({
  default: {
    engineToken: () => 'tok',
    termuxStatus: () => ({ permission: true }),
    startHatchd: (restart: boolean) => calls.push(`termux:${restart}`),
    installEngineFiles: async () => 0,
    openApp() {},
    closeApp() {},
  },
}));
mock.module('../hatchEngine', () => ({
  hatchEngine: {
    status: () => ({ engine: engineKind, phase: enginePhase }),
    start: async () => calls.push('v2:start'),
    onStatus: (fn: (s: any) => void) => ((statusListener = fn), () => {}),
  },
  restartV2: () => calls.push('v2:restart'),
}));

// A fake WebSocket: each new socket is kept so the test can open or close it.
const sockets: FakeSocket[] = [];
class FakeSocket {
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) {
    sockets.push(this);
  }
  send(d: string) {
    this.sent.push(d);
  }
  close(code = 1000) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}
(globalThis as any).WebSocket = FakeSocket;

const client = await import('../client');

beforeEach(() => {
  calls.length = 0;
});

test('a 4001 close hands the token to the Termux hatchd at once, at most every 10 s', async () => {
  engineKind = 'termux';
  client.connect();
  // Started on first connect; the native side also looks whether to try the built-in engine again.
  expect(calls).toEqual(['termux:false', 'v2:start']);
  calls.length = 0;
  sockets.at(-1)!.close(4001);
  expect(calls).toEqual(['termux:true']); // start.sh --token: stores it, restarts hatchd
  // Retried after 1.5 s without counting a failure.
  await new Promise((r) => setTimeout(r, 1600));
  expect(client.getState().down).toBe(false);
  sockets.at(-1)!.close(4001);
  expect(calls).toEqual(['termux:true']); // throttled: not again within 10 s
});

test('v2: a 4001 restarts the in-Hatch hatchd', async () => {
  engineKind = 'v2';
  await new Promise((r) => setTimeout(r, 0));
  // Pretend 10 s passed since the last handover.
  const realNow = Date.now;
  Date.now = () => realNow() + 11_000;
  try {
    client.connectNow();
    sockets.at(-1)!.close(4001);
    expect(calls).toContain('v2:restart');
  } finally {
    Date.now = realNow;
  }
});

test('coming to the foreground or the engine turning ready connects at once and clears down', () => {
  const before = sockets.length;
  sockets.at(-1)!.readyState = 3;
  appStateListener!('active');
  expect(sockets.length).toBe(before + 1);
  sockets.at(-1)!.readyState = 3;
  statusListener!({ phase: 'ready' });
  expect(sockets.length).toBe(before + 2);
  expect(client.getState().down).toBe(false);
});

test('the built-in engine tried again and gave up: the Termux hatchd is started at once', () => {
  engineKind = 'v2';
  statusListener!({ engine: 'v2', phase: 'starting' });
  calls.length = 0;
  engineKind = 'termux';
  statusListener!({ engine: 'termux', phase: 'failed' });
  statusListener!({ engine: 'termux', phase: 'failed' });
  expect(calls).toEqual(['termux:false']);
  engineKind = 'v2';
});

test('an action from hatchd runs here: Working, then Done with the result line, Undo, and the result back (SPEC 6.8)', async () => {
  client.connectNow();
  const s = sockets.at(-1)!;
  s.readyState = 1;
  s.onopen?.();
  s.onmessage?.({ data: JSON.stringify({ type: 'hello', ok: true, version: client.HATCHD_VERSION, turns: [] }) });
  let undone = 0;
  const ran: string[] = [];
  client.setActionRunner(async (appId, action, params) => {
    ran.push(`${appId}/${action}/${JSON.stringify(params)}`);
    return { ok: true, text: '6 glasses today', undo: () => void undone++, ms: 3 };
  });
  const id = client.ask('add a glass', null);
  expect(client.getState().turns.find((t) => t.requestId === id)?.phase).toBe('working');
  s.onmessage?.({ data: JSON.stringify({ type: 'action', requestId: id, appId: 'water', name: 'Water', action: 'addGlass', params: { count: 1 }, status: 'Adding a glass…' }) });
  await new Promise((r) => setTimeout(r, 0));
  const t = client.getState().turns.find((x) => x.requestId === id)!;
  expect(ran).toEqual(['water/addGlass/{"count":1}']);
  expect([t.phase, t.kind, t.doneText, t.undoable, t.commit, t.appId]).toEqual(['done', 'action', '6 glasses today', true, null, 'water']);
  const result = s.sent.map((x) => JSON.parse(x)).find((m) => m.type === 'actionResult' && m.requestId === id);
  expect(result).toMatchObject({ ok: true, text: '6 glasses today', appId: 'water', action: 'addGlass' });
  // Undo runs the action's own undo as a reverse turn.
  const u = client.undo(t)!;
  await new Promise((r) => setTimeout(r, 0));
  expect(undone).toBe(1);
  const ut = client.getState().turns.find((x) => x.requestId === u)!;
  expect([ut.phase, ut.reverse, ut.doneText]).toEqual(['done', true, 'Undone']);

  // A failing action shows calm red with the app's name; hatchd's runAction gets a reply with no turn.
  client.setActionRunner(async () => ({ ok: false, error: 'timeout', ms: 5000 }));
  const id2 = client.ask('log a puff', null);
  s.onmessage?.({ data: JSON.stringify({ type: 'action', requestId: id2, appId: 'vaping', name: 'Vaping', action: 'logPuff', params: {} }) });
  await new Promise((r) => setTimeout(r, 0));
  expect(client.getState().turns.find((x) => x.requestId === id2)?.error).toBe('Vaping took too long.');
  const before = client.getState().turns.length;
  s.onmessage?.({ data: JSON.stringify({ type: 'runAction', requestId: 'run-1', appId: 'vaping', action: 'logPuff', params: {} }) });
  await new Promise((r) => setTimeout(r, 0));
  expect(client.getState().turns.length).toBe(before);
  expect(s.sent.map((x) => JSON.parse(x)).find((m) => m.requestId === 'run-1')).toMatchObject({ type: 'actionResult', ok: false, error: 'timeout' });
});

test('app status: hello and appStatus fill it, visibility is told and sent again after a reconnect, dismiss clears', () => {
  client.connectNow();
  let s = sockets.at(-1)!;
  s.readyState = 1;
  s.onopen?.();
  const ready = { appId: 'tip', name: 'Tip Splitter', state: 'ready', isNew: true, why: null, removed: false, text: '', t: 1 };
  const working = { ...ready, appId: 'water', name: 'Water', state: 'working' };
  s.onmessage?.({ data: JSON.stringify({ type: 'hello', ok: true, version: client.HATCHD_VERSION, turns: [], appStatus: [ready] }) });
  expect(client.getState().appStatus.map((e) => e.appId)).toEqual(['tip']);
  s.onmessage?.({ data: JSON.stringify({ type: 'appStatus', items: [ready, working] }) });
  expect(client.getState().appStatus.map((e) => e.state)).toEqual(['ready', 'working']);

  client.appVisible('home', true);
  client.appVisible('home', true); // no repeat
  const sent = () => s.sent.map((x) => JSON.parse(x)).filter((m) => m.type === 'visible' || m.type === 'seen');
  expect(sent()).toEqual([{ type: 'visible', appId: 'home', visible: true }]);

  // Dismissing a ready line clears it here at once; a working one stays.
  client.dismissStatus('tip');
  client.dismissStatus('water');
  expect(client.getState().appStatus.map((e) => e.appId)).toEqual(['water']);
  expect(sent().slice(1)).toEqual([
    { type: 'seen', appId: 'tip' },
    { type: 'seen', appId: 'water' },
  ]);

  // A new connection: hello tells hatchd again what this window shows.
  s.close(1006);
  client.connectNow();
  s = sockets.at(-1)!;
  s.readyState = 1;
  s.onopen?.();
  s.onmessage?.({ data: JSON.stringify({ type: 'hello', ok: true, version: client.HATCHD_VERSION, turns: [] }) });
  expect(sent()).toEqual([{ type: 'visible', appId: 'home', visible: true }]);
  client.appVisible('home', false);
  expect(sent().at(-1)).toEqual({ type: 'visible', appId: 'home', visible: false });

  // Opened another way (the drawer) while hatchd was away: the line goes here at once, and hatchd hears seen later.
  s.onmessage?.({ data: JSON.stringify({ type: 'appStatus', items: [{ ...ready, appId: 'movies' }, working] }) });
  let changed = 0;
  const off = client.onVisibleChange(() => changed++);
  s.close(1006);
  client.appVisible('movies', true);
  expect(changed).toBe(1);
  expect(client.getState().appStatus.map((e) => e.appId)).toEqual(['water']);
  client.appVisible('movies', false);
  off();
  client.connectNow();
  s = sockets.at(-1)!;
  s.readyState = 1;
  s.onopen?.();
  s.onmessage?.({ data: JSON.stringify({ type: 'hello', ok: true, version: client.HATCHD_VERSION, turns: [] }) });
  expect(sent()).toContainEqual({ type: 'seen', appId: 'movies' });
});

test('getting fixed: hello and updateFix fill it, a crash is sent once connected, Try again and Go back ask hatchd', async () => {
  sockets.at(-1)?.close(1006);
  client.connectNow();
  const s = sockets.at(-1)!;
  // Sent before hatchd answered hello: queued, not lost (a crash at start counts).
  client.reportCrash('home', 'Error: boom', 7);
  expect(s.sent.map((x) => JSON.parse(x)).some((m) => m.type === 'appCrashed')).toBe(false);
  s.readyState = 1;
  s.onopen?.();
  const home = { appId: 'home', name: 'Home', state: 'fixing', why: null, status: 'Looking at your app…', requestId: 'u1', attempts: 1, canGoBack: false, resetsAt: null, commit: null };
  s.onmessage?.({ data: JSON.stringify({ type: 'hello', ok: true, version: client.HATCHD_VERSION, turns: [], updateFix: { type: 'updateFix', version: '500', previous: '499', at: 1, items: [home] } }) });
  const sent = () => s.sent.map((x) => JSON.parse(x));
  expect(sent().find((m) => m.type === 'appCrashed')).toEqual({ type: 'appCrashed', appId: 'home', error: 'Error: boom', seq: 7 });
  expect(client.updateFixOf('home')?.status).toBe('Looking at your app…');
  expect(client.getState().updateFix?.version).toBe('500');
  const failed = { ...home, state: 'failed', why: 'failed', status: null, canGoBack: true };
  s.onmessage?.({ data: JSON.stringify({ type: 'updateFix', version: '500', previous: '499', at: 1, items: [failed] }) });
  expect(client.updateFixOf('home')?.state).toBe('failed');
  expect(client.updateFixOf('water')).toBe(null);
  client.retryUpdateFix('home');
  expect(sent().at(-1)).toEqual({ type: 'retryUpdateFix', appId: 'home' });
  const back = client.undoUpdate('home');
  const asked = sent().at(-1);
  expect(asked.type).toBe('undoUpdate');
  s.onmessage?.({ data: JSON.stringify({ type: 'restored', requestId: asked.requestId, appId: 'home', commit: 'abc' }) });
  expect(await back).toBe(true);
});

// Owner report 2026-12-06, S22 Ultra build 108: "make me a focus timer" asked on
// home, Home pressed, then Android Settings in front for the whole make. The new
// app's first look opened a window behind Settings that counted as "on screen":
// no ready dot, no notification, and the home bar showed Undo 6 minutes later.
// This plays the same sequence through this client, hatchd's AppStatus and the
// app window's visibility tracking, and expects the ready mark and notification.
test('made while the owner is in another app: ready mark, bar line and notification, no first look, no Undo', async () => {
  const { AppStatus } = await import('../../../../hatchd/src/appStatus.mjs');
  const { trackAppVisible } = await import('../../runtime/appVisibility');
  const { doneSeen } = await import('../../bar/doneSeen');
  const { awayLine } = await import('../../bar/awayLine');
  const { setAppStatus, getAppStatus, APP_STATUS_LOOK } = await import('../../../../packages/kit/src/appStatus');

  // hatchd: one AppStatus, two windows (home's React instance and the apps' shared one).
  const notices: any[] = [];
  let toWindow: (m: object) => void = () => {};
  const status = new AppStatus({ onNotice: (n: any) => notices.push(n), onChange: (items: object[]) => toWindow({ type: 'appStatus', items }) });
  client.connectNow();
  const s = sockets.at(-1)!;
  toWindow = (m) => s.onmessage?.({ data: JSON.stringify(m) });
  s.readyState = 1;
  s.send = (d: string) => {
    s.sent.push(d);
    const m = JSON.parse(d);
    if (m.type === 'visible') status.visible('home-window', m.appId, m.visible !== false);
  };
  s.onopen?.();
  const hatchd = (m: object) => {
    status.observe(m);
    s.onmessage?.({ data: JSON.stringify(m) });
  };
  s.onmessage?.({ data: JSON.stringify({ type: 'hello', ok: true, version: client.HATCHD_VERSION, turns: [] }) });
  const opened: string[] = [];
  client.setAppOpener((id) => opened.push(id));

  // 22:04:08 on home: the request. 22:04:20: Settings comes to the front (onHomeHidden).
  client.appVisible('home', true);
  const id = client.ask('make me a focus timer for deep work sessions with short breaks', null);
  hatchd({ type: 'started', requestId: id, appId: 'focus-timer', name: 'Focus Timer', isNew: true, text: 'make me a focus timer' });
  hatchd({ type: 'appCreated', requestId: id, appId: 'focus-timer', name: 'Focus Timer' });
  client.appVisible('home', false);
  expect(status.hatchOnScreen()).toBe(false);

  // 22:06:36: the first bundle is there. Nothing of Hatch is in front, so no first look opens.
  hatchd({ type: 'appReady', requestId: id, appId: 'focus-timer' });
  expect(opened).toEqual([]);

  // Even so, a runtime that opens the app behind Settings (started in the background,
  // never resumed) does not count as on screen: only a resumed window does.
  const listeners: ((e: { appId: string; visible: boolean }) => void)[] = [];
  const inFront = new Set<string>();
  const native = { isInFront: (a: string) => inFront.has(a), addListener: (_: 'onAppVisible', fn: (e: { appId: string; visible: boolean }) => void) => (listeners.push(fn), { remove() {} }) };
  const stopApp = trackAppVisible('focus-timer', native, (v) => status.visible('app-window', 'focus-timer', v));
  expect(status.onScreen('focus-timer')).toBe(false);
  expect(status.hatchOnScreen()).toBe(false);

  // 22:07:07: done, named Deep Focus.
  hatchd({ type: 'done', requestId: id, appId: 'focus-timer', commit: 'c0ffee1', name: 'Deep Focus', answer: 'I made you Deep Focus.' });
  expect(status.get('focus-timer')).toMatchObject({ state: 'ready', name: 'Deep Focus', isNew: true });
  expect(notices.filter((n) => n.op === 'post')).toEqual([{ op: 'post', appId: 'focus-timer', state: 'ready', title: 'Deep Focus is ready', body: 'Tap to open it.' }]);

  // The home bar does not play Done or offer Undo for a change nobody watched.
  const turn = client.getState().turns.find((t) => t.requestId === id)!;
  expect(turn.phase).toBe('done');
  expect(doneSeen(client.isVisible('home'), turn.t, Date.now())).toBe(false);
  // Nor when its paused timers run late, on coming back (home in front again).
  client.appVisible('home', true);
  expect(doneSeen(client.isVisible('home'), turn.t, turn.t + 6 * 60_000)).toBe(false);
  expect(doneSeen(true, turn.t, turn.t + 500)).toBe(true);

  // 22:13 back on home: the icon has its ready dot and the bar says "Deep Focus is ready · Open".
  const items = client.getState().appStatus as any[];
  setAppStatus(items, APP_STATUS_LOOK);
  expect(getAppStatus('focus-timer')?.state).toBe('ready');
  expect(APP_STATUS_LOOK.ready).toBe('dot');
  client.dismiss(id);
  const line = awayLine(items, () => false);
  expect([line?.text, line?.actionLabel]).toEqual(['Deep Focus is ready', 'Open']);

  // The owner opens it: the window resumes, the mark and the notification go.
  inFront.add('focus-timer');
  listeners.forEach((l) => l({ appId: 'focus-timer', visible: true }));
  expect(status.get('focus-timer')).toBe(null);
  expect(notices.at(-1)).toEqual({ op: 'cancel', appId: 'focus-timer' });
  stopApp();
  client.setAppOpener(null);
});

test('first look still opens when the request was made on a home screen in front', () => {
  client.connectNow();
  const s = sockets.at(-1)!;
  s.readyState = 1;
  s.onopen?.();
  s.onmessage?.({ data: JSON.stringify({ type: 'hello', ok: true, version: client.HATCHD_VERSION, turns: [] }) });
  const opened: string[] = [];
  client.setAppOpener((id) => opened.push(id));
  client.appVisible('home', true);
  const id = client.ask('make me a tip splitter', null);
  s.onmessage?.({ data: JSON.stringify({ type: 'appReady', requestId: id, appId: 'tip' }) });
  expect(opened).toEqual(['tip']);
  client.setAppOpener(null);
});

test('OPEN APP: the asking window opens the app, and the answer does not open the conversation', () => {
  client.connectNow();
  const s = sockets.at(-1)!;
  s.readyState = 1;
  s.onopen?.();
  s.onmessage?.({ data: JSON.stringify({ type: 'hello', ok: true, version: client.HATCHD_VERSION, turns: [] }) });
  const opened: string[] = [];
  client.setAppOpener((id) => opened.push(id));
  client.appVisible('home', true);
  const id = client.ask('take me to my gym tracker', null);
  s.onmessage?.({ data: JSON.stringify({ type: 'text', requestId: id, appId: 'home', delta: 'Opening it.\nOPEN APP: gym' }) });
  expect(client.getState().turns.find((t) => t.requestId === id)?.answer).toBe('Opening it.');
  s.onmessage?.({ data: JSON.stringify({ type: 'done', requestId: id, appId: 'home', style: 'chat', commit: null, answer: 'Opening it.', openApp: 'gym' }) });
  expect(opened).toEqual(['gym']);
  const turn = client.getState().turns.find((t) => t.requestId === id)!;
  expect(turn.openedApp).toBe('gym');
  // A turn another window started opens nothing here.
  s.onmessage?.({ data: JSON.stringify({ type: 'started', requestId: 'other', appId: 'home', text: 'open gym' }) });
  s.onmessage?.({ data: JSON.stringify({ type: 'done', requestId: 'other', appId: 'home', style: 'chat', commit: null, answer: 'Opening it.', openApp: 'gym' }) });
  expect(opened).toEqual(['gym']);
  client.setAppOpener(null);
});

test('a window mounted behind another app is not on screen until it resumes', () => {
  // Deferred import keeps this file's module order; appVisibility has no native imports.
  return import('../../runtime/appVisibility').then(({ trackAppVisible }) => {
    const seen: boolean[] = [];
    let fire: ((e: { appId: string; visible: boolean }) => void) | null = null;
    let front = false;
    const native = { isInFront: () => front, addListener: (_: 'onAppVisible', fn: any) => ((fire = fn), { remove: () => (fire = null) }) };
    const stop = trackAppVisible('a', native, (v) => seen.push(v));
    expect(seen).toEqual([false]);
    fire!({ appId: 'b', visible: true }); // another app's window
    fire!({ appId: 'a', visible: true });
    fire!({ appId: 'a', visible: false });
    expect(seen).toEqual([false, true, false]);
    // Resumed before the listener existed: asking after subscribing still sees it.
    front = true;
    const seen2: boolean[] = [];
    const stop2 = trackAppVisible('a', native, (v) => seen2.push(v));
    expect(seen2).toEqual([true]);
    stop2();
    expect(seen2).toEqual([true, false]);
    stop();
    // Shells without isInFront keep the old behaviour.
    const seen3: boolean[] = [];
    trackAppVisible('a', { addListener: () => ({ remove() {} }) }, (v) => seen3.push(v))();
    expect(seen3).toEqual([true, false]);
  });
});

test('a turn that ends as a chat is only an answer: no commit, so no Undo (build 222)', () => {
  client.connectNow();
  const s = sockets.at(-1)!;
  s.readyState = 1;
  s.onopen?.();
  s.onmessage?.({ data: JSON.stringify({ type: 'hello', ok: true, version: client.HATCHD_VERSION, turns: [] }) });
  const id = client.ask('whats happening tomorrow', null);
  s.onmessage?.({ data: JSON.stringify({ type: 'started', requestId: id, appId: 'home', name: 'Home', summary: 'Thinking…', style: null }) });
  s.onmessage?.({ data: JSON.stringify({ type: 'done', requestId: id, appId: 'home', style: 'chat', commit: '28d9a3b', answer: 'Two things tomorrow.' }) });
  const t = client.getState().turns.find((x) => x.requestId === id)!;
  expect([t.phase, t.style, t.commit, t.undoable, t.answer]).toEqual(['done', 'chat', null, false, 'Two things tomorrow.']);
  // A change still keeps its commit.
  const id2 = client.ask('make the clock bigger', null);
  s.onmessage?.({ data: JSON.stringify({ type: 'done', requestId: id2, appId: 'home', style: 'dispatch', commit: 'abc1234' }) });
  expect(client.getState().turns.find((x) => x.requestId === id2)!.commit).toBe('abc1234');
  // A change the smoke check could not try: hatchd's line is the Done text, and Undo is there as usual.
  const id3 = client.ask('make the clock blue', null);
  s.onmessage?.({ data: JSON.stringify({ type: 'done', requestId: id3, appId: 'home', style: 'dispatch', commit: 'abc1235', line: 'Done, but Hatch could not test this change first.' }) });
  const u = client.getState().turns.find((x) => x.requestId === id3)!;
  expect([u.phase, u.doneText, u.commit]).toEqual(['done', 'Done, but Hatch could not test this change first.', 'abc1235']);
});

// How often a Hatch bar re-renders during one turn (engine/select.ts). Before
// slices every bar read the whole state, so each message of a turn re-rendered
// every bar in the instance: home and each open app window.
test('a turn in one app re-renders only the bars that show it', async () => {
  const { barSlice, barSliceEqual, sliceGetter } = await import('../select');
  client.connectNow();
  const s = sockets.at(-1)!;
  s.readyState = 1;
  s.onopen?.();
  const deliver = (m: object) => s.onmessage?.({ data: JSON.stringify(m) });
  deliver({ type: 'hello', ok: true, version: client.HATCHD_VERSION, turns: [], appStatus: [] });

  const bars: Record<string, string | null> = { home: null, notes: 'notes', chores: 'chores' };
  const renders: Record<string, number> = { home: 0, notes: 0, chores: 0 };
  let notified = 0;
  const offs = [client.subscribe(() => notified++)];
  for (const [name, appId] of Object.entries(bars)) {
    const get = sliceGetter(client.getState, (st) => barSlice(st, appId), barSliceEqual);
    let seen = get();
    offs.push(
      client.subscribe(() => {
        const next = get();
        if (next !== seen) renders[name]++;
        seen = next;
      })
    );
  }

  // One turn on notes, as hatchd streams it: 20 tool steps with text between.
  const requestId = 'slice-r1';
  deliver({ type: 'started', requestId, appId: 'notes', name: 'Notes', summary: 'Thinking' });
  deliver({ type: 'appStatus', items: [{ appId: 'notes', state: 'working', t: 1 }] });
  for (let i = 0; i < 20; i++) {
    deliver({ type: 'text', requestId, delta: `step ${i}` });
    deliver({ type: 'tool', requestId, appId: 'notes', summary: `Editing ${i}`, step: 'Edit', steps: [] });
  }
  deliver({ type: 'done', requestId, appId: 'notes', commit: 'abc', answer: 'Done' });
  deliver({ type: 'appStatus', items: [{ appId: 'notes', state: 'ready', t: 2 }] });
  offs.forEach((off) => off());

  // Measured 2026-12-10: 44 notifications. Before, each bar re-rendered 44 times.
  expect(notified).toBe(44);
  // notes shows the turn: every step. home and chores: only the two appStatus changes (away line).
  expect(renders).toEqual({ home: 2, notes: 44, chores: 2 });
});

test('a turn that asks: the question shows, the answer goes out, and a missed answer is caught up on reconnect', () => {
  client.connectNow();
  const s = sockets.at(-1)!;
  s.readyState = 1;
  s.onopen?.();
  const hear = (m: object) => s.onmessage?.({ data: JSON.stringify(m) });
  hear({ type: 'hello', ok: true, version: client.HATCHD_VERSION, boot: 'b1', turns: [] });
  const id = client.ask('add a log button', 'water');
  const turn = () => client.getState().turns.find((t) => t.requestId === id)!;
  const choose = { ask: `${id}:1`, question: 'Also change Home?', options: [{ pick: 'yes', label: 'Yes' }, { pick: 'no', label: 'No' }] };
  hear({ type: 'choose', requestId: id, appId: 'water', ...choose });
  expect(turn()).toMatchObject({ phase: 'choosing', choose });
  client.answer(turn(), 'yes');
  expect(JSON.parse(s.sent.at(-1)!)).toEqual({ type: 'answer', requestId: id, ask: choose.ask, pick: 'yes' });
  hear({ type: 'chosen', requestId: id, ask: choose.ask, pick: 'yes' });
  expect(turn()).toMatchObject({ phase: 'working', choose: null });
  // Asked again while this window was away, then answered while it was away.
  hear({ type: 'hello', ok: true, version: client.HATCHD_VERSION, boot: 'b1', turns: [{ requestId: id, appId: 'water', choose }] });
  expect(turn().phase).toBe('choosing');
  hear({ type: 'hello', ok: true, version: client.HATCHD_VERSION, boot: 'b1', turns: [{ requestId: id, appId: 'water' }] });
  expect(turn().phase).toBe('working');
  // The engine restarted while it asked: the turn is over.
  hear({ type: 'choose', requestId: id, appId: 'water', ...choose });
  hear({ type: 'hello', ok: true, version: client.HATCHD_VERSION, boot: 'b2', turns: [], ended: [{ requestId: id, appId: 'water', commit: null }] });
  expect(turn()).toMatchObject({ phase: 'done', stopped: true });
});

test('Remove shows plain words and sends the commit as data, also when tried again', () => {
  const id = client.takeOut('water', 'Take out: Bigger buttons', 'abc1234', null);
  const turn = client.getState().turns.find((t) => t.requestId === id)!;
  expect(turn).toMatchObject({ text: 'Take out: Bigger buttons', appId: 'water', takeOut: 'abc1234' });
  const next = client.retryTurn(turn);
  const again = client.getState().turns.find((t) => t.requestId === next)!;
  expect(again).toMatchObject({ text: 'Take out: Bigger buttons', appId: 'water', from: null, takeOut: 'abc1234' });
});

test('a request that waits for the first setup says so, and not once the engine only starts', () => {
  engineKind = 'v2';
  client.connect();
  sockets.at(-1)!.close(1006);
  const id = client.ask('add a total', 'water');
  enginePhase = 'downloading';
  expect(client.gettingReady(id)).toBe(true);
  enginePhase = 'starting';
  expect(client.gettingReady(id)).toBe(false);
  enginePhase = 'ready';
  expect(client.gettingReady('another')).toBe(false);
});
