// What Hatch did and where the time went, from a journal (hatchd/src/journal.mjs):
//   adb pull /sdcard/Hatch/logs/journal.jsonl && bun scripts/journal.mjs journal.jsonl
// Prints how things ended, why some failed, and each phase of the turns (median, p90, share of the total).
import fs from 'node:fs';

const file = process.argv[2];
if (!file) (console.error('usage: bun scripts/journal.mjs <journal.jsonl>'), process.exit(1));
const lines = fs.readFileSync(file, 'utf8').split('\n').flatMap((l) => {
  try {
    return [JSON.parse(l)];
  } catch {
    return [];
  }
});
if (!lines.length) (console.error('no lines'), process.exit(1));
const at = (xs, q) => xs.toSorted((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))];
const count = (key) => Object.entries(lines.reduce((m, l) => ((k) => (k ? { ...m, [k]: (m[k] ?? 0) + 1 } : m))(key(l)), {})).sort((a, b) => b[1] - a[1]);
console.log(`${lines.length} lines, ${new Date(lines[0].t).toISOString()} to ${new Date(lines.at(-1).t).toISOString()}\n`);
for (const [k, n] of count((l) => `${l.kind} ${l.outcome}`)) console.log(`${String(n).padStart(6)}  ${k}`);
console.log('\nWhy:');
for (const [k, n] of count((l) => l.code && `${l.kind} ${l.code}`)) console.log(`${String(n).padStart(6)}  ${k}`);
const turns = lines.filter((l) => l.phases && l.kind === 'turn');
const total = turns.reduce((n, l) => n + l.ms, 0);
console.log(`\n${turns.length} turns with times (ms):\n\n| Phase | Turns with it | Median | p90 | Share of all time |\n|---|---|---|---|---|`);
for (const p of [...new Set(turns.flatMap((l) => Object.keys(l.phases)))]) {
  const xs = turns.flatMap((l) => (p in l.phases ? [l.phases[p]] : []));
  console.log(`| ${p} | ${xs.length} | ${at(xs, 0.5)} | ${at(xs, 0.9)} | ${((100 * xs.reduce((a, b) => a + b, 0)) / total).toFixed(1)}% |`);
}
const waits = lines.filter((l) => l.kind === 'shown').map((l) => l.waitedMs);
const early = turns.flatMap((l) => (l.shown ? [l.shown] : []));
if (early.length) console.log(`| on screen after | ${early.length} | ${at(early, 0.5)} | ${at(early, 0.9)} | |`);
if (turns.length) console.log(`| total | ${turns.length} | ${at(turns.map((l) => l.ms), 0.5)} | ${at(turns.map((l) => l.ms), 0.9)} | 100% |`);
if (waits.length) console.log(`\n${waits.length} builds waited for a calm moment: median ${at(waits, 0.5)} ms, p90 ${at(waits, 0.9)} ms`);
const knobs = lines.filter((l) => l.kind === 'knob' && l.outcome === 'done').map((l) => l.ms);
if (knobs.length) console.log(`\n${knobs.length} knobs turned without Claude: median ${at(knobs, 0.5)} ms, p90 ${at(knobs, 0.9)} ms`);
