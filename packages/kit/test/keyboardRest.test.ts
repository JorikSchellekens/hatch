// The Hatch bar stuck half way up the screen (owner, build 273). The phone is simulated from
// Android's and React Native's own rules, so the old way (React Native's keyboard events) can be
// seen failing next to the new one (the window's own insets):
// - ViewRootImpl.performTraversals: a stopped window does no layout, so no global layout listener
//   runs in it; a layout asked for meanwhile runs when it starts again.
// - ReactRootView.checkForKeyboardEvents: runs on a global layout, remembers per window whether
//   the keyboard was up, and sends show/hide to everyone in the React instance.
import { afterEach, expect, jest, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { KeyboardRest, LEFTOVER_MS, type KeyboardFacts } from '../src/keyboardRest';

const KEYS = 303;

/** One React instance: its windows share the keyboard events. */
class Instance {
  listeners = new Set<(height: number) => void>();
  emit = (height: number) => this.listeners.forEach((l) => l(height));
}

class Win {
  stopped = false;
  facts: KeyboardFacts = { shown: false, height: 0, focused: true, editing: false };
  /** ReactRootView's mKeyboardIsVisible and mKeyboardHeight. */
  private rnHeight: number | null = null;
  private layoutDue = false;
  private sent = '';
  /** Where a bar in this window sits: the old way and the new way. */
  oldKb = 0;
  kb = 0;
  moves: number[] = [];
  hides = 0;
  leftovers: KeyboardFacts[] = [];
  private old = (h: number) => (this.oldKb = h);
  rest = new KeyboardRest({
    height: (h) => this.moves.push((this.kb = h)),
    hidden: () => this.hides++,
    leftover: (f) => this.leftovers.push(f),
  });

  constructor(private instance: Instance) {
    instance.listeners.add(this.old);
  }
  /** The system sends this window new insets. */
  insets(height: number | null) {
    this.facts = { ...this.facts, shown: height !== null, height: height ?? 0 };
    this.layoutDue = true;
    this.traverse();
  }
  /** The insets change in the middle of a traversal: they are dispatched, the layout they ask for is dropped. */
  insetsWithoutLayout(height: number | null) {
    this.facts = { ...this.facts, shown: height !== null, height: height ?? 0 };
    this.dispatched();
  }
  stop() {
    this.stopped = true;
  }
  start() {
    this.stopped = false;
    this.traverse();
  }
  close() {
    this.instance.listeners.delete(this.old);
    this.rest.stop();
    this.stopped = true;
  }
  focus(focused: boolean) {
    this.facts = { ...this.facts, focused };
    this.read();
  }
  field(editing: boolean) {
    this.facts = { ...this.facts, editing };
    this.read();
  }
  /** ViewRootImpl.dispatchApplyInsets reaches every view, also when no layout follows. */
  private dispatched() {
    this.read();
  }
  private traverse() {
    if (!this.layoutDue || this.stopped) return;
    this.layoutDue = false;
    const { shown, height } = this.facts;
    if (shown && this.rnHeight !== height) this.instance.emit((this.rnHeight = height));
    else if (!shown && this.rnHeight !== null) {
      this.rnHeight = null;
      this.instance.emit(0);
    }
    this.read();
  }
  /** HatchKeyboardView.report: sends changes only. */
  private read() {
    const now = JSON.stringify(this.facts);
    if (now === this.sent) return;
    this.sent = now;
    this.rest.report(this.facts);
  }
}

const typeIn = (w: Win, height = KEYS) => (w.field(true), w.insets(height));

afterEach(() => jest.useRealTimers());

test('the bug: an app left with the keyboard up holds up the bar of another open app', () => {
  const one = new Instance();
  const [a, b] = [new Win(one), new Win(one)];
  b.stop(); // open in Recents
  typeIn(a);
  a.focus(false);
  a.stop(); // home, or B opened, before the hide reached A
  a.insets(null);
  b.start();
  b.focus(true);
  expect(b.oldKb).toBe(KEYS); // half way up, no keyboard, and B has no hide of its own to send
  expect(b.kb).toBe(0);
  expect(b.moves).toEqual([]);
});

test('the bug: the app is closed with the keyboard up, so its hide never comes', () => {
  const one = new Instance();
  const [a, b] = [new Win(one), new Win(one)];
  typeIn(a);
  a.close();
  a.insets(null);
  expect(b.oldKb).toBe(KEYS);
  expect(b.kb).toBe(0);
});

test('a hide in one window does not drop the bar of the window being typed in', () => {
  const one = new Instance();
  const [a, b] = [new Win(one), new Win(one)];
  typeIn(a);
  a.stop();
  a.insets(null);
  typeIn(b);
  a.start();
  expect(b.oldKb).toBe(0); // under the keyboard
  expect(b.kb).toBe(KEYS);
});

test('back in the window that was left with the keyboard up, the bar comes to rest', () => {
  const a = new Win(new Instance());
  typeIn(a);
  a.focus(false);
  a.stop();
  a.insets(null);
  expect(a.kb).toBe(KEYS);
  a.start();
  expect([a.kb, a.hides]).toEqual([0, 1]);
});

test('the keyboard goes with no layout after it, and the window keeps focus: the insets themselves bring the bar down', () => {
  jest.useFakeTimers();
  const a = new Win(new Instance());
  typeIn(a);
  a.insetsWithoutLayout(null); // Send, on a screen with no field
  expect(a.oldKb).toBe(KEYS);
  expect([a.kb, a.hides]).toEqual([0, 1]);
  a.field(false);
  expect([jest.getTimerCount(), a.leftovers.length]).toEqual([0, 0]); // not the leftover check
});

test('normal use moves once up and once down', () => {
  const a = new Win(new Instance());
  typeIn(a);
  a.insets(null);
  expect(a.moves).toEqual([KEYS, 0]);
  expect(a.hides).toBe(1);
});

test('height changes are followed: emoji panel, suggestion strip, voice, another keyboard, floating', () => {
  const a = new Win(new Instance());
  typeIn(a);
  for (const h of [340, 303, 260, 0]) a.insets(h);
  expect(a.moves).toEqual([KEYS, 340, 303, 260, 0]);
  expect(a.hides).toBe(0); // floating: still up, the field stays open
  a.insets(null);
  expect(a.hides).toBe(1);
});

test('a show and hide before the window lays out, a cancelled back, a hardware keyboard: nothing moves or closes', () => {
  const a = new Win(new Instance());
  a.stop();
  a.insets(KEYS);
  a.insets(null);
  a.start();
  a.field(true);
  expect([a.moves, a.hides]).toEqual([[], 0]);
  a.insets(KEYS);
  a.insets(KEYS);
  expect(a.moves).toEqual([KEYS]);
});

test('a keyboard nobody types into is logged once and settled, until there is a real one again', () => {
  jest.useFakeTimers();
  const a = new Win(new Instance());
  typeIn(a);
  a.field(false); // the field went, the insets stayed
  jest.advanceTimersByTime(LEFTOVER_MS - 1);
  expect([a.kb, a.leftovers.length]).toEqual([KEYS, 0]);
  jest.advanceTimersByTime(1);
  expect([a.kb, a.hides]).toEqual([0, 1]);
  expect(a.leftovers).toEqual([{ shown: true, height: KEYS, focused: true, editing: false }]);
  a.focus(false);
  a.focus(true);
  jest.advanceTimersByTime(LEFTOVER_MS * 5);
  expect([a.kb, a.leftovers.length]).toEqual([0, 1]);
  a.field(true);
  expect(a.kb).toBe(KEYS);
});

test('no check is waiting while someone types, at rest, or under a dialog with its own field', () => {
  jest.useFakeTimers();
  const a = new Win(new Instance());
  expect(jest.getTimerCount()).toBe(0);
  typeIn(a);
  expect(jest.getTimerCount()).toBe(0);
  a.focus(false);
  a.field(false);
  expect(jest.getTimerCount()).toBe(0);
  a.focus(true);
  expect(jest.getTimerCount()).toBe(1);
  a.insets(null);
  expect(jest.getTimerCount()).toBe(0);
});

test('the native view hears the insets themselves, and passes them on whole', () => {
  const kt = fs.readFileSync(path.join(import.meta.dir, '../../../modules/hatch-core/android/src/main/java/dev/hatch/core/HatchKeyboardModule.kt'), 'utf8');
  const fn = kt.match(/override fun dispatchApplyWindowInsets\([\s\S]*?\n  }/)?.[0] ?? '';
  expect(fn).toContain('report(');
  expect(fn).toContain('return super.dispatchApplyWindowInsets(insets)');
  expect(kt).not.toMatch(/setOnApplyWindowInsetsListener|setWindowInsetsAnimationCallback|CONSUMED/);
});

test('nothing listens to the shared keyboard events any more', () => {
  const root = path.join(import.meta.dir, '../../..');
  for (const dir of ['app/src', 'packages/kit/src', 'apps-default'])
    for (const f of fs.readdirSync(path.join(root, dir), { recursive: true }) as string[]) {
      if (!/\.tsx?$/.test(f) || f.includes('node_modules')) continue;
      expect({ f, listens: /Keyboard\.addListener|useAnimatedKeyboard|KeyboardAvoidingView[ />]/.test(fs.readFileSync(path.join(root, dir, f), 'utf8')) }).toEqual({ f, listens: false });
    }
});
