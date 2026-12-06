// The hatchd connection's recovery paths (owner report 2026-12-06: after Termux
// setup, hatchd ran with no token and Hatch only connected after a force restart).
import { beforeEach, expect, mock, test } from 'bun:test';

const calls: string[] = [];
let engineKind: 'v2' | 'termux' = 'termux';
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
    status: () => ({ engine: engineKind, phase: 'ready' }),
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
  expect(calls).toEqual(['termux:false']); // engine started on first connect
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
});
