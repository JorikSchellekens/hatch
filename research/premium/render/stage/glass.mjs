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
  if (look === 'solid') return wait(900);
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
/** What is done to the app, and the prototype's name for the same moment. */
const STATES = {
  home: [async () => {}, 'home'],
  rise: [(p) => p.evaluate(() => { const m = window.__sheet.sheetMotion(), at = m.at.value; m.height.value = 0; m.pin.value = 1; m.list.value = 1; m.moving.value = 1; m.pull.value = { kind: 'rise', y: 800, p: 0, from: at.rest }; window.__sheet.drag(m, 800 - 260); }), 'rise'],
  full: [full, 'list'],
  scrolled: [async (p) => { await full(p); await wait(400); await p.evaluate(() => { const s = [...document.querySelectorAll('div')].filter((e) => e.scrollHeight > e.clientHeight + 200 && /auto|scroll/.test(getComputedStyle(e).overflowY)).pop(); if (s) s.scrollTop = 150; }); }, 'scrolled'],
  ready: [type(''), 'open'],
  person: [type('ana'), null],
  find: [type('ca'), 'results'],
  yours: [async (p) => { await full(p); await wait(400); await p.evaluate(() => window.__sheet.setSaid({ yours: true })); }, 'mine'],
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
  make: [type('a list of films my friends told me to watch'), null],
};
async function studies(jobs) {
  const b = await browser();
  const page = await b.newPage();
  const study = pathToFileURL(path.resolve(process.env.STUDY || path.join(path.dirname(fileURLToPath(import.meta.url)), '../../../../design/next/glass/hatch/drawer.html'))).href;
  for (const j of jobs) {
    if (!STATES[j.state][1]) continue;
    await page.setViewport({ width: 412, height: 892, deviceScaleFactor: 2 });
    await page.goto(`${study}?still=${STATES[j.state][1]}&wall=${j.photo}&theme=${j.dark ? 'dark' : 'light'}&dpr=2${look === 'solid' ? '&solid=1' : ''}`, { waitUntil: 'load' });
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
  const page = await open(j.id, { material: look, photo: j.photo, font, state: STATES[j.state][2] }, j.dark);
  try {
    await still(page);
    await STATES[j.state][0](page);
    await still(page);
    if (look !== 'solid') {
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
