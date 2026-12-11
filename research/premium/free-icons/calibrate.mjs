#!/usr/bin/env bun
// Measures the full-icon advice metrics (hatchd/src/iconart.mjs fullMetrics) on the
// sample icons, to set ADVICE: every samples/full icon should pass, every
// samples/weak icon should trip the note its name says.
//
//   bun research/premium/free-icons/calibrate.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADVICE, fullAdvice, loadRenderer, renderSquare, sanitize } from '../../../hatchd/src/iconart.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
if (!(await loadRenderer())) throw new Error('resvg did not load');
const r3 = (v) => (typeof v === 'number' ? +v.toFixed(3) : v);
console.log('thresholds', ADVICE);
for (const kind of ['full', 'weak']) {
  for (const f of fs.readdirSync(path.join(here, 'samples', kind)).sort()) {
    const { svg } = sanitize(fs.readFileSync(path.join(here, 'samples', kind, f), 'utf8'));
    const { rgba } = renderSquare(svg, 192);
    const { notes, metrics } = fullAdvice(rgba, 192, svg);
    console.log(`${kind}/${f}`.padEnd(26), JSON.stringify(Object.fromEntries(Object.entries(metrics).map(([k, v]) => [k, r3(v)]))), notes.length ? `-> ${notes.length} note(s): ${notes.map((n) => n.slice(0, 48)).join(' | ')}` : '-> no notes');
  }
}
