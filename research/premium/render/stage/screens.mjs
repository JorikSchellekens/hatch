#!/usr/bin/env node
// Pictures of Hatch's own screens (home, drawer, the bar and its states), off the phone:
// the real components over fake natives and a scripted engine (natives.js).
//
//   node research/premium/render/stage/screens.mjs <outDir> [name ...]
//
// Writes <outDir>/<name>-<light|dark>.png. Still frames: judge layout, type, colour and
// words here; motion, blur and real Android text only on a phone.
import fs from 'node:fs';
import path from 'node:path';
import { openStage } from './stage.mjs';

const [outDir, ...only] = process.argv.slice(2);
if (!outDir) throw new Error('usage: screens.mjs <outDir> [name ...]');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// What a scene does after it opens. p: puppeteer page.
const swipeUp = async (p) => { await p.mouse.move(206, 330); await p.mouse.down(); for (let y = 330; y > 90; y -= 24) { await p.mouse.move(206, y); await wait(12); } await p.mouse.up(); await wait(500); };
const tap = async (p, x, y) => { await p.mouse.move(x, y); await p.mouse.down(); await wait(40); await p.mouse.up(); await wait(350); };
const openBar = async (p) => { await p.evaluate(() => window.__bus('bar:open', null)); await wait(500); };
const ask = async (p, text = 'Make a water tracker') => { await openBar(p); await p.keyboard.type(text); await p.keyboard.press('Enter'); await wait(250); };
const say = async (p, m) => { await p.evaluate((m) => { const last = [...window.__sent].reverse().find((x) => x.type === 'prompt' || x.type === 'fix' || x.type === 'restore'); window.__say({ requestId: last?.requestId, ...m }); }, m); await wait(350); };
const working = async (p) => { await ask(p); await say(p, { type: 'started', appId: 'water', name: 'Water', isNew: false, summary: 'Reading your app…', style: 'dispatch' }); await say(p, { type: 'tool', summary: 'Drawing the glass…', step: true, steps: ['Reading your app', 'Drawing the glass'] }); };
const midAsk = { type: 'choose', ask: 'a', question: 'Also change Home?', options: [{ pick: 'yes', label: 'Yes' }, { pick: 'no', label: 'No' }] };
/** Taps the button that says this. */
const press = async (p, label) => { const at = await p.evaluate((l) => { const e = [...document.querySelectorAll('#root *, body > div *')].filter((x) => x.childElementCount === 0 && x.textContent.trim() === l).pop(); const r = e?.getBoundingClientRect(); return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, label); if (!at) throw new Error(`no "${label}"`); await tap(p, at.x, at.y); };
/** The first run's words, kept. */
const WISH = { 'hatch.goal.v1': JSON.stringify({ kind: 'wish', text: 'A list of films my friends told me to watch, with who said it', idea: false, id: 'w1' }) };
const MADE = { 'hatch.asks.v1': '{"made":true,"answered":[]}' };
const DOWN = { phase: 'downloading', progress: { bytes: 48.2e6, total: 141541527, fraction: 0.34 } };
/** Types into the first run's bar with the keyboard up (grey: the stage's own). */
const keysUp = async (p) => { await wait(400); await p.evaluate(() => { const k = document.createElement('div'); k.style.cssText = 'position:fixed;left:0;right:0;height:300px;bottom:0;background:#9ca0a8;z-index:9'; document.body.append(k); window.__keyboard(300); }); await wait(500); };
const typeWish = async (p) => { await press(p, 'Hold to talk or tap to type'); await p.evaluate(() => { const k = document.createElement('div'); k.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:300px;background:#9aa0a6;z-index:9999'; document.body.append(k); window.__keyboard(300); }); await p.keyboard.type('A list of films my friends told me to watch, with who said it'); await wait(600); };
/** Four people, two of them without a name. */
const NAMELESS = { members: [['maker', 'Jorik', 'maker', true], ['use', 'Someone', 'use', true], ['look', 'Someone', 'look', false], ['four', 'Sam', 'use', false]].map(([id, name, role, online], i) => ({ id, name, me: i === 0, online, creator: i === 0, role, invitedBy: i ? 'maker' : null, since: new Date(2026, 11, 26 + i, 9 + i, 5).getTime() })) };
const SCENES = {
  home: {},
  'bar-knob': { do: async (p) => { await ask(p, 'Hide the names under the icons'); await say(p, { type: 'started', appId: 'home', name: 'Home', isNew: false, summary: 'Checking it works…', style: 'dispatch' }); await say(p, { type: 'done', appId: 'home', commit: 'abc1234', line: 'Names under icons: off' }); await wait(400); } },
  'bar-knob-large-text': { font: 1.3, do: async (p) => { await ask(p, 'Hide the names under the icons'); await say(p, { type: 'started', appId: 'home', name: 'Home', isNew: false, summary: 'Checking it works…', style: 'dispatch' }); await say(p, { type: 'done', appId: 'home', commit: 'abc1234', line: 'Names under icons: off' }); await wait(400); } },
  'home-pale': { wall: 'pale', paleWall: true },
  'home-first-run': { layout: null, minis: ['swapshop', 'automations'] },
  'home-large-text': { font: 1.3 },
  drawer: { do: swipeUp },
  'drawer-large-text': { font: 1.3, do: swipeUp },
  'drawer-many': { many: 250, do: swipeUp },
  'drawer-search': { do: async (p) => { await swipeUp(p); await p.keyboard.type('ca'); await wait(400); } },
  'drawer-none': { do: async (p) => { await swipeUp(p); await p.keyboard.type('track my sourdough starter'); await wait(400); } },
  'bar-typing': { do: openBar },
  'bar-working': { do: working },
  'bar-long-status': { do: async (p) => { await working(p); await say(p, { type: 'tool', summary: 'Checking that the shopping list still keeps everything you ticked off…', step: true }); } },
  'bar-asking': { do: async (p) => { await ask(p, 'Make it blue'); await say(p, { type: 'choose', ask: 'a', question: 'Which app should be blue?', options: [{ pick: 'a', label: 'Trip split' }, { pick: 'b', label: 'Shopping list' }, { pick: 'c', label: 'Something new' }] }); } },
  // Asked in the middle of a change: in the bar, and in the conversation.
  'bar-asking-mid': { do: async (p) => { await working(p); await say(p, midAsk); } },
  'sheet-asking': { do: async (p) => { await working(p); await say(p, { type: 'tool', summary: 'Drawing the glass…', step: true, steps: ['Reading your app', 'Drawing the glass'] }); await say(p, midAsk); await p.evaluate(() => window.__bus('bar:sheet', { appId: null, mode: 'chat', target: 'water', targetName: 'Water' })); await wait(700); } },
  'bar-done': { do: async (p) => { await working(p); await say(p, { type: 'done', appId: 'water', name: 'Water', style: 'dispatch', commit: 'abc', answer: 'Water is blue now' }); await wait(700); } },
  'bar-error': { do: async (p) => { await working(p); await say(p, { type: 'error', appId: 'water', why: 'checks' }); } },
  'bar-signin': { loggedIn: false, do: async (p) => { await ask(p); await say(p, { type: 'needs', kind: 'login' }); } },
  'bar-limit': { do: async (p) => { await ask(p); await say(p, { type: 'needs', kind: 'limit', detail: { resetsAt: new Date(2026, 11, 18, 21, 0).getTime() } }); } },
  'bar-cannot-start': { offline: true, do: async (p) => { await ask(p); await wait(20000); } },
  // First run and sign-in.
  'first-wish': { view: 'first', noFiles: true, loggedIn: false },
  'first-wish-large': { view: 'first', noFiles: true, loggedIn: false, font: 2 },
  'field-signed-out': { view: 'field', loggedIn: false, do: keysUp },
  'field-signed-in': { view: 'field', do: keysUp },
  'field-toast': { view: 'field', toast: '3 cleared' },
  'first-typing': { view: 'first', noFiles: true, loggedIn: false, do: typeWish },
  'first-typing-large': { view: 'first', noFiles: true, loggedIn: false, font: 2, do: typeWish },
  'first-folder': { view: 'first', noFiles: true, loggedIn: false, kept: WISH },
  'first-folder-large': { view: 'first', noFiles: true, loggedIn: false, kept: WISH, font: 2 },
  'first-folder-refused': { view: 'first', noFiles: true, refuses: true, loggedIn: false, kept: WISH, do: (p) => press(p, 'Allow the folder') },
  'first-link': { view: 'first', noFiles: true, loggedIn: false, link: { name: 'Chores', from: 'Sam', group: 'Flat 3' } },
  'first-link-large': { view: 'first', noFiles: true, loggedIn: false, link: { name: 'Chores', from: 'Sam', group: 'Flat 3' }, font: 2 },
  'first-look-folder': { view: 'first', noFiles: true, loggedIn: false, kept: { 'hatch.goal.v1': '{"kind":"look"}' } },
  'first-signin': { view: 'first', loggedIn: false, kept: WISH },
  'first-signin-large': { view: 'first', loggedIn: false, kept: WISH, font: 2, engine: DOWN, offline: true },
  'first-downloading': { view: 'first', offline: true, kept: WISH, engine: DOWN },
  'first-tapped-early': { view: 'first', offline: true, kept: WISH, engine: DOWN, do: (p) => press(p, 'Sign in') },
  'first-offline': { view: 'first', offline: true, kept: WISH, engine: { phase: 'failed', reason: 'offline' } },
  'first-no-space': { view: 'first', offline: true, kept: WISH, engine: { phase: 'failed', reason: 'storage', detail: 'need 580 MB, have 212 MB' } },
  'first-stopped': { view: 'first', offline: true, kept: WISH, engine: { phase: 'failed', reason: 'start' } },
  'first-no-plan': { view: 'first', loggedIn: false, kept: WISH, do: (p) => press(p, 'No Claude plan?') },
  'first-browser': { view: 'first', loggedIn: false, kept: WISH, do: async (p) => { await press(p, 'Sign in'); await say(p, { type: 'login', stage: 'url', url: 'https://example.com/' }); } },
  'first-signin-failed': { view: 'first', loggedIn: false, kept: WISH, do: async (p) => { await press(p, 'Sign in'); await say(p, { type: 'login', stage: 'failed' }); } },
  'signin-only': { view: 'signin', loggedIn: false },
  // What Hatch may do, and what home may ask.
  may: { view: 'may', noDots: true, denied: true, loggedIn: false },
  'may-large': { view: 'may', noDots: true, font: 2 },
  'home-wish-waiting': { cards: true, offline: true, kept: WISH, engine: DOWN },
  'home-wish-signin': { cards: true, loggedIn: false, kept: WISH },
  'home-ask-notifications': { cards: true, denied: true, rules: 'none', tile: true, do: async (p) => { await working(p); await wait(700); } },
  'home-ask-home': { cards: true, notHome: true, rules: 'none', kept: MADE },
  'home-ask-rescue': { cards: true, rules: 'none', kept: MADE },
  'home-ask-battery': { cards: true, tile: true },
  'home-ask-updates': { cards: true, update: { state: 'needs-permission', installed: 1, available: 2 } },
  'home-ask-large': { cards: true, notHome: true, rules: 'none', kept: MADE, font: 2 },
  // Setting up by hand, when this phone cannot run Hatch by itself.
  ...Object.fromEntries(Object.entries({ get: {}, swap: { installed: true, playBuild: true }, allow: { installed: true }, paste: { installed: true, permission: true }, working: { installed: true, permission: true, setupStatus: '{"step":2,"state":"running","elapsed":9}' }, stuck: { installed: true, permission: true, setupStatus: '{"step":2,"state":"failed","elapsed":9}' } }).map(([k, termux]) => [`setup-${k}`, { view: 'setup', offline: true, engine: { engine: 'termux' }, termux }])),
  'setup-failed': { view: 'setup', offline: true, engine: { phase: 'failed', reason: 'storage' } },
  // When something is wrong.
  'rescue': { view: 'rescue' },
  'rescue-offline': { view: 'rescue', offline: true, tile: true },
  'rescue-large': { view: 'rescue', font: 1.3 },
  'rescue-done': { view: 'rescue', do: async (p) => { await press(p, 'Reset home screen'); await wait(200); } },
  'fixing-home': { view: 'fixing', fixing: { status: 'Reading what changed…' } },
  'fixing-app': { view: 'fixing', target: 'app', fixing: { appId: 'water', name: 'Water' } },
  'fixing-failed': { view: 'fixing', target: 'app', fixing: { appId: 'water', name: 'Water', state: 'failed', why: 'failed' } },
  'fixing-signin': { view: 'fixing', fixing: { state: 'needs', why: 'login' } },
  'fixing-limit': { view: 'fixing', target: 'app', fixing: { appId: 'water', name: 'Keep fit with friends at the community pool', state: 'needs', why: 'limit', resetsAt: new Date(2026, 11, 18, 21, 0).getTime() } },
  'safe': { view: 'safe' },
  'safe-no-access': { view: 'safe', reason: 'noAccess' },
  'safe-menu': { view: 'safemenu' },
  // The bubble over another app.
  'bubble-menu': { view: 'bubble', mode: 'menu', wall: 'pale' },
  'bubble-type': { view: 'bubble', mode: 'type', wall: 'pale' },
  'bubble-first': { view: 'bubble', mode: 'type', firstCopy: true, wall: 'pale' },
  'bubble-refused': { view: 'bubble', mode: 'type', refusal: 'Maps checks that nobody changed it, so a changed copy would not work.', wall: 'pale' },
  // Automations, and the kit.
  'auto': { view: 'automations' },
  'auto-open': { view: 'automations', needs: ['notificationAccess', 'backgroundLocation'], places: ['Home', 'Gym'], do: (p) => press(p, 'Drink reminder') },
  'auto-none': { view: 'automations', rules: 'none' },
  'auto-denied': { view: 'automations', rules: 'denied' },
  'auto-large': { view: 'automations', font: 1.3 },
  'kit-buttons': { view: 'kit', part: 'Buttons' },
  'kit-buttons-large': { view: 'kit', part: 'Buttons', font: 1.3 },
  'kit-inputs': { view: 'kit', part: 'Inputs' },
  'kit-lists': { view: 'kit', part: 'Lists' },
  'kit-lists-large': { view: 'kit', part: 'Lists', font: 1.3 },
  'kit-dialog': { view: 'kit', part: 'Asking' },
  // A group: who is here, and what each can do.
  'people': { view: 'kit', part: 'People', do: (p) => press(p, 'Add someone') },
  'people-largest': { view: 'kit', part: 'People', font: 2, do: (p) => press(p, 'Add someone') },
  'people-large': { view: 'kit', part: 'People', font: 1.3, do: (p) => press(p, 'Add someone') },
  'people-code': { view: 'kit', part: 'People', do: async (p) => { await press(p, 'Add someone'); await press(p, 'Can only look'); await press(p, 'Show the code'); } },
  'people-person': { view: 'kit', part: 'People', do: async (p) => { await press(p, 'Add someone'); await press(p, 'Sam'); } },
  'people-remove': { view: 'kit', part: 'People', do: async (p) => { await press(p, 'Add someone'); await press(p, 'Sam'); await press(p, 'Remove'); } },
  'people-nameless': { view: 'kit', part: 'People', group: NAMELESS, do: (p) => press(p, 'Add someone') },
  'people-nameless-person': { view: 'kit', part: 'People', group: NAMELESS, do: async (p) => { await press(p, 'Add someone'); await press(p, 'Someone'); } },
  'people-look': { view: 'kit', part: 'People', me: 'look' },
  'people-look-large': { view: 'kit', part: 'People', me: 'look', font: 2 },
  'people-ended': { view: 'kit', part: 'People', me: 'look', group: { removed: true, canChange: false } },
  'people-ended-large': { view: 'kit', part: 'People', me: 'look', font: 2, group: { removed: true, canChange: false } },
  'people-ended-remove': { view: 'kit', part: 'People', me: 'look', group: { removed: true, canChange: false }, do: (p) => press(p, 'Remove from this phone') },
  'people-look-open': { view: 'kit', part: 'People', me: 'look', do: (p) => press(p, "Who's here") },
  'people-waiting': { view: 'kit', part: 'People', group: { online: 1, sync: { state: 'waiting', waiting: ['use'] } }, do: (p) => press(p, 'Add someone') },
  'people-offline': { view: 'kit', part: 'People', font: 1.3, group: { online: 1, sync: { state: 'offline', waiting: ['use', 'look'] } }, do: (p) => press(p, 'Add someone') },
  // Home settings, "Reaching friends".
  'reaching': { view: 'kit', part: 'Reaching', joins: [{ name: 'Shopping List', group: 'Flat 3', link: 'l' }], do: (p) => press(p, 'Copy connection report') },
  'reaching-large': { view: 'kit', part: 'Reaching', font: 2, server: { connected: false }, joins: [{ name: 'Shopping List', group: 'Flat 3', link: 'l' }] },
  'reaching-own': { view: 'kit', part: 'Reaching', do: async (p) => { await press(p, 'My own'); await press(p, "Your server's address"); await p.keyboard.type('abc'); await press(p, 'Use it'); } },
  'reaching-none': { view: 'kit', part: 'Reaching', server: { hatch: false, connected: false } },
  // Settings and Changes.
  'home-menu': { do: async (p) => { await p.mouse.move(60, 250); await p.mouse.down(); await wait(800); await p.mouse.up(); await wait(400); } },
  'icon-menu': { do: async (p) => { await p.mouse.move(46, 420); await p.mouse.down(); await wait(800); await p.mouse.up(); await wait(400); } },
  'share-app': { do: async (p) => { await SCENES['icon-menu'].do(p); await press(p, 'Share'); } },
  'settings': { do: async (p) => { await p.mouse.move(60, 250); await p.mouse.down(); await wait(800); await p.mouse.up(); await wait(400); await press(p, 'Home settings'); await wait(400); } },
  'settings-mid': { do: async (p) => { await SCENES.settings.do(p); await p.mouse.move(200, 500); await p.mouse.wheel({ deltaY: 760 }); await wait(400); } },
  // Backup, in home settings and from the first screen of first run.
  ...Object.fromEntries(Object.entries({
    off: {}, place: { then: ['Turn on backup'] }, code: { then: ['Turn on backup', 'A folder'] },
    on: { backup: { on: true, kind: 'folder', place: 'Documents', lastAt: new Date().setHours(3, 10) } },
    without: { backup: { on: true, kind: 'folder', place: 'Documents', lastAt: new Date().setHours(3, 10), checkedAt: new Date(2026, 11, 24, 3, 10).getTime(), missing: 3, older: 1, apart: ['Film night'] } },
    waits: { backup: { on: true, kind: 'folder', place: 'Documents', lastAt: new Date().setHours(3, 10), restored: 'out', needs: 'NO_ROOM', copies: 25.3e6, signOut: ['Trip split'] } },
    failed: { backup: { on: true, kind: 'file', place: 'Hatch backup 1.hatchbackup', lastAt: new Date(2026, 11, 20, 3, 10).getTime(), failed: 'NO_PLACE' } },
    stays: { backup: { on: true, kind: 'file', place: 'Hatch backup 1.hatchbackup', lastAt: new Date(2026, 11, 20, 3, 10).getTime(), failed: 'UNFINISHED', restored: 'stays', lost: ['Shopping List', 'Trip split'] } },
    restored: { backup: { restored: 'done', restoredFrom: new Date(2026, 11, 12, 3, 10).getTime(), copies: 25.3e6, copiesUntil: new Date(2026, 11, 19, 3, 10).getTime(), undoUntil: new Date(2026, 11, 19, 3, 10).getTime() } },
    copies: { backup: { restored: 'done', restoredFrom: new Date(2026, 11, 12, 3, 10).getTime(), copies: 25.3e6, copiesUntil: new Date(2026, 11, 19, 3, 10).getTime(), undoUntil: new Date(2026, 11, 19, 3, 10).getTime() }, then: ['Delete the copies'] },
    undo: { backup: { restored: 'done', restoredFrom: new Date(2026, 11, 12, 3, 10).getTime(), undoUntil: new Date(2026, 11, 19, 3, 10).getTime() }, then: ['Go back to before'] },
    replace: { then: ['Restore from a backup', 'A folder', 'type', 'Next'] },
  }).flatMap(([n, { then = [], ...o }]) => [1, 1.3].map((font) => [`backup-${n}${font > 1 ? '-large' : ''}`, { font, ...o, do: async (p) => {
    await SCENES.settings.do(p);
    const show = () => p.evaluate(() => [...document.querySelectorAll('*')].filter((e) => e.childElementCount === 0 && e.textContent.trim() === 'Backup').pop()?.scrollIntoView({ block: 'start' }));
    await show();
    for (const l of then) { if (l === 'type') { await p.evaluate(() => [...document.querySelectorAll('input, textarea')].pop().focus()); await p.keyboard.type('K7QM-2XRT-9FHD-4WVB-P3NE'); } else { await press(p, l); await show(); } await wait(400); }
    await wait(300);
  } }]))),
  ...Object.fromEntries(Object.entries({
    pick: { then: [] }, code: { then: ['A folder'] }, wrong: { then: ['A folder', 'type', 'Next'], back: { error: 'TYPO' } }, sure: { then: ['A folder', 'type', 'Next'] },
    replace: { then: ['A folder', 'type', 'Next'], back: { here: 3 } }, working: { then: ['A folder', 'type', 'Next', 'Restore'] },
    phones: { then: ['A folder'], back: { sets: [{ set: 'a', phone: 'Pixel 8', at: Date.now() }, { set: 'b', phone: 'Galaxy Tab', at: new Date(2026, 9, 2, 3, 10).getTime() }] } },
  }).flatMap(([n, { then, ...o }]) => [1, 1.3].map((font) => [`restore-${n}${font > 1 ? '-large' : ''}`, { view: 'first', loggedIn: false, font, ...o, do: async (p) => {
    await press(p, 'Restore'); await wait(700);
    for (const l of then) { if (l === 'type') { await p.focus('input, textarea'); await p.keyboard.type('K7QM-2XRT-9FHD-4WVB-P3NE'); } else await press(p, l); await wait(400); }
  } }]))),
  'settings-end': { engine: { engine: 'termux', fellBack: true, fallback: 'proot: Permission denied' }, hiddenApps: true, do: async (p) => { await SCENES.settings.do(p); await p.mouse.move(200, 500); await p.mouse.wheel({ deltaY: 4000 }); await wait(400); } },
  'settings-large': { font: 1.3, do: (p) => SCENES.settings.do(p) },
  'changes': { do: async (p) => { await p.evaluate(() => window.__bus('bar:sheet', { appId: null, mode: 'recent' })); await wait(700); } },
};

fs.mkdirSync(outDir, { recursive: true });
const { open, close, problems } = await openStage();
const jobs = Object.entries(SCENES)
  .filter(([name]) => !only.length || only.some((o) => name === o || (o.endsWith('*') && name.startsWith(o.slice(0, -1)))))
  .flatMap(([name, scene]) => [false, true].map((dark) => [name, scene, dark]));
// A few at a time: each page is small, and every one believes it has the focus.
await Promise.all([0, 1, 2, 3].map(async () => {
  for (let job; (job = jobs.shift()); ) {
    const [name, scene, dark] = job;
    const id = `${name}-${dark ? 'dark' : 'light'}`;
    const page = await open(id, scene, dark);
    const act = scene.do;
    await wait(900);
    try { if (act) await act(page); } catch (e) { problems.push(`${id}: ${e.message}`); }
    await wait(300);
    await page.screenshot({ path: path.join(outDir, `${id}.png`) });
    await page.close();
  }
}));
await close();
console.log([...new Set(problems)].slice(0, 12).join('\n') || 'no errors');
process.exit(0);
