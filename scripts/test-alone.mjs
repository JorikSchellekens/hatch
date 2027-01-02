#!/usr/bin/env node
// Runs `bun test` over folders so that no test file can change another one.
//
//   node scripts/test-alone.mjs packages/kit/test app/src/runtime/test
//
// bun runs all files in one process, in the order the disk lists them, and mock.module() stays for
// every file after it. That order differs between a Mac and CI, so a file could pass here and fail or
// hang there. Files that mock a module run in a process of their own; the others run together, once.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const LIMIT_MS = 120_000; // the whole shared run takes about 30 s on CI
const ATONCE = 2;

const files = process.argv.slice(2).flatMap((dir) =>
  fs.readdirSync(dir, { recursive: true }).filter((f) => /\.test\.tsx?$/.test(f)).map((f) => path.join(dir, f)));
if (!files.length) throw new Error('usage: test-alone.mjs <folder> [folder ...]: no test files found');
files.sort();
const mocks = files.filter((f) => /\bmock\.module\(/.test(fs.readFileSync(f, 'utf8')));
const together = files.filter((f) => !mocks.includes(f));

/** One bun process; resolves with what it printed and whether it passed. */
const run = (list) => new Promise((resolve) => {
  const p = spawn('bun', ['test', ...list.map((f) => `./${f}`)], { stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  let late = false;
  p.stdout.on('data', (d) => (out += d));
  p.stderr.on('data', (d) => (out += d));
  const timer = setTimeout(() => { late = true; p.kill('SIGKILL'); }, LIMIT_MS);
  p.on('error', (e) => { clearTimeout(timer); resolve({ list, ok: false, out: String(e), late }); });
  p.on('close', (code) => { clearTimeout(timer); resolve({ list, ok: code === 0, out, late }); });
});

const todo = [together, ...mocks.map((f) => [f])].filter((l) => l.length);
const count = { pass: 0, fail: 0 };
const bad = [];
await Promise.all(Array.from({ length: ATONCE }, async () => {
  for (let list; (list = todo.shift()); ) {
    const r = await run(list);
    for (const k of ['pass', 'fail']) count[k] += Number(r.out.match(new RegExp(`^\\s*(\\d+) ${k}$`, 'm'))?.[1] ?? 0);
    if (r.ok) continue;
    const name = list.length === 1 ? list[0] : `${list.length} files together`;
    bad.push(name);
    console.log(r.out);
    console.log(r.late ? `STOPPED after ${LIMIT_MS / 1000} s: ${name}. The last file named above is where it hung.` : `FAILED: ${name}`);
  }
}));
console.log(`${count.pass} pass, ${count.fail} fail, ${files.length} files, ${mocks.length} of them alone`);
if (bad.length) process.exit(1);
