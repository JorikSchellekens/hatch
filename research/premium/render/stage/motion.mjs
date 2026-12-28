#!/usr/bin/env node
// Hatch's motion, off the phone: the real components with real springs, on a clock this script
// steps by hand. So every frame is exact, however slow the machine.
//
//   node research/premium/render/stage/motion.mjs <outDir> [name ...]
//
// Writes <outDir>/<name>.png (a strip: chosen moments, ms since the touch) and <name>.mp4 at
// 60 frames a second. Not a measure of speed on a phone: what moves where, and whether it jumps.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStage } from './stage.mjs';

const [outDir, ...only] = process.argv.slice(2);
if (!outDir) throw new Error('usage: motion.mjs <outDir> [name ...]');
fs.mkdirSync(outDir, { recursive: true });
const FRAME = 1000 / 60;
/** A CSS-style cubic bezier at x. */
const bez = (a, b, c, d, x) => { const at = (p, q, t) => 3 * p * t * (1 - t) ** 2 + 3 * q * t * t * (1 - t) + t ** 3; let lo = 0, hi = 1; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; at(a, c, m) < x ? (lo = m) : (hi = m); } return at(b, d, lo); };

// The page's clock: real until freeze(), then only step() moves it.
const clock = () => {
  const real = { now: performance.now.bind(performance), date: Date, st: setTimeout.bind(window), si: setInterval.bind(window) };
  let frozen = null, id = 1; const base = real.date.now() - real.now(); const timers = new Map(); let rafs = new Map();
  const now = () => frozen ?? real.now();
  performance.now = now;
  window.Date = class extends real.date { constructor(...a) { if (a.length) super(...a); else super(base + now()); } static now() { return Math.round(base + now()); } };
  Object.defineProperty(Event.prototype, 'timeStamp', { get: now });
  window.setTimeout = (f, ms = 0, ...a) => { timers.set(id, { f: () => f(...a), at: now() + (+ms || 0) }); return id++; };
  window.setInterval = (f, ms = 0, ...a) => { timers.set(id, { f: () => f(...a), at: now() + (+ms || 1), every: Math.max(1, +ms || 1) }); return id++; };
  window.clearTimeout = window.clearInterval = (i) => timers.delete(i);
  window.requestAnimationFrame = (f) => { rafs.set(id, f); return id++; };
  window.cancelAnimationFrame = (i) => rafs.delete(i);
  const due = () => { for (const [i, t] of [...timers]) if (timers.has(i) && t.at <= now()) { if (t.every) t.at = now() + t.every; else timers.delete(i); try { t.f(); } catch (e) { console.error(e); } } };
  const frame = () => { const r = rafs; rafs = new Map(); r.forEach((f) => { try { f(now()); } catch (e) { console.error(e); } }); };
  real.si(() => { if (frozen == null) { due(); frame(); } }, 8);
  const breathe = () => new Promise((r) => real.st(r, 0));
  window.__clock = { freeze() { frozen = real.now(); }, async step(ms) { const end = frozen + ms; while (frozen < end - 0.01) { frozen = Math.min(end, frozen + 1000 / 60); due(); await breathe(); frame(); await breathe(); await breathe(); } } };
};

const stage = await openStage({ motion: true });
/** One recording: act, let time pass, and every frame is kept. */
async function record(name, { scene = {}, dark = false, setup, run, crop, pick }) {
  const page = await stage.open(name, scene, dark, clock);
  await new Promise((r) => setTimeout(r, 900));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-motion-'));
  const shots = [];
  let t = 0, zero = 0, rec = false;
  const step = async (ms) => {
    for (let left = ms; left > 0.01; left -= FRAME) {
      await page.evaluate((d) => window.__clock.step(d), FRAME);
      t += FRAME;
      if (rec) { const f = path.join(dir, `${String(shots.length).padStart(4, '0')}.png`); await page.screenshot({ path: f }); shots.push({ f, t: t - zero }); }
    }
  };
  const p = {
    page, step,
    async start() { rec = true; zero = t; const f = path.join(dir, '0000.png'); await page.screenshot({ path: f }); shots.push({ f, t: 0 }); },
    stop() { rec = false; },
    down: async (x, y) => { await page.mouse.move(x, y); await page.mouse.down(); },
    /** A finger from where it is to (x, y) in `ms`. */
    async drag(x0, y0, x, y, ms) { const n = Math.max(1, Math.round(ms / FRAME)); for (let i = 1; i <= n; i++) { await page.mouse.move(x0 + ((x - x0) * i) / n, y0 + ((y - y0) * i) / n); await step(FRAME); } },
    up: () => page.mouse.up(),
    say: (m) => page.evaluate((m) => { const last = [...window.__sent].reverse().find((x) => x.type === 'prompt'); window.__say({ requestId: last?.requestId, ...m }); }, m),
  };
  await page.evaluate(() => window.__clock.freeze());
  if (setup) await setup(p);
  await p.start();
  await run(p);
  await page.close();
  const at = pick.map((ms) => shots.reduce((a, b) => (Math.abs(b.t - ms) < Math.abs(a.t - ms) ? b : a)));
  const c = crop ? ['-crop', crop, '+repage'] : [];
  execFileSync('magick', ['montage', ...at.flatMap((s) => ['(', s.f, ...c, '-set', 'label', `${Math.round(s.t)} ms`, ')']), '-tile', `${at.length}x1`, '-geometry', `${crop ? 420 : 260}x+6+6`, '-pointsize', '22', '-background', '#e8e8e8', '-depth', '8', `PNG24:${path.join(outDir, `${name}.png`)}`]);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '60', '-i', path.join(dir, '%04d.png'), '-vf', 'scale=412:-2', '-pix_fmt', 'yuv420p', '-crf', '20', path.join(outDir, `${name}.mp4`)]);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(name, shots.length, 'frames');
}

const open = async (p) => { await p.down(206, 480); await p.drag(206, 480, 206, 200, 130); await p.up(); };
const BAR = '824x330+0+1454';
/** Taps the button that says this. */
const press = async (p, label) => { const at = await p.page.evaluate((l) => { const e = [...document.querySelectorAll('#root *')].filter((x) => x.getAttribute('aria-label') === l || (x.childElementCount === 0 && x.textContent.trim() === l)).pop(); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, label); await p.down(...at); await p.step(60); await p.up(); };
const typeSlowly = async (p, text) => { for (const c of text) { await p.page.keyboard.type(c); await p.step(33); } };
const MOVES = {
  // The whole first minute: said, allowed, signed in, being made. Android's settings page and Claude's
  // sign-in page come between (not drawn), and the download and Claude's own minutes are cut.
  'first-minute': { scene: { view: 'first', noFiles: true, loggedIn: false, notHome: true, denied: true, rules: 'none', layout: null, minis: ['swapshop', 'automations'], kept: {} }, pick: [0, 2600, 4300, 5900, 8200, 10800], run: async (p) => {
    await p.step(900); await press(p, 'Hold to talk or tap to type'); await p.page.evaluate(() => window.__keyboard(300)); await p.step(400);
    await typeSlowly(p, 'Films my friends told me to watch'); await p.step(500); await press(p, 'Send'); await p.page.evaluate(() => window.__keyboard(0)); await p.step(1800);
    await press(p, 'Allow the folder'); await p.step(1800);
    await press(p, 'Sign in'); await p.step(100); await p.say({ type: 'login', stage: 'done' }); await p.step(1200);
    await p.say({ type: 'started', appId: 'films', name: 'Films', isNew: true, summary: 'Sketching the list…', style: 'dispatch' }); await p.step(2400);
    await p.say({ type: 'tool', summary: 'Adding who said it…', step: true }); await p.step(1800);
  } },
  'icon-press': { crop: '412x330+0+1380', setup: async () => {}, pick: [0, 17, 33, 67, 117, 183, 250], run: async (p) => { await p.down(52, 764); await p.step(130); await p.page.mouse.move(52, 764); await p.drag(52, 764, 80, 764, 17); await p.step(170); await p.up(); } },
  'drawer-open': { pick: [0, 50, 100, 150, 200, 250, 300, 400, 500], run: async (p) => { await p.down(206, 480); await p.drag(206, 480, 206, 330, 250); await p.up(); await p.step(450); } },
  // Flicked shut, caught half way, thrown open again.
  'drawer-catch': { pick: [0, 100, 150, 183, 217, 250, 300, 350, 400, 600], setup: async (p) => { await open(p); await p.step(800); }, run: async (p) => { await p.down(206, 44); await p.drag(206, 44, 206, 150, 100); await p.up(); await p.step(50); await p.down(206, 560); await p.drag(206, 560, 206, 440, 150); await p.up(); await p.step(400); } },
  'bar-type': { crop: BAR, pick: [0, 17, 50, 83, 117, 167, 250, 350], run: async (p) => { await p.page.evaluate(() => window.__bus('bar:open', null)); await p.step(400); } },
  'bar-work': { crop: BAR, pick: [0, 50, 100, 200, 400, 700, 900, 1000, 1100, 1300], setup: async (p) => { await p.page.evaluate(() => window.__bus('bar:open', null)); await p.step(500); await p.page.keyboard.type('Make a water tracker'); await p.step(50); await p.page.keyboard.press('Enter'); await p.step(600); await p.say({ type: 'started', appId: 'water', name: 'Water', isNew: false, summary: 'Reading your app…', style: 'dispatch' }); await p.step(1500); }, run: async (p) => { await p.say({ type: 'tool', summary: 'Drawing the glass…', step: true, steps: ['Drawing the glass'] }); await p.step(600); await p.say({ type: 'choose', ask: 'a', question: 'Which app should be blue?', options: [{ pick: 'a', label: 'Trip split' }, { pick: 'b', label: 'Shopping list' }] }); await p.step(750); } },
  'bar-done': { crop: BAR, pick: [0, 200, 300, 350, 400, 500, 900, 1750, 1800, 1900, 2000, 2200], setup: async (p) => { await p.page.evaluate(() => window.__bus('bar:open', null)); await p.step(500); await p.page.keyboard.type('Make a water tracker'); await p.step(50); await p.page.keyboard.press('Enter'); await p.step(600); await p.say({ type: 'started', appId: 'home', name: 'Home', isNew: false, summary: 'Reading your app…', style: 'dispatch' }); await p.step(1500); }, run: async (p) => { await p.say({ type: 'done', appId: 'home', name: 'Home', style: 'dispatch', commit: 'abc', answer: '' }); await p.step(2800); } },
  // The keyboard comes up under the bar and goes again (grey: the stage's own, on Android's curves from tokens).
  keyboard: { pick: [0, 50, 100, 150, 200, 250, 350, 500, 567, 617, 667, 717, 767, 900], run: async (p) => { await p.page.evaluate(() => { const k = document.createElement('div'); k.style.cssText = 'position:fixed;left:0;right:0;height:300px;bottom:-300px;background:#cfd2d8;z-index:9'; document.body.append(k); window.__kb = k; window.__bus('bar:open', null); }); const move = async (up) => { await p.page.evaluate((h) => window.__keyboard(h), up ? 300 : 0); for (let i = 1; i <= 12; i++) { const e = up ? bez(0, 0, 0.2, 1, i / 12) : bez(0.4, 0, 1, 1, i / 12); await p.page.evaluate((b) => { window.__kb.style.bottom = `${b}px`; }, up ? -300 + 300 * e : -300 * e); await p.step(FRAME); } }; await p.step(50); await move(true); await p.step(250); await move(false); await p.step(250); } },
  // The conversation sheet opens; pulled down a little it comes back; flicked, it goes.
  sheet: { pick: [0, 50, 100, 150, 200, 300, 500, 600, 700, 900, 1050, 1100, 1150, 1250], run: async (p) => { await p.page.evaluate(() => window.__bus('bar:sheet', { appId: null, mode: 'recent' })); await p.step(500); const y = await p.page.evaluate(() => Math.min(...[...document.querySelectorAll('div')].map((d) => d.getBoundingClientRect()).filter((r) => Math.round(r.width) === 32 && Math.round(r.height) === 4 && r.top > 60).map((r) => r.top))); await p.down(206, y + 2); await p.drag(206, y + 2, 206, y + 72, 130); await p.step(100); await p.up(); await p.step(300); await p.down(206, y + 2); await p.drag(206, y + 2, 206, y + 122, 60); await p.up(); await p.step(300); } },
  // Held to talk, words arriving, let go: the words are reviewed and sent.
  'bar-listen': { crop: BAR, pick: [0, 200, 300, 350, 400, 500, 700, 900, 1100, 1150, 1200, 1300], run: async (p) => { const say = (e) => p.page.evaluate((e) => window.__emit('HatchVoice', 'onSpeech', { id: window.__holdId, ...e }), e); await p.down(206, 832); await p.step(500); await say({ type: 'partial', text: 'Make a' }); await p.step(200); await say({ type: 'partial', text: 'Make a water tracker' }); await p.step(350); await p.up(); await p.step(30); await say({ type: 'segment', text: 'Make a water tracker' }); await say({ type: 'end' }); await p.step(400); } },
  // Opened, then closed.
  folder: { pick: [0, 67, 83, 100, 117, 150, 217, 417, 467, 483, 500, 533, 567, 600, 700], run: async (p) => { await p.down(360, 522); await p.step(50); await p.up(); await p.step(350); await p.down(200, 800); await p.step(33); await p.up(); await p.step(400); } },
};
for (const [name, m] of Object.entries(MOVES)) {
  if (only.length && !only.includes(name)) continue;
  try { await record(name, m); } catch (e) { stage.problems.push(`${name}: ${e.stack}`); }
}
await stage.close();
console.log([...new Set(stage.problems)].slice(0, 10).join('\n') || 'no errors');
process.exit(0);
