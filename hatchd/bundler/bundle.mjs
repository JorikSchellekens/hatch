// Mini-app bundler shared by the build scripts (Mac, CI) and hatchd (phone, A2).
// esbuild bundles <app>/index.tsx into <app>/dist/app.js as a CommonJS function
// body. Host-supplied modules (externals.json) stay as require() calls. Files
// that use worklets or Reanimated hooks also go through Babel with the
// react-native-worklets plugin, at the same version the host runs.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
// Babel and its plugins load at the first build, not when hatchd starts: they
// were most of hatchd's own module loading (Mac, 2026-12-10, median of 12
// starts to ready: node 227 -> 159 ms, the v2 one-file bun build 254 -> 221 ms;
// the phone needs measuring). Import specifiers, not
// require.resolve paths, so `bun build` still puts them in the v2 engine's one
// file (hatchd/build-v2.mjs).
let babelTools = null;
function loadBabel() {
  babelTools ??= Promise.all([
    import('@babel/core'),
    import('react-native-worklets/plugin/index.js'),
    import('@babel/plugin-transform-block-scoping'),
  ]).then(([core, worklets, blockScoping]) => ({
    babel: core.default ?? core,
    workletsPlugin: worklets.default ?? worklets,
    blockScopingPlugin: blockScoping.default ?? blockScoping,
  }));
  return babelTools;
}
import externalsJson from './externals.json' with { type: 'json' };
import workerExternalsJson from './worker-externals.json' with { type: 'json' };

export const externals = externalsJson.modules;
const externalSet = new Set(externals);

// Hermes compiles bundle source at runtime; keep syntax conservative.
const TARGET = 'es2020';
const WORKLET_HINT = /['"]worklet['"]|useAnimated|useDerivedValue|useFrameCallback|useScrollViewOffset|runOnUI|scheduleOnUI|runOnJS|scheduleOnRN|withTiming|withSpring|withDecay|Gesture\.|useEvent|createWorkletRuntime/;

// Keep the compiler warm through successive checks in a turn. The daemon can
// otherwise keep the esbuild child alive indefinitely after the last edit.
const COMPILER_IDLE_MS = 30_000;
let activeBuilds = 0;
let compilerIdle = null;

async function build(options) {
  clearTimeout(compilerIdle);
  activeBuilds += 1;
  try {
    // Worklet transforms run inside build's onLoad callbacks and use the same service.
    return await esbuild.build(options);
  } finally {
    activeBuilds -= 1;
    if (activeBuilds === 0) {
      compilerIdle = setTimeout(() => {
        compilerIdle = null;
        esbuild.stop().catch(() => {});
      }, COMPILER_IDLE_MS);
      compilerIdle.unref();
    }
  }
}

function isExternal(spec) {
  if (externalSet.has(spec)) return true;
  // Deep imports of an external package (e.g. "react-native-reanimated/src/...") are also host-owned.
  return externals.some((e) => spec.startsWith(e + '/'));
}

const hostExternals = {
  name: 'hatch-externals',
  setup(build) {
    build.onResolve({ filter: /^[^./]/ }, (args) => {
      if (isExternal(args.path)) return { path: args.path, external: true };
      return undefined;
    });
  },
};

const workletTransform = (stats) => ({
  name: 'hatch-worklets',
  setup(build) {
    build.onLoad({ filter: /\.[cm]?[jt]sx?$/ }, async (args) => {
      if (args.path.includes(`${path.sep}node_modules${path.sep}`)) return undefined;
      const source = await fs.promises.readFile(args.path, 'utf8');
      if (!WORKLET_HINT.test(source)) return undefined;
      const ext = path.extname(args.path).slice(1);
      const loader = ext.startsWith('ts') ? (ext.endsWith('x') ? 'tsx' : 'ts') : ext.endsWith('x') ? 'jsx' : 'js';
      // Strip TS/JSX first so worklet code strings captured by the plugin are plain JS.
      const stripped = await esbuild.transform(source, {
        loader,
        format: 'esm',
        jsx: 'automatic',
        jsxDev: true,
        target: TARGET,
        sourcefile: path.relative(build.initialOptions.absWorkingDir || process.cwd(), args.path),
      });
      const { babel, workletsPlugin } = await loadBabel();
      const out = await babel.transformAsync(stripped.code, {
        filename: args.path,
        babelrc: false,
        configFile: false,
        sourceType: 'module',
        // Release mode: no dev-only stack details (which reference `global`),
        // no version stamps, no source maps in the worklet init data.
        envName: 'production',
        plugins: [[workletsPlugin, {}]],
      });
      stats.workletFiles.push(path.relative(build.initialOptions.absWorkingDir || process.cwd(), args.path));
      return { contents: out.code, loader: 'js', resolveDir: path.dirname(args.path) };
    });
  },
});

/**
 * A build failure as plain lines: `file:line:col: what` for each error, with
 * the source line and esbuild's notes ("originally declared here"). A
 * Transform failure inside the worklet plugin is unwrapped to the error in the
 * app's own file. Never an empty message: a failure must always say what
 * failed (the update merge showed "could not be built:" with nothing after it).
 */
export function buildErrorText(e, appDir, cwd = appDir) {
  const where = (loc) => {
    if (!loc?.file) return '';
    const file = path.isAbsolute(loc.file) ? loc.file : path.resolve(cwd, loc.file);
    const rel = path.relative(appDir, file);
    return `${rel.startsWith('..') ? path.basename(file) : rel}:${loc.line}:${loc.column}: `;
  };
  const lines = [];
  const add = (m) => {
    const inner = m?.detail?.errors;
    if (Array.isArray(inner) && inner.length) return inner.forEach(add);
    let text = String(m?.text || '').trim();
    // A plugin error whose text is esbuild's own "Transform failed ... file:l:c: ERROR: what".
    text = text.replace(/^Transform failed with \d+ errors?:\n/, '').replace(/^(\S+:\d+:\d+): ERROR: /, '');
    lines.push(`${where(m?.location)}${text || 'unknown error'}`);
    if (m?.location?.lineText) lines.push(`    ${m.location.lineText.split('\n')[0].trim()}`);
    for (const n of m?.notes || []) if (n?.text && !/came from the "onLoad" callback|is considered to be an ECMAScript module/.test(n.text)) lines.push(`  note: ${where(n.location)}${n.text}`);
  };
  if (Array.isArray(e?.errors) && e.errors.length) e.errors.slice(0, 8).forEach(add);
  const text = lines.join('\n').trim() || String(e?.message || '').trim() || String(e || '').trim();
  return text || `${e?.name || 'Error'} with no message`;
}

function buildError(e, appDir, cwd) {
  const err = new Error(buildErrorText(e, appDir, cwd));
  err.errors = e?.errors;
  return err;
}

/**
 * Bundle one app folder. Writes dist/app.js only if the build succeeds, so a
 * broken edit never replaces a working bundle (SPEC 6.2). `verify(code)` may
 * resolve {ok:false, error} to reject a bundle that built but is not usable.
 */
export async function bundleApp(appDir, { minify = false, verify, banner, dryRun = false } = {}) {
  const t0 = Date.now();
  const manifest = JSON.parse(fs.readFileSync(path.join(appDir, 'app.json'), 'utf8'));
  const entry = path.join(appDir, manifest.entry || 'index.tsx');
  const stats = { workletFiles: [] };
  // On Android, esbuild cannot resolve anything when its working folder is
  // under /sdcard or /storage (measured on the S22: "Could not resolve" for
  // the entry itself). Absolute paths there work from any other working
  // folder, so build from the engine's home instead.
  const cwd = /^\/(sdcard|storage)\//.test(appDir) ? process.env.HOME || os.tmpdir() : appDir;
  let result;
  try {
    result = await build({
      entryPoints: [entry],
      absWorkingDir: cwd,
      bundle: true,
      write: false,
      format: 'cjs',
      platform: 'neutral',
      mainFields: ['react-native', 'browser', 'module', 'main'],
      conditions: ['react-native'],
      target: TARGET,
      jsx: 'automatic',
      // jsxDev passes {fileName, lineNumber, columnNumber} for every element to
      // react/jsx-dev-runtime. The host's runtime hands it to kit components as
      // `hatchSource`, so point-at can tell Claude where the element is (SPEC 4.0).
      jsxDev: true,
      minify,
      legalComments: 'none',
      define: { 'process.env.NODE_ENV': '"production"', __DEV__: 'false' },
      plugins: [hostExternals, workletTransform(stats)],
      logLevel: 'silent',
    });
  } catch (e) {
    throw buildError(e, appDir, cwd);
  }
  // Hermes compiles bundle text at runtime (new Function), and that compiler
  // does not give let/const per-iteration bindings in loops: closures created
  // in a loop all see the last value. esbuild's own interop helper (__copyProps)
  // depends on that, so every named import resolved to the last export.
  // Lower block scoping to var + closures, as Metro's preset does for Hermes.
  const { babel, blockScopingPlugin } = await loadBabel();
  const lowered = await babel.transformAsync(result.outputFiles[0].text, {
    babelrc: false,
    configFile: false,
    sourceType: 'script',
    compact: minify,
    plugins: [blockScopingPlugin],
  });
  // `banner` (one comment line) lets the host tell hatchd which build it rendered.
  const code = banner ? `${banner}\n${lowered.code}` : lowered.code;
  // Optional check before anything is written (hatchd's smoke check).
  if (verify) {
    const v = await verify(code);
    if (v && !v.ok) throw new Error(v.error);
  }
  // The app's own worker (app.json "worker"), for Hatch's Bare process.
  const worker = manifest.worker ? await buildWorker(appDir, manifest.worker, { cwd, minify }) : null;
  // dryRun (Claude's hatch check tool): build and check, but write nothing, so nothing goes live.
  if (dryRun) return { ms: Date.now() - t0, bytes: Buffer.byteLength(code), workletFiles: stats.workletFiles, workerBytes: worker ? Buffer.byteLength(worker) : 0 };
  const distDir = path.join(appDir, 'dist');
  fs.mkdirSync(distDir, { recursive: true });
  if (worker) {
    const wtmp = path.join(distDir, '.worker.js.tmp');
    fs.writeFileSync(wtmp, worker);
    fs.renameSync(wtmp, path.join(distDir, 'worker.js'));
  }
  const tmp = path.join(distDir, '.app.js.tmp');
  fs.writeFileSync(tmp, code);
  fs.renameSync(tmp, path.join(distDir, 'app.js'));
  return { ms: Date.now() - t0, bytes: Buffer.byteLength(code), workletFiles: stats.workletFiles, workerBytes: worker ? Buffer.byteLength(worker) : 0 };
}

// ---- workers (sdk/miniapp-CLAUDE.md "Workers") ----
// A worker runs in Hatch's Bare process with real sockets. It is CommonJS for
// Bare (V8: no Hermes limits), Node-flavoured: Node builtins and the libraries
// Hatch ships (worker-externals.json) stay require() calls that the Bare process
// answers; pure-JS npm packages the app installed are bundled in.
const workerExternalSet = new Set(workerExternalsJson.modules);
const workerExternals = {
  name: 'hatch-worker-externals',
  setup(build) {
    build.onResolve({ filter: /^[^./]/ }, (args) => {
      if (workerExternalSet.has(args.path)) return { path: args.path, external: true };
      const pkg = args.path.split('/')[0];
      if (workerExternalSet.has(pkg) && !args.path.startsWith('@')) return { path: args.path, external: true };
      return undefined;
    });
  },
};

export async function buildWorker(appDir, workerFile, { cwd = appDir, minify = false } = {}) {
  const result = await build({
    entryPoints: [path.join(appDir, workerFile)],
    absWorkingDir: cwd,
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    mainFields: ['module', 'main'],
    conditions: ['node', 'import', 'require'],
    target: 'es2022',
    minify,
    legalComments: 'none',
    plugins: [workerExternals],
    logLevel: 'silent',
  });
  return result.outputFiles[0].text;
}

// CLI: node hatchd/bundler/bundle.mjs <appDir> [<appDir> ...]
// (Only when run as bundle.mjs itself: inside the single-file hatchd build,
// import.meta.url is hatchd.js, which is also argv[1].)
const self = fileURLToPath(import.meta.url);
if (process.argv[1] && path.basename(self) === 'bundle.mjs' && self === path.resolve(process.argv[1])) {
  const dirs = process.argv.slice(2);
  if (!dirs.length) {
    console.error('usage: bundle.mjs <appDir>...');
    process.exit(2);
  }
  for (const d of dirs) {
    try {
      const r = await bundleApp(path.resolve(d));
      console.log(`${path.basename(d)}: ${r.bytes} bytes in ${r.ms} ms${r.workletFiles.length ? `, worklets: ${r.workletFiles.join(', ')}` : ''}`);
    } catch (e) {
      console.error(`${path.basename(d)}: ${e.message}`);
      process.exitCode = 1;
    }
  }
}
