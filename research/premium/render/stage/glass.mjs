#!/usr/bin/env node
// Home's real bar with the real glass (app/src/glass) at rest, pressed and open, on photographs.
//
//   node research/premium/render/stage/glass.mjs <outDir> [frost|optic|clear ...]
//
// Writes <outDir>/<material>-<state>-w<photo>-<light|dark>.png, and for frost sheet.jpg: each one
// beside the same moment of the study it was ported from (design/next/glass/frost). The shader, its values and the
// blurred copies are the ones a phone runs, in Skia itself; the compositing around them is Chrome's.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { browser } from '../render.mjs';
import { openStage } from './stage.mjs';

const [outDir, ...only] = process.argv.slice(2);
if (!outDir) throw new Error('usage: glass.mjs <outDir> [material ...]');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Waits until the glass is there and has stopped drawing. */
const still = async (p) => {
  await p.waitForFunction(() => window.__glassFrames > 0, { timeout: 30000 });
  for (let was = -1, n = 0; was !== n; ) { was = n; await wait(700); n = await p.evaluate(() => window.__glassFrames); }
};
const STATES = {
  home: async () => {},
  // The finger has just landed: what a longer hold starts (listening) is held back.
  press: async (p) => p.evaluate(() => { const later = window.setTimeout; window.setTimeout = (f, ms, ...a) => (ms > 100 ? 0 : later(f, ms, ...a)); window.__pan.onBegin({ x: 128, y: 28, absoluteX: 148, absoluteY: 832 }); window.__reaBus.forEach((f) => f()); }),
  open: async (p) => {
    await p.evaluate(() => window.__bus('bar:open', null));
    await wait(200);
    await p.evaluate(() => { const dark = matchMedia('(prefers-color-scheme: dark)').matches; const k = document.createElement('div'); k.style.cssText = `position:fixed;left:0;right:0;bottom:0;height:290px;background:${dark ? '#1c1d22' : '#e6e8ec'};z-index:9`; document.body.append(k); window.__keyboard(290); });
  },
};
/** The study's own pictures of the same moments, then both next to each other. */
async function sheet() {
  const b = await browser();
  const page = await b.newPage();
  const study = pathToFileURL(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../design/next/glass/frost/index.html')).href;
  const rows = [];
  for (const photo of [0, 1, 2]) for (const theme of ['dark', 'light']) for (const state of Object.keys(STATES)) {
    await page.setViewport({ width: 412, height: 892, deviceScaleFactor: 2 });
    await page.goto(`${study}?still=${state}&wall=${photo}&theme=${theme}&dpr=2`, { waitUntil: 'load' });
    await wait(1500);
    const f = `study-${state}-w${photo}-${theme}.png`;
    await page.screenshot({ path: path.join(outDir, f) });
    rows.push([`frost-${state}-w${photo}-${theme}.png`, f]);
  }
  const html = `<body style="margin:0;background:#777;display:grid;grid-template-columns:repeat(12,206px);gap:6px">${rows.map(([a, b]) => `<img width=206 src="${b}"><img width=206 src="${a}">`).join('')}`;
  fs.writeFileSync(path.join(outDir, 'sheet.html'), html);
  await page.setViewport({ width: 12 * 212, height: 3 * 452, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(path.resolve(outDir, 'sheet.html')).href, { waitUntil: 'load' });
  await page.screenshot({ path: path.join(outDir, 'sheet.jpg'), quality: 85 });
  fs.rmSync(path.join(outDir, 'sheet.html'));
}
fs.mkdirSync(outDir, { recursive: true });
const { open, close, problems } = await openStage();
const jobs = (only.length ? only : ['frost']).flatMap((material) => [0, 1, 2].flatMap((photo) => [false, true].flatMap((dark) => Object.keys(STATES).map((state) => ({ material, photo, dark, state })))));
let bad = 0;
await Promise.all([0, 1, 2].map(async () => {
  for (let j; (j = jobs.shift()); ) {
    const id = `${j.material}-${j.state}-w${j.photo}-${j.dark ? 'dark' : 'light'}`;
    const page = await open(id, { material: j.material, photo: j.photo }, j.dark);
    try {
      await still(page);
      await STATES[j.state](page);
      await still(page);
      const n = await page.evaluate(() => window.__glassFrames);
      await wait(1500);
      const more = (await page.evaluate(() => window.__glassFrames)) - n;
      if (more) problems.push(`${id}: drew ${more} frames while nothing moved`);
    } catch (e) { bad++; problems.push(`${id}: ${e.message}`); }
    await page.screenshot({ path: path.join(outDir, `${id}.png`) });
    await page.close();
  }
}));
if (!only.length || only.includes('frost')) await sheet();
await close();
console.log([...new Set(problems)].slice(0, 12).join('\n') || 'no errors');
process.exit(bad ? 1 : 0);
