// Check (a) before a change goes live: a TypeScript typecheck of the app
// against sdk/kit.d.ts, sdk/hatch.d.ts and the host's libraries (SPEC 4.4).
//
// The phone has no node_modules. TypeScript reads everything from a type pack
// (hatchd/types/build-pack.mjs): one JSON file with every .d.ts it can need,
// under the virtual folder /hatch-types. The app's own files (and a pure-JS
// npm package the app installed in its folder) come from the real disk.
//
// Parsed library files are kept between checks, so only the first check in a
// hatchd process pays for parsing the pack.
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { folder, readInside, realInside, written } from '../bundler/inside.mjs';
import { findWorkletProblems, workletProblemText } from './worklets.mjs';

const VROOT = '/hatch-types';

/** Where the pack is: HATCH_TYPES, else types.json next to hatchd (the v2 engine), else the repo build. */
function packPath() {
  if (process.env.HATCH_TYPES) return process.env.HATCH_TYPES;
  const beside = path.join(path.dirname(process.argv[1] || '.'), 'types.json');
  if (fs.existsSync(beside)) return beside;
  return null;
}

let pack = null; // { files: Map, dirs: Set }
let packError = null;
const sfCache = new Map(); // virtual file -> SourceFile

function loadPack() {
  if (pack || packError) return pack;
  const p = packPath();
  if (!p) {
    packError = 'no type pack';
    return null;
  }
  try {
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    const files = new Map(Object.entries(j.files));
    const dirs = new Set();
    for (const f of files.keys()) {
      let d = path.posix.dirname(f);
      while (d !== '/' && !dirs.has(d)) {
        dirs.add(d);
        d = path.posix.dirname(d);
      }
    }
    pack = { files, dirs };
  } catch (e) {
    packError = `type pack unreadable: ${e?.message || e}`;
  }
  return pack;
}

const OPTIONS = {
  strict: true,
  jsx: ts.JsxEmit.ReactJSX,
  target: ts.ScriptTarget.ES2020,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  noEmit: true,
  skipLibCheck: true,
  allowJs: false,
  resolveJsonModule: true,
  types: [],
  typeRoots: [],
  // Host modules resolve into the pack; anything else falls back to the
  // app's own node_modules on disk.
  paths: { '*': [`${VROOT}/node_modules/*`, `${VROOT}/node_modules/@types/*`] },
};

/**
 * Diagnostics that are not the app's fault, or that the other checks report
 * better: unknown modules are the bundler's and the smoke check's job (they
 * name what Hatch has), and deep imports into a host package may simply be
 * missing from the pack.
 */
const IGNORED = new Set([2307, 7016, 2792]);

function isVirtual(f) {
  return f === VROOT || f.startsWith(VROOT + '/');
}

function makeHost(p, appDir) {
  const real = ts.createCompilerHost(OPTIONS);
  // On disk only the app's own folder exists: types of any other file would show in the errors.
  const root = folder(appDir);
  const read = (f) => {
    try {
      return readInside(root, f).toString('utf8');
    } catch {
      return undefined;
    }
  };
  const there = (f, has) => {
    try {
      return written(root, f) && !!realInside(root, f) && has(f);
    } catch {
      return false;
    }
  };
  return {
    ...real,
    getDefaultLibLocation: () => `${VROOT}/lib`,
    getDefaultLibFileName: (o) => `${VROOT}/lib/${ts.getDefaultLibFileName(o)}`,
    fileExists: (f) => (isVirtual(f) ? p.files.has(f) : there(f, real.fileExists)),
    directoryExists: (d) => (isVirtual(d) ? d === VROOT || p.dirs.has(d.replace(/\/$/, '')) : there(d, real.directoryExists)),
    readFile: (f) => (isVirtual(f) ? p.files.get(f) : read(f)),
    realpath: (f) => (isVirtual(f) ? f : real.realpath ? real.realpath(f) : f),
    getDirectories: (d) => (isVirtual(d) ? [] : there(d, () => true) ? real.getDirectories(d) : []),
    getSourceFile(f, lang, onError) {
      if (!isVirtual(f)) {
        const own = read(f);
        return own === undefined ? undefined : ts.createSourceFile(f, own, lang);
      }
      const hit = sfCache.get(f);
      if (hit) return hit;
      const text = p.files.get(f);
      if (text === undefined) return undefined;
      const sf = ts.createSourceFile(f, text, lang, false);
      sfCache.set(f, sf);
      return sf;
    },
    writeFile: () => {},
  };
}

/**
 * Checks (a) and (b) on one app folder, on one TypeScript program:
 *   {typecheck: {ok, errors, text} | {skipped}, worklets: {ok, text} | {skipped}, ms}
 * `text` is what Claude is told ("index.tsx:12:5 TS2322 ..."), at most `max` lines.
 */
export function checkAppSources(appDir, { entry = 'index.tsx', max = 20 } = {}) {
  const t0 = Date.now();
  const p = loadPack();
  if (!p) return { typecheck: { skipped: packError }, worklets: { skipped: packError }, ms: 0 };
  const entryPath = path.join(appDir, entry);
  if (!fs.existsSync(entryPath)) return { typecheck: { skipped: 'no entry file' }, worklets: { skipped: 'no entry file' }, ms: 0 };
  const program = ts.createProgram({
    rootNames: [`${VROOT}/sdk/kit.d.ts`, `${VROOT}/sdk/hatch.d.ts`, entryPath],
    options: OPTIONS,
    host: makeHost(p, appDir),
  });
  const own = (f) => !isVirtual(f) && !f.includes(`${path.sep}node_modules${path.sep}`) && path.resolve(f).startsWith(path.resolve(appDir) + path.sep);
  const diags = [];
  for (const sf of program.getSourceFiles()) {
    if (!own(sf.fileName)) continue;
    diags.push(...program.getSyntacticDiagnostics(sf), ...program.getSemanticDiagnostics(sf));
  }
  const errors = diags
    .filter((d) => d.category === ts.DiagnosticCategory.Error && !IGNORED.has(d.code))
    .map((d) => {
      const pos = d.file && d.start != null ? d.file.getLineAndCharacterOfPosition(d.start) : { line: 0, character: 0 };
      return {
        file: d.file ? path.relative(appDir, d.file.fileName) : '',
        line: pos.line + 1,
        col: pos.character + 1,
        code: d.code,
        message: ts.flattenDiagnosticMessageText(d.messageText, ' ').slice(0, 300),
      };
    });
  const clip = (lines, n) => (lines.length > max ? [...lines.slice(0, max), `(${lines.length - max} more)`] : lines).join('\n');
  const typecheck = errors.length
    ? { ok: false, errors: errors.length, text: clip(errors.map((e) => `${e.file}:${e.line}:${e.col} TS${e.code} ${e.message}`)) }
    : { ok: true };
  let worklets;
  try {
    const { problems } = findWorkletProblems(ts, program, own);
    worklets = problems.length
      ? { ok: false, errors: problems.length, text: clip(problems.map((w) => workletProblemText(w, path.relative(appDir, w.file)))) }
      : { ok: true };
  } catch (e) {
    worklets = { skipped: `worklet check failed: ${e?.message || e}` };
  }
  return { typecheck, worklets, ms: Date.now() - t0 };
}

/** Frees the parsed library files (tests; or when memory matters more than speed). */
export function dropTypeCache() {
  sfCache.clear();
}
