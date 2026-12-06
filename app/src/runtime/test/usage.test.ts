// What Hatch learns (SPEC 4.4): the recorder, the merge and its cost.
import { expect, test } from 'bun:test';
import { dayKey, emptyFile, flushTo, giveBack, makeTracker, mergeInto, Recorder, RAW_MAX } from '../usageCore';
import fs from 'node:fs';
import path from 'node:path';

const src = { fileName: '/x/apps/notes/index.tsx', lineNumber: 12, columnNumber: 5 };

test('taps, dead taps, sessions, quick exits, screens, scroll and inputs aggregate per day', () => {
  let now = Date.UTC(2026, 11, 6, 12);
  const r = new Recorder(() => now);
  const track = makeTracker(() => r);
  let pressed = 0;
  let text = '';
  const props = track('Button', { title: 'Add', onPress: () => pressed++ }, src) as any;
  const field = track('TextField', { label: 'Note', onChangeText: (s: string) => (text = s) }, { ...src, lineNumber: 20 }) as any;
  r.start();
  props.onPress();
  props.onPress();
  field.onChangeText('milk');
  field.onChangeText('milk and eggs');
  r.setScreen('Stats');
  now += 4000;
  r.scroll(0.5);
  r.dead('index.tsx:30:3', 'Today (text)');
  r.error('TypeError: x is undefined\n at foo');
  now += 6000;
  r.end();
  r.start(); // a quick exit: 2 s, no tap
  now += 2000;
  r.end();
  const d = r.take().days[dayKey(now)];
  expect(pressed).toBe(2);
  expect(text).toBe('milk and eggs');
  expect(d.taps['index.tsx:12:5']).toBe(2);
  expect(d.s).toBe(2);
  expect(d.quick).toBe(1);
  expect(d.lens).toEqual([10000, 2000]);
  expect(d.screens.Stats).toEqual([1, 12000]); // still on Stats when the second session starts
  expect(d.scroll.Stats).toEqual([0.5, 1]);
  expect(d.input['index.tsx:20:5']).toEqual([1, 13]);
  expect(d.dead['index.tsx:30:3']).toBe(1);
  expect(d.err['TypeError: x is undefined']).toBe(1);
  // Never the text itself.
  expect(JSON.stringify(d)).not.toContain('milk');
});

test('wrappers keep identity per function and element; worklets are left alone', () => {
  const r = new Recorder();
  const track = makeTracker(() => r);
  const fn = () => {};
  const a = track('Button', { onPress: fn }, src) as any;
  const b = track('Button', { onPress: fn }, src) as any;
  expect(a.onPress).toBe(b.onPress);
  const w = Object.assign(() => {}, { __workletHash: 1 });
  expect((track('X', { onPress: w }, src) as any).onPress).toBe(w);
  const plain = { style: {}, title: 'x' };
  expect(track('X', plain, src)).toBe(plain);
});

test('no recorder (switch off, self-test): handlers run untouched', () => {
  const track = makeTracker(() => null);
  let n = 0;
  (track('Button', { onPress: () => n++ }, src) as any).onPress();
  expect(n).toBe(1);
});

test('merge keeps 30 days, 24 h of raw events, at most RAW_MAX', () => {
  const day = 24 * 60 * 60 * 1000;
  const now = Date.UTC(2026, 11, 6, 12);
  let f = emptyFile();
  for (let i = 40; i >= 0; i--) {
    const r = new Recorder(() => now - i * day);
    r.start();
    r.tap('k', 'Add');
    r.end();
    f = mergeInto(f, r.take(), now);
  }
  expect(Object.keys(f.days).length).toBe(30);
  expect(f.raw.every((e) => now - e[0] < day)).toBe(true);
  const big = new Recorder(() => now);
  for (let i = 0; i < 500; i++) big.tap('k', 'Add');
  f = mergeInto(f, big.take(), now);
  expect(f.raw.length).toBeLessThanOrEqual(RAW_MAX);
  expect(f.labels.k).toBe('Add');
});

test('cost per tap and per render (micro benchmark, printed)', () => {
  const r = new Recorder();
  const track = makeTracker(() => r);
  const handler = () => {};
  // Render cost: the props transform on an element with one handler.
  const N = 200_000;
  let t0 = performance.now();
  for (let i = 0; i < N; i++) track('Button', { title: 'Add', onPress: handler }, src);
  const renderNs = ((performance.now() - t0) * 1e6) / N;
  // Tap cost: the wrapper around a handler.
  const p = track('Button', { title: 'Add', onPress: handler }, src) as any;
  t0 = performance.now();
  for (let i = 0; i < N; i++) p.onPress();
  const tapNs = ((performance.now() - t0) * 1e6) / N;
  t0 = performance.now();
  for (let i = 0; i < N; i++) handler();
  const bareNs = ((performance.now() - t0) * 1e6) / N;
  console.log(`usage cost (bun, Mac): props transform ${renderNs.toFixed(0)} ns/element, tap ${tapNs.toFixed(0)} ns (bare call ${bareNs.toFixed(0)} ns)`);
  expect(tapNs).toBeLessThan(20_000);
});

test('flush: merges into the file; a failed write keeps the counts for the next flush', () => {
  const now = Date.UTC(2026, 11, 6, 12);
  const r = new Recorder(() => now);
  r.start();
  r.tap('k', 'Add a glass');
  r.tap('k', 'Add a glass');
  r.end();
  let disk: string | null = null;
  // The device bug (build 71): every write failed and nothing was kept.
  const failing = { read: () => disk, write: () => false };
  const d1 = r.take();
  expect(flushTo(failing, d1, now)).toBe(false);
  giveBack(r, d1);
  expect(r.dirty).toBe(true);
  const ok = { read: () => disk, write: (t: string) => ((disk = t), true) };
  expect(flushTo(ok, r.take(), now)).toBe(true);
  const f = JSON.parse(disk as unknown as string);
  expect(f.days[dayKey(now)].taps.k).toBe(2);
  expect(f.days[dayKey(now)].s).toBe(1);
  // A second session adds to what is on disk.
  r.start();
  r.tap('k', 'Add a glass');
  r.end();
  flushTo(ok, r.take(), now);
  expect(JSON.parse(disk as unknown as string).days[dayKey(now)]).toMatchObject({ s: 2, taps: { k: 3 } });
  // An unreadable file does not stop recording.
  disk = '{broken';
  expect(flushTo(ok, { days: {}, labels: {}, raw: [] }, now)).toBe(true);
});

test("usage and history pictures never write with expo-file-system's File (it cannot create files on /sdcard)", () => {
  for (const f of ['../usage.ts', '../../bar/snaps.ts']) {
    const src = fs.readFileSync(path.join(__dirname, f), 'utf8');
    expect(src).not.toMatch(/from 'expo-file-system'/);
  }
});
