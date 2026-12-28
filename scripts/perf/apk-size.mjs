#!/usr/bin/env bun
// What is in an APK, by part, against the ceilings below:
//
//   bun scripts/perf/apk-size.mjs hatch.apk            the table; fails when a part is over
//   bun scripts/perf/apk-size.mjs before.apk after.apk what changed
//
// CI runs it on every release build. A part over its ceiling is a decision, not an accident:
// make it smaller, or raise the number here in the same commit and say why.
import fs from 'node:fs';

// MB (10^6) in the file. Ceilings are build 399 (2026-12-18) plus about 3%. Lower them after each cut.
const PARTS = [
  ['native libraries', /^lib\//, 100.5],
  ['classes (dex)', /^classes\d*\.dex$/, 67.5],
  ['React bundle', /^assets\/index\.android\.bundle$/, 6.1],
  ['engine (hatchd)', /^assets\/engine-v2\//, 5.1],
  ['data engine (Bare)', /^assets\/bare\//, 4.2],
  ['app copier frameworks', /^frameworks\//, 2.5],
  ['Termux engine', /^assets\/engine\//, 0.3],
  ['other assets', /^assets\//, null],
  ['resources', /^(res\/|resources\.arsc$)/, null],
  ['everything else', /./, null],
];
const TOTAL = 192.5;

/** Names and sizes from the zip's central directory. */
export function entries(buf) {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not an APK');
  const list = [];
  let p = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0; n--) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('broken APK directory');
    const name = buf.readUInt16LE(p + 28);
    list.push({ name: buf.toString('utf8', p + 46, p + 46 + name), packed: buf.readUInt32LE(p + 20), raw: buf.readUInt32LE(p + 24) });
    p += 46 + name + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return list;
}

export function parts(list) {
  const sums = Object.fromEntries(PARTS.map(([what]) => [what, { packed: 0, raw: 0 }]));
  for (const e of list) {
    const s = sums[PARTS.find(([, re]) => re.test(e.name))[0]];
    s.packed += e.packed;
    s.raw += e.raw;
  }
  return sums;
}

if (import.meta.main) {
  const files = process.argv.slice(2);
  if (!files.length || files.length > 2) (console.error('usage: apk-size.mjs APK [AFTER.apk]'), process.exit(2));
  const mb = (b) => (b / 1e6).toFixed(1);
  const read = files.map((f) => ({ parts: parts(entries(fs.readFileSync(f))), total: fs.statSync(f).size }));
  const last = read.at(-1);
  const over = [];
  console.log(files.length === 2 ? '| Part | Before MB | After MB | Change |\n|---|---|---|---|' : '| Part | In the APK, MB | Unpacked, MB | Ceiling |\n|---|---|---|---|');
  for (const [what, , max] of [...PARTS, ['whole file', null, TOTAL]]) {
    const size = (r) => (what === 'whole file' ? r.total : r.parts[what].packed);
    const now = size(last);
    if (max != null && now / 1e6 > max) over.push(what);
    if (files.length === 2) console.log(`| ${what} | ${mb(size(read[0]))} | ${mb(now)} | ${mb(now - size(read[0]))} |`);
    else console.log(`| ${what} | ${mb(now)} | ${what === 'whole file' ? '-' : mb(last.parts[what].raw)} | ${max ?? '-'} |`);
  }
  if (over.length) {
    console.error(`Over the ceiling: ${over.join(', ')} (scripts/perf/apk-size.mjs).`);
    process.exit(1);
  }
}
