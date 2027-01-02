#!/usr/bin/env node
// Home's real sheet with the real glass (app/src/glass, app/src/sheet) at every height, on photographs,
// each one beside the same moment of the prototype (design/next/glass/hatch/drawer.html).
//
//   node research/premium/render/stage/glass.mjs <outDir> [--states home,rise,full] [--walls 0,1] [--themes dark,light] [--look frost|solid] [--font 2]
//
// Writes <outDir>/<state>-w<photo>-<theme>.png, study-*.png and sheet.jpg (study left, app right). The
// shader, its values and the blurred copies are the ones a phone runs, in Skia itself; the
// compositing around them is Chrome's, and nothing here says how fast a phone is.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { browser } from '../render.mjs';
import { openStage } from './stage.mjs';

const args = process.argv.slice(2);
const outDir = args[0];
if (!outDir || outDir.startsWith('--')) throw new Error('usage: glass.mjs <outDir> [--states a,b] [--walls 0,1] [--themes dark,light] [--look frost|solid] [--font 1]');
const arg = (name, d) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : d);
const list = (name, d) => arg(name, d).split(',');
const look = arg('look', 'frost');
const font = Number(arg('font', '1'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Waits until nothing draws any more (without glass: a moment). */
const still = async (p) => {
  if (look === 'solid' || !(await p.evaluate(() => !window.__SCENE.noFiles && window.__SCENE.view !== 'app'))) return wait(900);
  await p.waitForFunction(() => window.__glassFrames > 0, { timeout: 30000 });
  for (let was = -1, n = 0; was !== n; ) { was = n; await wait(700); n = await p.evaluate(() => window.__glassFrames); }
};
const full = (p) => p.evaluate(() => window.__sheet.go('full'));
const type = (words) => async (p) => {
  await p.evaluate(() => window.__bus('bar:open', null));
  await wait(300);
  await p.evaluate(() => { const dark = matchMedia('(prefers-color-scheme: dark)').matches; const k = document.createElement('div'); k.style.cssText = `position:fixed;left:0;right:0;bottom:0;height:264px;background:${dark ? '#1c1d22' : '#e6e8ec'};z-index:9`; document.body.append(k); window.__keyboard(264); });
  await wait(300);
  if (words) await p.keyboard.type(words);
};
/** A finger on home: down on what is called `name`, held, and moved on through `path` (x, y, ms to wait there). */
const hold = (name, ...path) => async (p) => {
  const at = await p.evaluate((n) => { const e = [...document.querySelectorAll('[aria-label]')].find((x) => x.getAttribute('aria-label').startsWith(n) && x.contains(document.elementFromPoint(x.getBoundingClientRect().x + x.getBoundingClientRect().width / 2, x.getBoundingClientRect().y + 30))); if (!e) throw new Error(`no ${n} to hold`); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 30 }; }, name);
  await p.mouse.move(at.x, at.y); await p.mouse.down(); await wait(600);
  for (const [x, y, ms] of path) { await p.mouse.move(x, y, { steps: 6 }); await wait(ms ?? 400); }
};
/** A tap where the folder just made stands. */
const tapOn = async (p) => { const at = await p.evaluate(() => { const r = [...document.querySelectorAll('[aria-label]')].filter((e) => /folder|Folder|Lists/.test(e.getAttribute('aria-label')) && e.getBoundingClientRect().width > 30).map((e) => e.getBoundingClientRect())[0]; return [r.x + r.width / 2, r.y + 30]; }); await p.mouse.click(...at); };
const bottom = (p) => p.evaluate(() => { const s = [...document.querySelectorAll('div')].filter((e) => e.scrollHeight > e.clientHeight + 8 && /auto|scroll/.test(getComputedStyle(e).overflowY)).pop(); if (s) s.scrollTop = 1e4; });
const inPlace = (words) => async (p) => { await wait(1500); await full(p); await wait(500); await p.evaluate((w) => [...document.querySelectorAll('[role=button]')].findLast((e) => e.textContent.startsWith(w))?.click(), words); await wait(700); };
/** hatchd, played: a message about the newest request. */
const say = async (p, m) => { await p.evaluate((m) => { const last = [...window.__sent].reverse().find((x) => x.type === 'prompt'); if (m.type === 'done') (window.__chat ??= []).push({ kind: 'turn', requestId: last.requestId, prompt: last.text, answer: m.answer, status: 'done', commit: m.commit ?? null, t: Date.now(), steps: [] }); window.__say({ requestId: last?.requestId, ...m }); }, m); await wait(300); };
const ask = async (p, words, appId = null) => { await p.evaluate((id) => window.__bus('bar:open', id), appId); await wait(400); await p.keyboard.type(words); await p.keyboard.press('Enter'); await wait(300); };
const press = async (p, words) => { const at = await p.evaluate((l) => { const r = [...document.querySelectorAll('[role=button],[aria-label]')].filter((e) => e.textContent.trim() === l || e.getAttribute('aria-label') === l).pop()?.getBoundingClientRect(); return r && [r.x + r.width / 2, r.y + r.height / 2]; }, words); if (!at) throw new Error(`no "${words}"`); await p.mouse.click(...at); await wait(500); };
const inSplit = { appId: 'trip-split', name: 'Trip Split' };
const change = async (p) => { await ask(p, 'bigger buttons', 'trip-split'); await say(p, { type: 'started', ...inSplit, isNew: false, summary: 'Reading your app…', style: 'dispatch' }); await say(p, { type: 'tool', summary: 'Changing the buttons…', step: true, steps: ['Reading your app', 'Changing the buttons'] }); };
const answer = async (p) => { await ask(p, 'how long do I boil an egg'); await say(p, { type: 'started', appId: 'home', name: 'Home', isNew: false, summary: 'Thinking…', style: 'chat' }); await say(p, { type: 'done', appId: 'home', style: 'chat', answer: 'Seven minutes for a firm yolk, five and a half for a soft one. Start counting when the water boils again.' }); await wait(900); };
const APP = { view: 'app' };
const FINGER = { finger: true };
/** A phone in use: backup on, a second phone, the server connected. */
const LIVED = { lived: true, update: { installed: 1, available: null, state: 'idle' }, backup: { on: true, kind: 'drive', place: 'Google Drive', hasCode: true, lastAt: new Date().setHours(3, 12, 0, 0) } };
/** What is done to the app, the prototype's name for the same moment, a test state, and another scene than home. */
const STATES = {
  home: [async () => {}, 'home'],
  rise: [(p) => p.evaluate(() => { const m = window.__sheet.sheetMotion(), at = m.at.value; m.height.value = 0; m.pin.value = 1; m.list.value = 1; m.moving.value = 1; m.pull.value = { kind: 'rise', y: 800, p: 0, from: at.rest }; window.__sheet.drag(m, 800 - 260); }), 'rise'],
  full: [full, 'list'],
  scrolled: [async (p) => { await full(p); await wait(400); await p.evaluate(() => { const s = [...document.querySelectorAll('div')].filter((e) => e.scrollHeight > e.clientHeight + 200 && /auto|scroll/.test(getComputedStyle(e).overflowY)).pop(); if (s) s.scrollTop = 150; }); }, 'scrolled'],
  ready: [type(''), 'open'],
  person: [type('ana'), null],
  find: [type('ca'), 'results'],
  yours: [async (p) => { await full(p); await wait(400); await p.evaluate(() => window.__sheet.setSaid({ yours: true })); }, 'mine'],
  // The finger itself, on whatever home there is (HOME_APP=<folder>): up over home, and a tap on the field.
  swipe: [async (p) => { await p.mouse.move(200, 560); await p.mouse.down(); await p.mouse.move(200, 180, { steps: 12 }); await p.mouse.up(); await wait(1200); }, 'list', undefined, FINGER],
  tap: [async (p) => { await p.mouse.click(180, 832); await wait(900); }, 'field', undefined, FINGER],
  tapca: [async (p) => { await p.mouse.click(180, 832); await wait(700); await p.keyboard.type('ca'); await wait(500); }, 'results', undefined, FINGER],
  // Two lines in the field at rest: the microphone was not allowed.
  nomic: [async (p) => { await p.evaluate(() => { const after = window.setTimeout; window.setTimeout = (f, ms, ...a) => (ms === 3000 ? 0 : after(f, ms, ...a)); document.querySelector('[aria-label^="Talk. Hold"]').click(); }); await wait(900); }, null, undefined, { mic: false }],
  // One press on home (sheet/over): the menu, dragging on from it, over another icon.
  menu: [hold('Trip Split'), 'menu'],
  drag: [hold('Mail', [90, 560, 200], [156, 470, 700]), 'drag'],
  into: [hold('Mail', [200, 500, 200], [256, 517, 1200]), 'into'],
  // Let go over another icon: a folder, and the first tap on it opens it. Home closes it, and the first tap after that opens it again.
  folded: [async (p) => { await hold('Shopping List', [300, 419, 700], [256, 419, 30])(p); await p.mouse.up(); await wait(900); }, null],
  foldedtap: [async (p) => { await STATES.folded[0](p); await tapOn(p); await wait(900); }, null],
  foldedhome: [async (p) => { await STATES.foldedtap[0](p); await p.evaluate(() => window.__emit('HatchLauncher', 'onHomePressed', { alreadyOnHome: true })); await wait(60); await tapOn(p); await wait(900); }, null],
  setagain: [async (p) => { await STATES.set[0](p); await p.evaluate(() => window.__emit('HatchLauncher', 'onHomePressed', {})); await wait(900); await STATES.set[0](p); }, 'set'],
  fold: [async (p) => { const at = await p.evaluate(() => { const r = [...document.querySelectorAll('[aria-label]')].find((e) => /^Listening/.test(e.getAttribute('aria-label'))).getBoundingClientRect(); return [r.x + r.width / 2, r.y + 30]; }); await p.mouse.click(...at); await wait(600); }, 'fold'],
  listmenu: [async (p) => { await full(p); await wait(600); if (font === 1) return hold('Clock')(p); await p.mouse.move(60, 408); await p.mouse.down(); await wait(700); }, 'listmenu'],
  // Settings: as they open, pulled up, and one page of each kind.
  set: [async (p) => { await p.mouse.move(200, 250); await p.mouse.down(); await wait(800); await p.mouse.up(); await wait(900); }, 'set'],
  setlow: [() => wait(1500), 'set', 'settings', LIVED], // not by the finger: with large text an icon stands there
  setfull: [async (p) => { await wait(1200); await full(p); await wait(800); }, 'pg&p=set&up=300', 'settings', LIVED],
  ...Object.fromEntries([['Home screen', 'home', null], ['Automations', 'autos', 'autos'], ['Backup', 'backup', 'backup'], ['My phones', 'phones', 'phones'], ['Reaching friends', 'friends', 'friends'], ['What Hatch may do', 'may', 'may'], ['Your Android apps', 'android', null], ['Claude', 'claude', 'claude'], ['About', 'about', 'about']].map(([t, id, study]) => [`set-${id}`, [async (p) => { await wait(1200); await p.evaluate((n) => [...document.querySelectorAll('[role=button]')].findLast((e) => e.textContent.startsWith(n))?.click(), t); await wait(900); }, study && `pg&p=set&d=${study}`, 'settings', LIVED]])),
  rename: [async (p) => { await p.evaluate(() => window.__over.askName({ title: 'Rename Trip Split', name: 'Trip Split', onName(n) { console.log('named', n); } })); await wait(1200); await p.keyboard.type('Lis'); await wait(500); }, 'rename'],
  removed: [async (p) => { await p.evaluate(() => window.__over.note('Carpool removed', () => { window.__undone = true; }, 'Carpool')); await wait(500); }, 'undo'],
  // Without an account: finding works, and a wish asks for one (engine/testState.ts gives the state).
  signin: [type('a list of films'), null, 'signin'],
  working: [async () => {}, null, 'working'],
  done: [(p) => wait(1600), null, 'done'],
  error: [async () => {}, null, 'error'],
  limit: [async () => {}, null, 'limit'],
  // The example page: as it opens, pulled up, and one level deeper.
  page: [() => wait(1200), null, 'page'],
  pageup: [async (p) => { await wait(1200); await full(p); }, null, 'page'],
  deeper: [async (p) => { await wait(1200); await p.evaluate(() => [...document.querySelectorAll('[role=button]')].find((e) => e.textContent === 'See its past')?.click()); }, null, 'page'],
  // A thing's place, as it opens, two versions back, pulled up, and its pages.
  place: [() => wait(1500), 'thing', 'place'],
  placeback: [async (p) => { await wait(1500); await p.evaluate(() => { document.querySelector('[role=slider] div').scrollLeft = 300; }); await wait(300); }, 'thing&v=2', 'place'],
  placeup: [async (p) => { await wait(1500); await full(p); }, 'thing&up=1', 'place'],
  placeend: [async (p) => { await wait(1500); await full(p); await wait(500); await bottom(p); }, 'thing&up=900', 'place'],
  said: [inPlace('What you said'), 'pg&p=thing&d=said&k=split', 'place'],
  people: [inPlace('People'), 'pg&p=thing&d=people&k=split', 'place'],
  person: [async (p) => { await inPlace('People')(p); await p.evaluate(() => [...document.querySelectorAll('[role=button]')].find((e) => e.textContent.startsWith('Tomas'))?.click()); await wait(300); }, null, 'place'],
  uses: [inPlace('What it can use'), 'pg&p=thing&d=uses&k=split', 'place'],
  autos: [inPlace('Automations'), 'pg&p=thing&d=autos&k=split', 'place'],
  send: [inPlace('Send to a friend'), 'pg&p=thing&d=send&k=split', 'place'],
  making: [() => wait(1500), 'placemk', 'making'],
  snag: [() => wait(1500), 'placesn', 'snag'],
  // Inside an app: awake, asleep, working, asleep while working, changed, a question, talking about it.
  app: [async () => {}, 'app&at=1', undefined, APP],
  // Its place, pulled up from the field; then all of it, and a page of it.
  appplace: [async (p) => { await p.evaluate(() => window.__bus('bar:sheet', { appId: 'trip-split', mode: 'history' })); await wait(1500); }, null, undefined, APP],
  appwatch: [async (p) => { await change(p); await STATES.appplace[0](p); }, null, undefined, APP],
  apppeople: [async (p) => { await STATES.appplace[0](p); await p.evaluate(() => [...document.querySelectorAll('[role=button]')].find((e) => e.textContent.startsWith('People'))?.click()); await wait(900); }, null, undefined, APP],
  appadd: [async (p) => { await p.evaluate(() => window.__bus('bar:sheet', { appId: 'trip-split', target: 'trip-split', mode: 'people', group: 'g' })); await wait(1500); }, null, undefined, APP],
  appmark: [() => wait(4200), 'app&at=5', undefined, APP],
  appwork: [change, 'appnote&at=1', undefined, APP],
  appworkmark: [async (p) => { await change(p); await wait(4200); }, null, undefined, APP],
  appdone: [async (p) => { await change(p); await say(p, { type: 'done', ...inSplit, style: 'dispatch', commit: 'abc', answer: '' }); await wait(700); }, 'appnote', undefined, APP],
  appfield: [async (p) => { await p.evaluate(() => window.__bus('bar:open', 'trip-split')); await wait(600); }, 'appfield', undefined, APP],
  apptalk: [async (p) => { await ask(p, 'who owes me', 'trip-split'); await say(p, { type: 'started', ...inSplit, isNew: false, summary: 'Reading…', style: 'chat' }); await say(p, { type: 'done', ...inSplit, style: 'chat', answer: 'Ana owes you 24 euros, and Ben is even.' }); await wait(1200); }, null, undefined, APP],
  appask: [async (p) => { await change(p); await say(p, { type: 'choose', ask: 'a', question: 'Also change Home?', options: [{ pick: 'yes', label: 'Yes' }, { pick: 'no', label: 'No' }] }); await wait(900); }, null, undefined, APP],
  applimit: [async (p) => { await change(p); await say(p, { type: 'needs', kind: 'limit', detail: { resetsAt: Date.now() + 7200e3 } }); await wait(500); }, null, undefined, APP],
  applimitpage: [async (p) => { await STATES.applimit[0](p); await p.evaluate(() => [...document.querySelectorAll('[role=button]')].find((e) => /needs a break/.test(e.getAttribute('aria-label') ?? ''))?.click()); await wait(900); }, null, undefined, APP],
  // A picture with a wish, and the words you say.
  picture: [async (p) => { await type('')(p); await press(p, 'Add a picture'); await p.keyboard.type('what is this tree'); await wait(400); }, 'pic'],
  hear: [() => wait(1200), 'hear', 'hear'],
  // Answers and what you asked, on home's sheet.
  talk: [answer, 'talk'],
  talk2: [async (p) => { await answer(p); await ask(p, 'and hard ones?'); await wait(500); }, 'talk&two'],
  ask: [async () => {}, null, 'choosing'],
  asked: [async (p) => { await p.evaluate(() => window.__bus('bar:sheet', { appId: null, mode: 'recent' })); await wait(1200); }, null],
  make: [type('a list of films my friends told me to watch'), null],
};
// The first minute, invitations: a view of its own (stage.mjs), beside index.html's own still.
const WISH = { 'hatch.goal.v1': JSON.stringify({ kind: 'wish', text: 'A habit tracker for my daily habits', idea: false, id: 'w1' }) };
const tap = (word) => async (p) => { await wait(500); await p.evaluate((w) => [...document.querySelectorAll('[role=button]')].find((e) => e.textContent.trim() === w)?.click(), word); };
const START = {
  first: [async () => {}, 'first', { noFiles: true }],
  firstfolder: [async () => {}, 'first&p=folder', { noFiles: true, kept: WISH }],
  firstsignin: [async () => {}, 'first&p=signin', { kept: WISH }],
  firstpale: [async () => {}, null, { noFiles: true, paleWall: true }],
  firsttype: [async (p) => { await wait(500); await p.evaluate(() => document.querySelector('[aria-label="Anything you like"]')?.click()); await type('A list of films my friends told me to watch')(p); }, null, { noFiles: true }],
  firstlink: [async () => {}, null, { noFiles: true, link: { name: 'Chores', from: 'Sam', group: 'Flat 3' } }],
  firstready: [tap('Sign in'), null, { kept: WISH, offline: true, engine: { phase: 'downloading', progress: { bytes: 84e6, total: 214e6, fraction: 0.39 } } }],
  firstspace: [async () => {}, null, { kept: WISH, offline: true, engine: { phase: 'failed', reason: 'storage', detail: 'need 580 MB, have 212 MB' } }],
  firstbrowser: [async (p) => { await tap('Sign in')(p); await wait(300); await p.evaluate(() => window.__say({ type: 'login', stage: 'url', url: 'https://example.com/' })); }, null, { kept: WISH }],
};
for (const [k, [act, study, scene]] of Object.entries(START)) STATES[k] = [act, study, undefined, { view: 'first', loggedIn: false, ...scene }];
const settle = () => wait(2000);
for (const [k, act, invite] of [
  ['join', settle, {}], ['joinas', settle, { guess: 'Ana', known: false }], ['joinbusy', settle, { step: 'waiting' }], ['joinnobody', settle, { step: 'nobody' }],
  ['joinname', async (p) => { await settle(); await type('Ana')(p); }, {}], ['joinaside', async (p) => { await settle(); await p.mouse.click(196, 120); }, {}],
  ['try', settle, { kind: 'app', known: false }], ['trybusy', settle, { kind: 'app', known: false, step: 'fetching', percent: 40, size: 412e3 }],
]) STATES[k] = [act, null, undefined, { cards: true, invite }];
async function studies(jobs) {
  const b = await browser();
  const page = await b.newPage();
  const hatch = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../../design/next/glass/hatch');
  const study = (j) => pathToFileURL(path.resolve(process.env.STUDY || path.join(hatch, STATES[j.state][3] || /^(thing|pg|place|talk|pic|hear|undo)/.test(STATES[j.state][1]) ? 'index.html' : 'drawer.html'))).href;
  for (const j of jobs) {
    if (!STATES[j.state][1]) continue;
    await page.setViewport({ width: 412, height: 892, deviceScaleFactor: 2 });
    await page.goto(`${study(j)}?still=${STATES[j.state][1]}&wall=${j.photo}&theme=${j.dark ? 'dark' : 'light'}&dpr=2${look === 'solid' || STATES[j.state][3]?.view === 'app' ? '&solid=1' : ''}${font > 1 ? `&text=${font}` : ''}`, { waitUntil: 'load' });
    await wait(1500);
    await page.screenshot({ path: path.join(outDir, `study-${j.id}.png`) });
  }
  const html = `<body style="margin:0;background:#777;display:grid;grid-template-columns:repeat(8,309px);gap:6px">${jobs.map(({ id }) => `<img width=309 src="study-${id}.png"><img width=309 src="${id}.png">`).join('')}`;
  fs.writeFileSync(path.join(outDir, 'sheet.html'), html);
  await page.setViewport({ width: 8 * 315, height: Math.ceil(jobs.length / 4) * 675, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(path.resolve(outDir, 'sheet.html')).href, { waitUntil: 'load' });
  await page.screenshot({ path: path.join(outDir, 'sheet.jpg'), quality: 85 });
  fs.rmSync(path.join(outDir, 'sheet.html'));
}
fs.mkdirSync(outDir, { recursive: true });
const { open, close, problems } = await openStage();
const jobs = list('walls', '0').map(Number).flatMap((photo) => list('themes', 'dark').flatMap((theme) => list('states', Object.keys(STATES).join()).map((state) => ({ id: `${state}-w${photo}-${theme}`, photo, dark: theme === 'dark', state }))));
let bad = 0;
for (const j of jobs) {
  const page = await open(j.id, { material: look, photo: j.photo, font, state: STATES[j.state][2], together: true, ...STATES[j.state][3] }, j.dark);
  try {
    await still(page);
    await STATES[j.state][0](page);
    await still(page);
    if (look !== 'solid' && !STATES[j.state][3]?.noFiles && STATES[j.state][3]?.view !== 'app') {
      const n = await page.evaluate(() => window.__glassFrames);
      await wait(1200);
      const more = (await page.evaluate(() => window.__glassFrames)) - n;
      if (more) problems.push(`${j.id}: drew ${more} frames while nothing moved`);
    }
  } catch (e) { bad++; problems.push(`${j.id}: ${e.message}`); }
  await page.screenshot({ path: path.join(outDir, `${j.id}.png`) });
  await page.close();
}
await studies(jobs);
await close();
console.log([...new Set(problems)].slice(0, 12).join('\n') || 'no errors');
process.exit(bad ? 1 : 0);
