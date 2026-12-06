#!/usr/bin/env node
// Render check for the kit's EmptyState (owner report 2026-12-06: in Deep Focus
// a decorative line crossed the title and body like strikethrough). Renders
// fixtures/empty-state off device (react-native-web, see render.mjs) at narrow
// and phone widths, at font scale 1 and 2, and fails if any illustration shape
// overlaps the words or leaves its box.
//
//   node research/premium/render/emptyState.check.mjs [outDir]
//
// Needs chrome-headless-shell (see render.mjs). Pictures go to outDir.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, VIEWPORT } from './render.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-empty-'));
const web = path.join(outDir, 'web');
await build(path.join(here, 'fixtures/empty-state'), web);

const rootMods = path.resolve(here, '../../../node_modules');
const vi = path.join(rootMods, '@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts');
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const f = u.startsWith('/vi/') ? path.join(vi, u.slice(4)) : u.startsWith('/fonts/') ? path.join(here, 'fonts', u.slice(7)) : path.join(web, u === '/' ? 'index.html' : u);
  if (!fs.existsSync(f)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : f.endsWith('.js') ? 'text/javascript' : 'application/octet-stream' }).end(fs.readFileSync(f));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

const base = path.join(os.homedir(), '.cache/puppeteer/chrome-headless-shell');
const exe = fs
  .readdirSync(base)
  .map((v) => path.join(base, v, 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell'))
  .find((p) => fs.existsSync(p));
const puppeteer = (await import(path.join(here, 'node_modules/puppeteer-core/lib/puppeteer/puppeteer-core.js'))).default;
const browser = await puppeteer.launch({ executablePath: exe, headless: 'shell', args: ['--no-first-run', '--hide-scrollbars'] });

const problems = [];
try {
  for (const width of [280, 320, VIEWPORT.width]) {
    for (const scale of [1, 2]) {
      const page = await browser.newPage();
      await page.setViewport({ width, height: 2400, deviceScaleFactor: 1 });
      await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'networkidle0', timeout: 20000 });
      // Font scale: every text in the empty states grows (Android "font size" setting).
      if (scale !== 1) {
        await page.addStyleTag({ content: `[data-testid=hatch-empty-text] > [dir] { font-size: ${scale * 100}% !important; line-height: normal !important; }` });
      }
      await page.evaluate(() => document.fonts.ready);
      await new Promise((r) => setTimeout(r, 400));
      const found = await page.evaluate(() => {
        const out = [];
        const R = (el) => el.getBoundingClientRect();
        const hit = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
        const arts = [...document.querySelectorAll('[data-testid=hatch-empty-art]')];
        const texts = [...document.querySelectorAll('[data-testid=hatch-empty-text]')];
        if (texts.length !== 3) out.push(`expected 3 empty states, found ${texts.length}`);
        // Every visible thing drawn outside the words, inside an empty state, must miss the words.
        for (const tx of texts) {
          const state = tx.parentElement;
          const words = [...tx.querySelectorAll('*')].filter((e) => e.childElementCount === 0 && e.textContent.trim()).map(R);
          for (const el of state.querySelectorAll('*')) {
            if (tx.contains(el) || el.contains(tx)) continue;
            const r = R(el);
            if (!r.width || !r.height) continue;
            for (const w of words) if (hit(r, w)) out.push(`shape ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)} overlaps text at ${Math.round(w.top)}`);
          }
        }
        for (const a of arts) {
          const box = R(a);
          if (getComputedStyle(a).overflow !== 'hidden') out.push('art box does not clip');
          for (const el of a.querySelectorAll('*')) {
            const r = R(el);
            if (r.left < box.left - 0.5 || r.top < box.top - 0.5 || r.right > box.right + 0.5 || r.bottom > box.bottom + 0.5) out.push('a shape leaves the art box');
          }
          const tx = a.parentElement.querySelector('[data-testid=hatch-empty-text]');
          if (tx && R(tx).top < box.bottom) out.push('words start above the end of the art');
        }
        return out;
      });
      const shot = path.join(outDir, `empty-${width}-x${scale}.png`);
      await page.screenshot({ path: shot, fullPage: true });
      for (const p of found) problems.push(`${width} dp, font x${scale}: ${p}`);
      await page.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`EmptyState: no overlap at 280/320/${VIEWPORT.width} dp, font x1 and x2 (pictures in ${outDir})`);
