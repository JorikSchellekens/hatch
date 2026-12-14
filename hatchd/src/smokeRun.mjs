// The process that evaluates a bundle for the smoke check (smoke.mjs starts one
// per check and kills it when it takes too long). The bundle never runs in this
// process's own JavaScript engine: it runs in QuickJS compiled to WebAssembly.
//
// Why that is a wall: WebAssembly code can only touch its own memory and call the
// functions it imports. This build of QuickJS imports a clock and time zone, a
// timer, memory growth, abort, text output, and the library's callbacks, which
// reach host functions and modules only if some were given. None are: strings go
// in and one string comes out. There is no process, file, socket or host object
// in there to find, so eval, Function and .constructor only ever reach the
// interpreter's own globals. A child process alone would not do: on Android it
// runs as the same user and can read the same private files.
//
// stdin: {code, known} as JSON. stdout: "ready" when the interpreter is up, then
// one line of JSON: {ok, error?, actions?}. It holds only strings and booleans.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { newQuickJSWASMModuleFromVariant, newVariant } from 'quickjs-emscripten-core';
import variant from '@jitl/quickjs-wasmfile-release-sync';

/** Runs inside the interpreter. Self-contained: it is passed in as source text. */
function sandbox() {
  const { parse, stringify } = JSON;
  const run = eval; // called by another name: global scope
  const stub = (name) => {
    const fn = function () {
      return stub(name);
    };
    const proxy = new Proxy(fn, {
      get(_t, key) {
        if (key === Symbol.toPrimitive) return () => 0;
        if (key === Symbol.iterator) return function* () {};
        // The host's `hatch` is a plain object, so `import hatch from 'hatch'` is the
        // whole object; with __esModule its default would be undefined here and any
        // top-level hatch.x use would fail the check.
        if (key === '__esModule') return name !== 'hatch';
        if (key === 'then') return undefined;
        if (key === 'default') return proxy;
        return stub(name);
      },
      apply: () => stub(name),
      construct: () => stub(name),
    });
    // esbuild copies own exports when wrapping an ES module with a default import.
    Object.defineProperty(fn, 'default', { value: proxy, enumerable: true });
    return proxy;
  };

  // Timers run after the bundle has loaded, soonest first, on no real clock.
  const timers = new Map();
  let nextTimer = 1;
  const later = (fn, ms = 0, ...args) => {
    timers.set(nextTimer, { fn, at: Number(ms) || 0, args });
    return nextTimer++;
  };
  const cancel = (id) => void timers.delete(id);
  Object.assign(globalThis, {
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    setTimeout: later,
    setInterval: later,
    clearTimeout: cancel,
    clearInterval: cancel,
    queueMicrotask: (fn) => void Promise.resolve().then(fn),
  });
  // Standard globals QuickJS does not have.
  for (const name of ['Intl', 'WebAssembly']) if (!(name in globalThis)) globalThis[name] = stub(name);

  const text = (e) => {
    try {
      return `${e?.name || 'Error'}: ${e?.message || e}`.slice(0, 4000);
    } catch {
      return 'Error: the app threw something that cannot be read';
    }
  };

  return {
    load(input) {
      const { code, known } = parse(input);
      const require = (name) => {
        if (known.some((k) => name === k || name.startsWith(k + '/'))) return stub(name);
        throw new Error(`"${name}" is not available in Hatch. Use @hatch/kit, the preinstalled libraries, or a pure-JS package.`);
      };
      const module = { exports: {} };
      try {
        const fn = run(`(function (require, module, exports, console, global) {\n${code}\n})`);
        fn(require, module, module.exports, console, globalThis);
        const exp = module.exports;
        const C = exp && (exp.default ?? exp);
        if (typeof C !== 'function' && typeof C?.$$typeof !== 'symbol') {
          return stringify({ ok: false, error: 'index.tsx must default-export a React component' });
        }
        const acts = exp.actions;
        return stringify({ ok: true, actions: acts ? Object.keys(acts).filter((id) => typeof acts[id] === 'function') : [] });
      } catch (e) {
        return stringify({ ok: false, error: text(e) });
      }
    },
    /** Runs the next timer; false when there is none. What it throws is the phone's to report. */
    tick() {
      let id = null;
      for (const [k, t] of timers) if (id === null || t.at < timers.get(id).at) id = k;
      if (id === null) return false;
      const { fn, args } = timers.get(id);
      timers.delete(id);
      try {
        if (typeof fn === 'function') fn(...args);
      } catch {}
      return true;
    },
  };
}

/** Timers run per check: enough for a chain of them to show an endless loop, and an end for an app that re-arms one forever. */
const MAX_TIMERS = 50;

export const TIMEOUT_TEXT = (ms) => `Error: the app's code did not finish loading within ${ms / 1000} s (an endless loop outside a component?)`;

export function wasmFile() {
  // Next to this file in the v2 engine (assets/engine-v2/hatchd/quickjs.wasm), else the installed package.
  const beside = path.join(path.dirname(process.argv[1] || '.'), 'quickjs.wasm');
  if (fs.existsSync(beside)) return beside;
  // Not a literal, so the bundler leaves it alone (no build-machine path in the built file).
  return createRequire(import.meta.url).resolve(['@jitl', 'quickjs-wasmfile-release-sync', 'wasm'].join('/'));
}

/** Evaluates one bundle: {ok, error?, actions?}. */
async function evaluate(input, { timeoutMs, memoryMb, onReady }) {
  const quickjs = await newQuickJSWASMModuleFromVariant(newVariant(variant, { wasmBinary: fs.readFileSync(wasmFile()) }));
  const runtime = quickjs.newRuntime();
  runtime.setMemoryLimit(memoryMb * 1024 * 1024);
  const vm = runtime.newContext();
  const api = vm.unwrapResult(vm.evalCode(`(${sandbox})()`, 'hatch-check.js'));
  const load = vm.getProp(api, 'load');
  const tick = vm.getProp(api, 'tick');
  const arg = vm.newString(input);
  onReady();

  const end = performance.now() + timeoutMs;
  const late = () => performance.now() > end;
  runtime.setInterruptHandler(late);
  const timedOut = { ok: false, error: TIMEOUT_TEXT(timeoutMs) };
  // An error that reaches this side is one the bundle could not catch: out of time or memory.
  const loaded = vm.callFunction(load, vm.undefined, arg);
  if (loaded.error) return late() ? timedOut : { ok: false, error: `Error: the app's code used more than ${memoryMb} MB while loading` };
  const result = JSON.parse(vm.getString(loaded.value));
  if (!result.ok) return result;

  // What it left running: promises and timers. Only an endless loop there is a failure.
  for (let timersRun = 0; ; timersRun++) {
    while (runtime.hasPendingJob()) {
      runtime.executePendingJobs(100);
      if (late()) return timedOut;
    }
    if (timersRun >= MAX_TIMERS) return result;
    const r = vm.callFunction(tick, vm.undefined);
    if (late()) return timedOut;
    if (r.error || !vm.dump(r.value)) return result;
  }
}

const say = (line) => fs.writeSync(1, line + '\n');
const [timeoutMs, memoryMb] = process.argv.slice(2).map(Number);
const result = await evaluate(fs.readFileSync(0, 'utf8'), { timeoutMs, memoryMb, onReady: () => say('ready') });
say(JSON.stringify(result));
process.exit(0);
