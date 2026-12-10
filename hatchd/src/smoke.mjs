// A cheap check that a fresh bundle at least evaluates: run it in a Node vm
// with stand-ins for every host module, the way the host loader calls it
// (new Function(require, module, exports, console, global)). It catches
// syntax errors, top-level ReferenceErrors, imports of modules Hatch does not
// have, and a missing default export. It does not render anything; real
// render errors come from the phone ("rendered" messages).
import vm from 'node:vm';
import { externals } from '../bundler/bundle.mjs';

const known = new Set([...externals, 'hatch']);

function stub(name) {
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
}

/**
 * `declared`: the app.json actions check ({ids, errors}, SPEC 6.8). Every
 * declared action must be a function in `export const actions`, so a change to
 * the app never leaves "add a glass" broken.
 */
export function smokeCheck(code, declared = null) {
  const require = (name) => {
    if (known.has(name) || [...known].some((k) => name.startsWith(k + '/'))) return stub(name);
    throw new Error(`"${name}" is not available in Hatch. Use @hatch/kit, the preinstalled libraries, or a pure-JS package.`);
  };
  const module = { exports: {} };
  const ctx = vm.createContext({ console: { log() {}, warn() {}, error() {}, info() {}, debug() {} }, setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask });
  try {
    const fn = vm.runInContext(`(function (require, module, exports, console, global) {\n${code}\n})`, ctx, { timeout: 2000 });
    fn(require, module, module.exports, ctx.console, ctx);
  } catch (e) {
    return { ok: false, error: `${e?.name || 'Error'}: ${e?.message || e}` };
  }
  const exp = module.exports;
  const C = exp && (exp.default ?? exp);
  if (typeof C !== 'function' && typeof C?.$$typeof !== 'symbol') {
    return { ok: false, error: 'index.tsx must default-export a React component' };
  }
  if (declared) {
    const problems = [...(declared.errors || [])];
    const acts = exp.actions;
    for (const id of declared.ids || []) {
      if (!acts || typeof acts[id] !== 'function') problems.push(`app.json declares the action "${id}", but index.tsx does not export it as a function in \`export const actions = { ${id}: async (params) => ... }\``);
    }
    if (problems.length) return { ok: false, error: `Actions (SPEC 6.8): ${problems.join('; ')}` };
  }
  return { ok: true };
}
