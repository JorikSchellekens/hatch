#!/usr/bin/env bun
// Sheet of free icons (research, not shipped): 6 full icons and 6 glyph icons, each
// through hatchd's own pipeline (hatchd/src/glyph.mjs refreshGlyph: sanitize, mode,
// resvg, preview), at 48 and 96 px on a light and a dark wallpaper.
//
//   bun research/premium/free-icons/sheet.mjs
//
// The previews are hatchd's .hatch/icon.png (192 px, squircle), the picture Claude
// reads; the phone draws the same pixels (full) or the same recipe (glyph) with the
// system's mask. The sheet itself is an SVG rendered by resvg. Writes sheet-light.png
// and sheet-dark.png next to this file, and prints each icon's notes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-wasm';
import { refreshGlyph } from '../../../hatchd/src/glyph.mjs';
import { loadRenderer } from '../../../hatchd/src/iconart.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
if (!(await loadRenderer())) throw new Error('resvg did not load');

const ROWS = [
  ['full', 'pomodoro', 'Pomodoro', '#D9433B'],
  ['full', 'budget', 'Budget', '#2E9E62'],
  ['full', 'sleep', 'Sleep', '#5B3FA8'],
  ['full', 'word', 'Word a Day', '#7A2E1F'],
  ['full', 'plants', 'Plants', '#3F8F4E'],
  ['full', 'weather', 'Weather', '#2F7BE0'],
  ['glyph', 'trip-split', 'Trip Split', '#2E7D5B'],
  ['glyph', 'chores', 'Chores', '#B07A2E'],
  ['glyph', 'automations', 'Automations', '#7A5AF8'],
  ['glyph', 'group-chat', 'Group Chat', '#3A7CA5'],
  ['glyph', 'stopwatch-stroke', 'Stopwatch (strokes)', '#D9433B'],
  ['glyph', 'monogram-text', 'Reader (text)', '#1F8F8A'],
];

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-free-icons-'));
const cells = [];
for (const [kind, file, name, color] of ROWS) {
  const dir = path.join(root, 'apps', file);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'app.json'), JSON.stringify({ name, color }));
  fs.copyFileSync(path.join(here, 'samples', kind, `${file}.svg`), path.join(dir, 'icon.svg'));
  const r = await refreshGlyph(dir, root);
  if (!r?.ok) throw new Error(`${file}: ${r?.problems}`);
  const how = r.mode === 'full' ? 'full icon' : r.mask ? 'glyph, mask' : 'glyph, paths';
  console.log(`${name.padEnd(22)} ${how.padEnd(12)} ${r.notes.length ? r.notes.join(' | ') : 'no notes'}`);
  cells.push({ name, how, png: fs.readFileSync(path.join(dir, '.hatch', 'icon.png')).toString('base64') });
}

const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
function sheet(dark) {
  const W = 760, rowH = 116, top = 64, colW = 380;
  const bg = dark ? '#17181b' : '#efece6', fg = dark ? '#e8e8ea' : '#222222', sub = dark ? '#9a9aa0' : '#6b6b6b';
  const H = top + 6 * rowH + 24;
  let body = `<rect width="${W}" height="${H}" fill="${bg}"/>`;
  body += `<text x="24" y="34" font-size="17" font-weight="bold" fill="${fg}">Free icons, ${dark ? 'dark' : 'light'} wallpaper: 48 and 96 px, hatchd's render</text>`;
  body += `<text x="24" y="56" font-size="12" fill="${sub}">Left: full icons (the SVG is the whole icon). Right: glyphs on the Hatch tile (the default).</text>`;
  cells.forEach((c, i) => {
    const col = i < 6 ? 0 : 1, row = i % 6;
    const x = 24 + col * colW, y = top + row * rowH + 8;
    const img = `data:image/png;base64,${c.png}`;
    body += `<image href="${img}" x="${x}" y="${y + 24}" width="48" height="48"/>`;
    body += `<image href="${img}" x="${x + 64}" y="${y}" width="96" height="96"/>`;
    body += `<text x="${x + 176}" y="${y + 44}" font-size="14" font-weight="bold" fill="${fg}">${esc(c.name)}</text>`;
    body += `<text x="${x + 176}" y="${y + 64}" font-size="12" fill="${sub}">${esc(c.how)}</text>`;
  });
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>`, W };
}

const font = ['/System/Library/Fonts/Supplemental/Arial.ttf', '/System/Library/Fonts/Supplemental/Arial Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].filter((f) => fs.existsSync(f));
for (const dark of [false, true]) {
  const { svg, W } = sheet(dark);
  const r = new Resvg(svg, { fitTo: { mode: 'width', value: W * 2 }, font: { loadSystemFonts: false, fontBuffers: font.map((f) => new Uint8Array(fs.readFileSync(f))), defaultFontFamily: 'Arial', sansSerifFamily: 'Arial' } });
  const out = path.join(here, `sheet-${dark ? 'dark' : 'light'}.png`);
  fs.writeFileSync(out, r.render().asPng());
  console.log(out);
}
