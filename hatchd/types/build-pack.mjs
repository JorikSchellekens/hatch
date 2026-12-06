#!/usr/bin/env node
// Builds the type pack hatchd's typecheck uses (hatchd/src/typecheck.mjs):
// one JSON file with every .d.ts (and package.json) TypeScript reads to check
// a mini-app against sdk/kit.d.ts, sdk/hatch.d.ts and the host's libraries.
// Paths in the pack are virtual, under /hatch-types/, so the phone needs
// no node_modules.
//
// It records what TypeScript actually touches while checking a probe file that
// imports every host module (hatchd/bundler/externals.json), so the pack holds
// exactly what a check can need, and nothing else.
//
//   node hatchd/types/build-pack.mjs <out.json>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import externalsJson from '../bundler/externals.json' with { type: 'json' };

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const out = process.argv[2];
if (!out) {
  console.error('usage: build-pack.mjs <out.json>');
  process.exit(2);
}

export const VROOT = '/hatch-types';
const tsLib = path.dirname(ts.sys.resolvePath(fileURLToPath(import.meta.resolve('typescript'))));

// The probe: every host module, so their types are in the pack.
const probeDir = fs.mkdtempSync(path.join(repo, 'node_modules', '.hatch-probe-'));
const probe = path.join(probeDir, 'probe.tsx');
fs.writeFileSync(
  probe,
  externalsJson.modules
    .filter((m) => m !== 'hatch' && m !== '@hatch/kit')
    .map((m, i) => `import * as m${i} from '${m}';\nvoid m${i};`)
    .join('\n') + "\nimport * as kit from '@hatch/kit';\nimport hatch from 'hatch';\nvoid kit; void hatch;\n"
);

const options = {
  strict: true,
  jsx: ts.JsxEmit.ReactJSX,
  target: ts.ScriptTarget.ES2020,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  noEmit: true,
  skipLibCheck: true,
  types: [],
};

const touched = new Set();
const host = ts.createCompilerHost(options);
const keep = (f) => {
  const r = path.resolve(f);
  if (r.startsWith(path.join(repo, 'node_modules') + path.sep) || r.startsWith(tsLib + path.sep) || r.startsWith(path.join(repo, 'sdk') + path.sep)) touched.add(r);
};
const readFile = host.readFile.bind(host);
host.readFile = (f) => {
  const t = readFile(f);
  if (t !== undefined) keep(f);
  return t;
};
const program = ts.createProgram({
  rootNames: [path.join(repo, 'sdk/kit.d.ts'), path.join(repo, 'sdk/hatch.d.ts'), probe],
  options,
  host,
});
const diags = ts.getPreEmitDiagnostics(program).filter((d) => d.file?.fileName === probe);
fs.rmSync(probeDir, { recursive: true, force: true });
for (const sf of program.getSourceFiles()) keep(sf.fileName);
if (diags.length) {
  console.error(ts.formatDiagnostics(diags.slice(0, 10), { getCanonicalFileName: (f) => f, getCurrentDirectory: () => repo, getNewLine: () => '\n' }));
  process.exit(1);
}

// Virtual layout: node_modules/... and sdk/... under VROOT; TypeScript's own
// lib.*.d.ts under VROOT/lib.
const files = {};
let bytes = 0;
for (const f of [...touched].sort()) {
  if (f.endsWith(path.sep + 'probe.tsx')) continue;
  let v;
  if (f.startsWith(tsLib + path.sep)) v = `${VROOT}/lib/${path.relative(tsLib, f)}`;
  else v = `${VROOT}/${path.relative(repo, f).split(path.sep).join('/')}`;
  const text = fs.readFileSync(f, 'utf8');
  files[v] = text;
  bytes += text.length;
}
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ v: 1, typescript: ts.version, files }));
console.log(`type pack: ${Object.keys(files).length} files, ${bytes} chars -> ${out} (${fs.statSync(out).size} bytes)`);
