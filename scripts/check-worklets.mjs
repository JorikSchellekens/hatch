// Fails if UI-thread code anywhere in this repo calls a plain JS function.
// The rule itself is in hatchd/src/worklets.mjs, which hatchd also runs on
// every mini-app before a change goes live (SPEC 4.4).
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { findWorkletProblems, workletProblemText } from '../hatchd/src/worklets.mjs';

const require = createRequire(import.meta.url);
const ts = require('typescript');

const ROOTS = ['app/src', 'packages/kit/src', 'apps-default', 'examples'];
const files = [];
function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.(ts|tsx)$/.test(e.name) && !e.name.endsWith('.d.ts')) files.push(path.resolve(p));
  }
}
for (const r of ROOTS) walk(r);

const program = ts.createProgram(files, {
  jsx: ts.JsxEmit.ReactJSX,
  allowJs: false,
  noEmit: true,
  skipLibCheck: true,
  noResolve: false,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  module: ts.ModuleKind.ESNext,
  target: ts.ScriptTarget.ES2022,
});
const own = new Set(files);
const { roots, problems } = findWorkletProblems(ts, program, (f) => own.has(path.resolve(f)));
if (problems.length) {
  for (const p of problems) console.error(workletProblemText(p, path.relative(process.cwd(), p.file)));
  process.exit(1);
}
console.log(`worklets ok: ${roots} UI-thread functions in ${files.length} files`);
