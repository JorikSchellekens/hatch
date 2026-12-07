// Unit tests for hatchd/src/appStatus.mjs: working -> ready -> cleared on open,
// working -> needs you, several apps at once, and restarts. `bun test hatchd/test/appStatus.test.mjs`.
import { expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AppStatus, workingLine } from '../src/appStatus.mjs';

function make(opts = {}) {
  const notices = [];
  const changes = [];
  let t = 1000;
  const s = new AppStatus({
    now: () => ++t,
    onNotice: (n) => notices.push(n),
    onChange: (items) => changes.push(items),
    ...opts,
  });
  return { s, notices, changes, posts: () => notices.filter((n) => n.op === 'post') };
}

const started = (requestId, appId, name, isNew = false) => ({ type: 'started', requestId, appId, name, isNew, text: `change ${name}` });
const done = (requestId, appId, commit = 'abc123', extra = {}) => ({ type: 'done', requestId, appId, commit, name: undefined, ...extra });
const states = (s) => Object.fromEntries(s.list().map((e) => [e.appId, e.why ? `${e.state}:${e.why}` : e.state]));

test('working -> ready while away -> cleared when the app is opened', () => {
  const { s, posts, notices } = make();
  s.observe(started('r1', 'tip', 'Tip Splitter', true));
  expect(states(s)).toEqual({ tip: 'working' });
  expect(notices).toContainEqual({ op: 'working', text: 'Making Tip Splitter…' });
  s.observe(done('r1', 'tip'));
  expect(states(s)).toEqual({ tip: 'ready' });
  // Nothing of Hatch on screen: an Android notification.
  expect(posts()).toEqual([{ op: 'post', appId: 'tip', state: 'ready', title: 'Tip Splitter is ready', body: 'Tap to open it.' }]);
  expect(notices).toContainEqual({ op: 'working', text: null });
  // Opening it once clears it, and the notification goes too.
  s.visible('w1', 'tip', true);
  expect(states(s)).toEqual({});
  expect(notices.at(-1)).toEqual({ op: 'cancel', appId: 'tip' });
});

test('a change finished while its app is on screen leaves nothing behind', () => {
  const { s, posts } = make();
  s.visible('w1', 'tip', true);
  s.observe(started('r1', 'tip', 'Tip Splitter'));
  expect(states(s)).toEqual({ tip: 'working' });
  s.observe(done('r1', 'tip'));
  expect(states(s)).toEqual({});
  expect(posts()).toEqual([]);
});

test('left the app mid-change: ready, but no notification while Hatch is on screen', () => {
  const { s, posts } = make();
  s.visible('app', 'tip', true);
  s.observe(started('r1', 'tip', 'Tip Splitter'));
  s.visible('app', 'tip', false);
  s.visible('home', 'home', true);
  s.observe(done('r1', 'tip'));
  expect(states(s)).toEqual({ tip: 'ready' });
  expect(posts()).toEqual([]);
});

test('working -> needs you on a failure, a removed new app stays until dismissed', () => {
  const { s, posts } = make({ exists: (id) => id !== 'gone' });
  s.observe(started('r1', 'tip', 'Tip Splitter'));
  s.observe({ type: 'error', requestId: 'r1', appId: 'tip', message: 'x' });
  expect(states(s)).toEqual({ tip: 'needs:failed' });
  expect(posts()[0]).toMatchObject({ appId: 'tip', state: 'needs', title: 'Tip Splitter needs you' });

  s.observe(started('r2', 'gone', 'Water', true));
  s.observe({ type: 'error', requestId: 'r2', appId: 'gone', message: 'x', removed: true });
  expect(states(s)).toEqual({ tip: 'needs:failed', gone: 'needs:failed' });
  expect(s.get('gone').removed).toBe(true);
  s.seen('gone');
  expect(states(s)).toEqual({ tip: 'needs:failed' });
});

test('sign-in and limit mid-turn are needs you; stopped and answer-only turns clear', () => {
  const { s } = make();
  s.observe(started('r1', 'a', 'A'));
  s.observe({ type: 'needs', requestId: 'r1', kind: 'login' });
  s.observe(started('r2', 'b', 'B'));
  s.observe({ type: 'needs', requestId: 'r2', kind: 'limit', detail: { resetsAt: 5 } });
  s.observe(started('r3', 'c', 'C'));
  s.observe(done('r3', 'c', null, { stopped: true }));
  s.observe(started('r4', 'd', 'D'));
  s.observe(done('r4', 'd', null));
  expect(states(s)).toEqual({ a: 'needs:signin', b: 'needs:limit' });
});

test('several apps at once, and seen never clears one still working', () => {
  const { s, notices } = make();
  s.observe(started('r1', 'a', 'A'));
  s.observe(started('r2', 'b', 'B', true));
  expect(notices.filter((n) => n.op === 'working').at(-1)).toEqual({ op: 'working', text: '2 changes working…' });
  s.observe(done('r2', 'b'));
  expect(states(s)).toEqual({ a: 'working', b: 'ready' });
  expect(workingLine(s.list())).toBe('Changing A…');
  s.seen('a');
  expect(states(s)).toEqual({ a: 'working', b: 'ready' });
  s.visible('w', 'b', true);
  expect(states(s)).toEqual({ a: 'working' });
});

test('home, theme and quick rule turns, and turns nobody announced, are not tracked', () => {
  const { s, changes } = make();
  s.observe(started('r1', 'home', 'Home'));
  s.observe(started('r2', 'theme', null));
  s.observe({ ...started('r3', 'automations', null), quick: true });
  s.observe(done('nightly', 'tip', 'abc', { auto: true }));
  expect(states(s)).toEqual({});
  expect(changes).toEqual([]);
});

test('a later turn for the same app replaces the earlier one; the earlier done is ignored', () => {
  const { s } = make();
  s.observe(started('r1', 'a', 'A'));
  s.observe(started('r2', 'a', 'A'));
  s.observe(done('r1', 'a'));
  expect(states(s)).toEqual({ a: 'working' });
  s.observe(done('r2', 'a'));
  expect(states(s)).toEqual({ a: 'ready' });
});

test('home/ui.json status.notify false: no notifications, the state still kept', () => {
  const { s, posts } = make({ notify: () => false });
  s.observe(started('r1', 'a', 'A', true));
  s.observe(done('r1', 'a'));
  expect(states(s)).toEqual({ a: 'ready' });
  expect(posts()).toEqual([]);
});

test('a closed window no longer counts as on screen', () => {
  const { s, posts } = make();
  s.visible('app', 'a', true);
  s.observe(started('r1', 'a', 'A'));
  s.dropWindow('app');
  s.observe(done('r1', 'a'));
  expect(states(s)).toEqual({ a: 'ready' });
  expect(posts()).toHaveLength(1);
});

test('restart: ready and needs survive, working becomes needs you, deleted apps drop out', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-status-'));
  const file = path.join(dir, 'app-status.json');
  const one = make({ file }).s;
  one.observe(started('r1', 'a', 'A', true));
  one.observe(done('r1', 'a'));
  one.observe(started('r2', 'b', 'B'));
  one.observe({ type: 'error', requestId: 'r2', appId: 'b', message: 'x' });
  one.observe(started('r3', 'c', 'C'));
  one.observe(started('r4', 'd', 'D'));
  // hatchd stops here, with c and d still working; d is deleted before it starts again.
  const two = make({ file, exists: (id) => id !== 'd' }).s.load();
  expect(states(two)).toEqual({ a: 'ready', b: 'needs:failed', c: 'needs:interrupted' });
  // ...and the file now says so, for the next restart.
  expect(states(make({ file }).s.load())).toEqual({ a: 'ready', b: 'needs:failed', c: 'needs:interrupted' });
  two.visible('w', 'c', true);
  expect(states(make({ file }).s.load())).toEqual({ a: 'ready', b: 'needs:failed' });
});

test('going back to before an app existed drops its line', () => {
  const { s } = make();
  s.observe(started('r1', 'a', 'A', true));
  s.observe(done('r1', 'a'));
  s.observe({ type: 'restored', requestId: 'r2', appId: 'a', commit: 'x', removed: true });
  expect(states(s)).toEqual({});
});

test('a broken or missing file starts empty', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-status-'));
  const file = path.join(dir, 'app-status.json');
  expect(make({ file }).s.load().list()).toEqual([]);
  fs.writeFileSync(file, '{not json');
  expect(make({ file }).s.load().list()).toEqual([]);
});

test('a turn that changes other apps too: they show working, then ready (kept) or nothing (put back)', () => {
  const { s } = make();
  s.observe(started('r1', 'vape', 'Wean Off'));
  s.observe({ type: 'touching', requestId: 'r1', appId: 'report', from: 'vape', name: 'Report' });
  s.observe({ type: 'touching', requestId: 'r1', appId: 'home', from: 'vape', name: 'Home' });
  // Home is not an app on the grid: no entry for it.
  expect(states(s)).toEqual({ vape: 'working', report: 'working' });
  s.observe(done('r1', 'vape', 'abc123', { apps: ['vape', 'report', 'home'] }));
  expect(states(s)).toEqual({ vape: 'ready', report: 'ready' });

  s.observe(started('r2', 'vape', 'Wean Off'));
  s.observe({ type: 'touching', requestId: 'r2', appId: 'report', from: 'vape', name: 'Report' });
  s.observe({ type: 'error', requestId: 'r2', appId: 'vape' });
  // The other app was put back with the failed turn: its line goes (vape needs you).
  expect(states(s)).toEqual({ vape: 'needs:failed' });
});

test('an app the turn removed gets no ready line and no notification; Remove from home clears its line', () => {
  const { s, posts } = make();
  s.observe(started('r1', 'gym', 'Gym'));
  s.observe(done('r1', 'gym', 'abc123', { removedApps: ['gym'] }));
  expect(states(s)).toEqual({});
  expect(posts()).toEqual([]);
  // Asked in water, removing gym (which had a ready line of its own) and changing third.
  s.observe(started('r2', 'gym', 'Gym'));
  s.observe(done('r2', 'gym'));
  expect(states(s)).toEqual({ gym: 'ready' });
  s.observe(started('r3', 'water', 'Water'));
  s.observe({ type: 'touching', requestId: 'r3', appId: 'third', name: 'Third' });
  s.observe(done('r3', 'water', 'def456', { apps: ['water', 'third', 'gym'], removedApps: ['gym'] }));
  expect(states(s)).toEqual({ water: 'ready', third: 'ready' });
  s.observe(started('r4', 'notes', 'Notes'));
  s.observe(done('r4', 'notes'));
  s.observe({ type: 'appRemoved', appId: 'notes' });
  expect(states(s).notes).toBeUndefined();
});
