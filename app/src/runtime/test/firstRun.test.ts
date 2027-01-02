// The first minute (SPEC 5): which step shows, what survives being killed, the wish going out
// exactly once, home's questions, and that nobody who had Hatch before sees any of it again.
import { beforeEach, describe, expect, mock, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { SHIPPED_APPS, isFirstRun, megabytes, ownAppCount, readGoal, retriesItself, spaceShort, stepFor, type Goal } from '../../onboarding/flow';
import { ALL_ASKS, nextAsk, type AskFacts } from '../../onboarding/asks';
import { IDEAS, ideasFor } from '../../onboarding/ideas';
import { WishKeeper } from '../../onboarding/wishKeeper';
import { readyLine } from '../../onboarding/readyLine';
import { readBuilt } from '../../home/firstBundle';
import type { EngineStatus } from '../../engine/types';

const ROOT = path.join(import.meta.dir, '../../../..');
const wish: Extract<Goal, { kind: 'wish' }> = { kind: 'wish', text: 'a tip splitter', idea: false, id: 'w1' };

// Android's private storage, as every window sees it.
const disk = new Map<string, string>();
mock.module('expo-secure-store', () => ({
  getItem: (k: string) => disk.get(k) ?? null,
  setItem: (k: string, v: string) => void disk.set(k, v),
  deleteItemAsync: async (k: string) => void disk.delete(k),
}));
/** The store as a new process reads it. */
let fresh = 0;
const openStore = () => import(`../../onboarding/store.ts?${++fresh}`) as Promise<typeof import('../../onboarding/store')>;
beforeEach(() => disk.clear());

describe('the steps', () => {
  const none = { files: false, signedIn: null, link: false };
  const ok = { ...none, files: true };
  test('say it, allow the folder, sign in, done', () => {
    expect(stepFor(null, none)).toBe('wish');
    expect(stepFor(wish, none)).toBe('folder');
    expect(stepFor(wish, ok)).toBe('signin');
    expect(stepFor(wish, { ...ok, signedIn: false })).toBe('signin');
    expect(stepFor(wish, { ...ok, signedIn: true })).toBe('done');
  });
  test('looking around needs only the folder', () => {
    expect(stepFor({ kind: 'look' }, none)).toBe('folder');
    expect(stepFor({ kind: 'look' }, ok)).toBe('done');
  });
  test('sent here by a link: no question, no sign-in, only the folder; what they said before is kept for home', () => {
    for (const goal of [null, { kind: 'look' }, wish] as (Goal | null)[]) {
      expect(stepFor(goal, { ...none, link: true })).toBe('folder');
      expect(stepFor(goal, { ...ok, link: true })).toBe('done');
    }
  });
  test('the folder taken away again: back to that step, words and all', () => {
    expect(stepFor(wish, { ...none, signedIn: true })).toBe('folder');
  });
});

describe('killed and opened again', () => {
  test('the wish is still there, and with it the step', async () => {
    (await openStore()).setGoal(wish);
    const again = (await openStore()).goal();
    expect(again).toEqual(wish);
    expect(stepFor(again, { files: true, signedIn: null, link: false })).toBe('signin');
  });
  test('words typed and not said yet are still in the field', async () => {
    (await openStore()).setDraft('A list of fi');
    expect((await openStore()).draft()).toBe('A list of fi');
    (await openStore()).setDraft('');
    expect((await openStore()).draft()).toBe('');
  });
  test('damaged storage starts at the question', () => {
    for (const bad of [null, '', '{', '7', '{"kind":"wish"}', '{"kind":"wish","text":" ","id":"x"}', '{"kind":"link"}', '{"kind":"tour"}']) expect(readGoal(bad)).toBeNull();
  });
  test('home sees a wish said in the other window', async () => {
    const home = await openStore();
    expect(home.goal()).toBeNull();
    (await openStore()).setGoal(wish);
    expect(home.rereadGoal()).toEqual(wish);
  });
});

describe('who sees it', () => {
  test('a new phone does', () => {
    expect(isFirstRun({ onboarded: false, ownApps: 0 })).toBe(true);
    expect(isFirstRun({ onboarded: false, ownApps: null })).toBe(true);
  });
  test('nobody who had Hatch before', () => {
    expect(isFirstRun({ onboarded: true, ownApps: 0 })).toBe(false);
    expect(isFirstRun({ onboarded: true, ownApps: null })).toBe(false);
    // Reinstalled, the folder kept: their apps say so.
    expect(isFirstRun({ onboarded: false, ownApps: 2 })).toBe(false);
  });
  test("Hatch's own apps are not the owner's", () => {
    expect(ownAppCount(['home', 'automations', 'swapshop'])).toBe(0);
    expect(ownAppCount(['home', 'water'])).toBe(1);
    expect(ownAppCount(null)).toBeNull();
  });
  test('the shipped apps are exactly the ones in the build', () => {
    const cmd = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts['bundle:defaults'] as string;
    const built = [...cmd.matchAll(/(?:apps-default|examples)\/([a-z0-9-]+)/g)].map((m) => m[1]);
    expect(new Set(built)).toEqual(new Set(SHIPPED_APPS));
  });
});

describe('the wish goes out once', () => {
  const setup = (goal: Goal | null = wish) => {
    const s = { goal, asked: [] as string[] };
    const p = { goal: () => s.goal, clear: () => void (s.goal = null), ask: (w: typeof wish) => void s.asked.push(w.id) };
    return { s, k: new WishKeeper(p), again: () => new WishKeeper(p) };
  };
  const on = { connected: true, loggedIn: true };
  test('waits for the engine and the sign-in', () => {
    const { s, k } = setup();
    k.ready({ connected: false, loggedIn: null });
    k.ready({ connected: true, loggedIn: null });
    k.ready({ connected: true, loggedIn: false });
    expect(s.asked).toEqual([]);
    k.ready(on);
    k.ready(on);
    expect(s.asked).toEqual(['w1']);
  });
  test('kept until the engine names it', () => {
    const { s, k } = setup();
    k.ready(on);
    k.heard({ type: 'started', requestId: 'other' });
    expect(s.goal).toEqual(wish);
    k.heard({ type: 'started', requestId: 'w1' });
    expect(s.goal).toBeNull();
  });
  test('the connection drops before an answer: again, under the same id', () => {
    const { s, k } = setup();
    k.ready(on);
    k.ready({ connected: false, loggedIn: true });
    k.heard({ type: 'hello', turns: [], ended: [] } as never);
    k.ready(on);
    expect(s.asked).toEqual(['w1', 'w1']);
  });
  test('the engine had it after all (running, or over): not again', () => {
    for (const hello of [{ turns: [{ requestId: 'w1' }] }, { turns: [], ended: [{ requestId: 'w1' }] }]) {
      const { s, k, again } = setup();
      k.ready(on);
      const next = again(); // Hatch was killed and opened again
      next.heard({ type: 'hello', ...hello } as never);
      next.ready(on);
      expect(s.asked).toEqual(['w1']);
      expect(s.goal).toBeNull();
    }
  });
  test('nothing to send when looking around', () => {
    const { s, k } = setup({ kind: 'look' });
    k.ready(on);
    expect(s.asked).toEqual([]);
  });
});

describe("home's questions", () => {
  const calm: AskFacts = { updateBlocked: false, making: false, busy: false, made: false, notifications: false, isHome: false, rescueTile: false, automations: false, batteryLimited: true };
  test('a new home asks nothing', () => expect(nextAsk(calm, [])).toBeNull());
  test('each at its moment', () => {
    expect(nextAsk({ ...calm, making: true, busy: true }, [])).toBe('notifications');
    expect(nextAsk({ ...calm, made: true }, [])).toBe('home');
    expect(nextAsk({ ...calm, made: true, isHome: true }, [])).toBe('rescue');
    expect(nextAsk({ ...calm, automations: true }, [])).toBe('battery');
    expect(nextAsk({ ...calm, updateBlocked: true }, [])).toBe('updates');
  });
  test('not while the bar still says something', () => {
    const all = { ...calm, busy: true, made: true, isHome: true, automations: true, updateBlocked: true };
    expect(nextAsk(all, [])).toBeNull();
  });
  test('not for what is on already', () => {
    expect(nextAsk({ ...calm, making: true, notifications: true }, [])).toBeNull();
    expect(nextAsk({ ...calm, made: true, isHome: true, rescueTile: true }, [])).toBeNull();
    expect(nextAsk({ ...calm, automations: true, batteryLimited: false }, [])).toBeNull();
  });
  test('answered once is answered for good', async () => {
    const s = await openStore();
    s.answerAsk('home');
    s.answerAsk('home');
    s.setMade();
    const later = (await openStore()).asked();
    expect(later).toEqual({ made: true, answered: ['home'] });
    expect(nextAsk({ ...calm, made: true }, later.answered)).toBeNull();
  });
});

describe('people from the time of the tour', () => {
  test('went through its permission list: not asked again; the old keys go', async () => {
    disk.set('hatch.onboarded.v1', '1');
    disk.set('hatch.onboarding.extras.v1', '1');
    disk.set('hatch.tour.offered.v1', '1');
    const s = await openStore();
    expect(s.isOnboarded()).toBe(true);
    expect(s.asked().answered).toEqual([...ALL_ASKS]);
    expect([...disk.keys()].sort()).toEqual(['hatch.asks.v1', 'hatch.onboarded.v1']);
    expect((await openStore()).asked().answered).toEqual([...ALL_ASKS]);
  });
  test('never saw it: asked when it matters', async () => {
    disk.set('hatch.onboarded.v1', '1');
    expect((await openStore()).asked()).toEqual({ made: false, answered: [] });
  });
});

describe('getting ready, in true numbers', () => {
  const s = (x: Partial<EngineStatus>): EngineStatus => ({ phase: 'idle', engine: 'v2', fellBack: false, fallback: null, progress: null, reason: null, detail: null, claudeVersion: null, at: 0, ...x });
  const down = (bytes: number, total: number | null) => s({ phase: 'downloading', progress: { bytes, total, fraction: null } });
  test('megabytes only when the server said how many', () => {
    expect(megabytes(down(48_200_000, 141_541_527))).toEqual({ got: 48, all: 142 });
    expect(megabytes(down(48_200_000, null))).toBeNull();
    expect(megabytes(s({ phase: 'preparing', progress: { bytes: 1, total: 2, fraction: 0.5 } }))).toBeNull();
  });
  test('no space: how much, as the engine measured it', () => {
    const f = s({ phase: 'failed', reason: 'storage', detail: 'need 580 MB, have 212 MB' });
    expect(spaceShort(f)).toEqual({ need: 580, have: 212 });
    expect(readyLine(f)).toContain('580 MB');
    // The engine words it so.
    const kt = fs.readFileSync(path.join(ROOT, 'modules/hatch-engine/android/src/main/java/dev/hatch/engine/EngineV2.kt'), 'utf8');
    expect(kt).toMatch(/"need \$\{[^"]*\} MB, have \$\{[^"]*\} MB"/);
    expect(kt).toContain('emit("failed", "folder")');
  });
  test('waiting for the folder is not a failure', () => {
    const f = s({ phase: 'failed', reason: 'folder' });
    expect(readyLine(f)).not.toMatch(/stopped|try again/i);
    expect(retriesItself(f)).toBe(false);
  });
  test('offline and a broken download go on by themselves; the rest wait for a tap', () => {
    expect(['offline', 'download'].every((r) => retriesItself(s({ phase: 'failed', reason: r as never })))).toBe(true);
    expect(['storage', 'start', 'checksum', 'needsTermux'].some((r) => retriesItself(s({ phase: 'failed', reason: r as never })))).toBe(false);
  });
});

describe('the ideas', () => {
  test('each is a request Claude has made an app of (research/premium/runs/after)', () => {
    const prompts = fs.readFileSync(path.join(ROOT, 'research/premium/prompts.mjs'), 'utf8').toLowerCase();
    for (const i of IDEAS) expect(prompts).toContain(i.text.toLowerCase());
  });
  test('the row says the request, short', () => {
    for (const i of IDEAS) expect(i.text.startsWith(i.title)).toBe(true);
  });
  test('three, the ones that suit this phone first', () => {
    const apps = (...labels: string[]) => labels.map((label) => ({ package: `x.${label.toLowerCase()}`, label }));
    expect(ideasFor([])).toHaveLength(3);
    expect(ideasFor(apps('Calendar', 'Strava')).map((i) => i.glyph)).toEqual(['calendar-check', 'white-balance-sunny', 'timer']);
    expect(ideasFor(apps('PlantNet'))[1].glyph).toBe('sprout');
  });
});

describe('home on a new phone', () => {
  const COPY = 'modules/hatch-runtime/android/src/main/java/dev/hatch/runtime/DefaultApps.kt';
  test('opened before its files are there: they are put in place, no engine needed', async () => {
    let there = false;
    const read = async () => {
      if (!there) throw new Error('No bundle');
      return 'home';
    };
    let puts = 0;
    expect(await readBuilt(read, async () => void (puts++, (there = true)))).toBe('home');
    expect(await readBuilt(read, async () => void puts++)).toBe('home');
    expect(puts).toBe(1);
  });
  test('no room to put them: the error is kept for the safe screen', () => {
    expect(readBuilt(() => Promise.reject(new Error('No bundle')), async () => {})).rejects.toThrow('No bundle');
  });
  test('the build ships home ready built, and two windows cannot copy it at once', () => {
    expect(fs.readFileSync(path.join(ROOT, 'app/plugins/withHatch.js'), 'utf8')).toContain("'dist/app.js'");
    expect(fs.readFileSync(path.join(ROOT, COPY), 'utf8')).toMatch(/@Synchronized\s+fun install/);
  });
});
