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
