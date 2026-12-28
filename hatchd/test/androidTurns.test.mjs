// Changes to ordinary Android apps as normal turns (hatchd/src/androidTurns.mjs),
// and what AppStatus makes of them. `bun test hatchd/test/androidTurns.test.mjs`.
import { expect, test } from 'bun:test';
import { AndroidTurns, androidAppId, isAndroidApp } from '../src/androidTurns.mjs';
import { AppStatus } from '../src/appStatus.mjs';

const PKG = 'de.danoeh.antennapod';
const APP = 'android:de.danoeh.antennapod';

function make() {
  const sent = [];
  const lines = [];
  let t = 1000;
  const status = new AppStatus({ now: () => ++t, timers: null, exists: (id) => isAndroidApp(id) });
  const turns = new AndroidTurns({
    broadcast: (m) => {
      sent.push(m);
      status.observe(m);
    },
    note: (l) => lines.push(l),
    timers: null,
  });
  const states = () => Object.fromEntries(status.list().map((e) => [e.appId, e.why ? `${e.state}:${e.why}` : e.state]));
  return { turns, status, sent, lines, states, types: () => sent.map((m) => m.type) };
}

const start = (extra = {}) => ({ type: 'androidTurn', op: 'start', requestId: 'r1', pkg: PKG, name: 'AntennaPod', text: 'rename the tab', summary: 'Looking at your app…', ...extra });

test('ids', () => {
  expect(androidAppId(PKG)).toBe(APP);
  expect(isAndroidApp(APP)).toBe(true);
  expect(isAndroidApp('android:../x')).toBe(false);
  expect(isAndroidApp('notes')).toBe(false);
});

test('a change runs as a turn: started, its steps, done; the icon works then is ready', () => {
  const { turns, sent, states, types } = make();
  turns.handle('w1', start());
  expect(sent[0]).toEqual({ type: 'started', requestId: 'r1', appId: APP, name: 'AntennaPod', text: 'rename the tab', summary: 'Looking at your app…', isNew: false });
  expect(states()).toEqual({ [APP]: 'working' });
  expect(turns.list()).toEqual([{ requestId: 'r1', appId: APP, name: 'AntennaPod', text: 'rename the tab', summary: 'Looking at your app…', isNew: false }]);
  turns.handle('w1', { type: 'androidTurn', op: 'step', requestId: 'r1', summary: 'Getting AntennaPod ready…' });
  // The same line again is not news.
  turns.handle('w1', { type: 'androidTurn', op: 'step', requestId: 'r1', summary: 'Getting AntennaPod ready…' });
  turns.handle('w1', { type: 'androidTurn', op: 'step', requestId: 'r1', summary: 'Android asks once to install it', detached: true });
  expect(types()).toEqual(['started', 'tool', 'tool']);
  turns.handle(null, { type: 'androidTurn', op: 'done', requestId: 'r1', commit: 'abc123def', answer: 'Renamed it.' });
  expect(sent.at(-1)).toEqual({ type: 'done', requestId: 'r1', appId: APP, name: 'AntennaPod', commit: 'abc123def', answer: 'Renamed it.', stopped: false });
  expect(states()).toEqual({ [APP]: 'ready' });
  expect(turns.list()).toEqual([]);
});

test('a list of what a change adds is shown whole, or can only be refused', () => {
  const { turns, sent } = make();
  turns.handle('w1', start());
  const ask = (question) => turns.handle('w1', { type: 'androidTurn', op: 'choose', requestId: 'r1', question, options: [{ pick: 'yes', label: 'Allow and change' }, { pick: 'no', label: "Don't change" }] });
  const long = `${'New screen A; '.repeat(200)}New permission: read your text messages`;
  ask(long);
  expect(sent.at(-1).question).toBe(long);
  expect(sent.at(-1).options).toHaveLength(2);
  ask('x'.repeat(5000));
  expect(sent.at(-1).options).toEqual([{ pick: 'no', label: "Don't change" }]);
});

test('the change adds permissions: the bar asks, the answer goes to every window, the turn works on', () => {
  const { turns, sent } = make();
  turns.handle('w1', start());
  turns.handle('w1', { type: 'androidTurn', op: 'choose', requestId: 'r1', question: 'This change lets AntennaPod: use the camera', options: [{ pick: 'yes', label: 'Allow and change' }, { pick: 'no', label: "Don't change" }] });
  expect(sent.at(-1)).toMatchObject({ type: 'choose', requestId: 'r1', appId: APP, options: [{ pick: 'yes' }, { pick: 'no' }] });
  turns.handle('w2', { type: 'androidTurn', op: 'choice', requestId: 'r1', pick: 'yes' });
  expect(sent.slice(-2).map((m) => m.type)).toEqual(['androidChoice', 'started']);
  expect(sent.at(-2)).toEqual({ type: 'androidChoice', requestId: 'r1', pick: 'yes' });
});

test('a failure is needs you with the plain reason; Stop ends the Claude run and leaves nothing', () => {
  const { turns, sent, states } = make();
  turns.handle('w1', start());
  turns.handle('w1', { type: 'androidTurn', op: 'error', requestId: 'r1', message: "Hatch doesn't change banking or payment apps" });
  expect(sent.at(-1)).toMatchObject({ type: 'error', requestId: 'r1', appId: APP, message: "Hatch doesn't change banking or payment apps" });
  expect(states()).toEqual({ [APP]: 'needs:failed' });

  turns.handle('w1', start({ requestId: 'r2' }));
  let aborted = false;
  turns.attach('r2', { abort: () => (aborted = true) });
  expect(turns.cancel('r2')).toBe(true);
  expect(aborted).toBe(true);
  expect(sent.at(-1)).toEqual({ type: 'done', requestId: 'r2', appId: APP, name: 'AntennaPod', commit: null, stopped: true });
  expect(states()).toEqual({});
  expect(turns.cancel('r2')).toBe(false);
});

test('the window running it closes: a reconnect claims it back; otherwise it stopped halfway; waiting for the installer is nobody\'s', () => {
  const { turns, sent, states } = make();
  turns.handle('w1', start());
  turns.dropWindow('w1');
  turns.handle('w2', start());
  turns.interruptOrphans();
  expect(states()).toEqual({ [APP]: 'working' });
  expect(sent.filter((m) => m.type === 'started').length).toBe(1);
  turns.dropWindow('w2');
  turns.interruptOrphans();
  expect(sent.at(-1)).toMatchObject({ type: 'error', requestId: 'r1', message: 'It stopped before it was done. Your app is as it was.' });
  expect(states()).toEqual({ [APP]: 'needs:failed' });

  turns.handle('w3', start({ requestId: 'r3' }));
  turns.handle('w3', { type: 'androidTurn', op: 'step', requestId: 'r3', summary: 'Android asks once to install it', detached: true });
  turns.dropWindow('w3');
  turns.interruptOrphans();
  expect(turns.has('r3')).toBe(true);
});

test('done for a turn hatchd no longer knows (it restarted while Android installed): it still ends as ready', () => {
  const { turns, states, types } = make();
  turns.handle(null, { type: 'androidTurn', op: 'done', requestId: 'r9', pkg: PKG, name: 'AntennaPod', commit: 'abcdef12' });
  expect(types()).toEqual(['started', 'done']);
  expect(states()).toEqual({ [APP]: 'ready' });
});

test('bad ids and packages are ignored', () => {
  const { turns, sent } = make();
  turns.handle('w1', start({ requestId: '../../x y' }));
  turns.handle('w1', start({ pkg: 'nodots' }));
  turns.handle('w1', { type: 'androidTurn', op: 'step', requestId: 'nope', summary: 'x' });
  expect(sent).toEqual([]);
});

test('a first copy that failed: its line offers Try again, and stays (nothing to open)', () => {
  const { turns, sent, status } = make();
  turns.handle('w1', start());
  turns.handle('w1', { type: 'androidTurn', op: 'error', requestId: 'r1', message: "Android couldn't install it. Your app is as it was.", retry: true });
  expect(sent.at(-1)).toMatchObject({ type: 'error', appId: APP, retry: true });
  expect(status.get(APP)).toMatchObject({ state: 'needs', why: 'failed', retry: true, text: 'rename the tab' });
  // Trying again starts fresh: no retry left over.
  turns.handle('w1', start({ requestId: 'r2' }));
  expect(status.get(APP)?.retry).toBeUndefined();
  // A later change that fails is an ordinary failure (the copy is there to open).
  turns.handle('w1', { type: 'androidTurn', op: 'error', requestId: 'r2', message: 'no' });
  expect(sent.at(-1).retry).toBeUndefined();
  expect(status.get(APP)?.retry).toBeUndefined();
});

test('each ends with one journal line: how, why when it failed, and the person\'s time apart from the work', async () => {
  const { turns, sent, lines } = make();
  const op = (op, requestId, extra = {}) => turns.handle('w1', { type: 'androidTurn', op, requestId, ...extra });
  const pause = () => new Promise((r) => setTimeout(r, 5));
  turns.handle('w1', start());
  const claudeDone = turns.attach('r1', { abort() {} });
  await pause();
  claudeDone();
  op('choose', 'r1', { question: 'This change lets AntennaPod: use the camera', options: [{ pick: 'yes', label: 'Allow' }] });
  await pause();
  op('choice', 'r1', { pick: 'yes' });
  await pause();
  op('done', 'r1', { commit: 'abc123def', answer: 'Renamed it.' });
  expect(lines[0]).toMatchObject({ kind: 'turn', app: APP, id: 'r1', outcome: 'done', commit: 'abc123def' });
  expect(Object.keys(lines[0].phases).filter((p) => p !== 'prepare')).toEqual(['claude', 'asking', 'checks']);
  expect(JSON.stringify(lines[0])).not.toContain('tab'); // nothing of what was asked or answered

  turns.handle('w1', start({ requestId: 'r2', undo: true }));
  op('error', 'r2', { message: "Android didn't install it.", code: 'not-installed' });
  expect(lines[1]).toMatchObject({ kind: 'restore', outcome: 'failed', code: 'not-installed', reason: "Android didn't install it." });
  expect(sent.at(-1)).toMatchObject({ type: 'error', code: 'not-installed', reason: "Android didn't install it." });

  turns.handle('w1', start({ requestId: 'r3' }));
  turns.dropWindow('w1');
  turns.interruptOrphans();
  expect(lines[2]).toMatchObject({ outcome: 'failed', code: 'interrupted' });
  turns.handle('w1', start({ requestId: 'r4' }));
  turns.cancel('r4');
  expect(lines[3]).toMatchObject({ outcome: 'stopped' });
  expect(lines).toHaveLength(4);
});
