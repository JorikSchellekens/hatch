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
  return new Proxy(fn, {
    get(_t, key) {
      if (key === Symbol.toPrimitive) return () => 0;
      if (key === Symbol.iterator) return function* () {};
      if (key === '__esModule') return true;
      if (key === 'then') return undefined;
      if (key === 'default') return stub(name);
      return stub(name);
    },
    apply: () => stub(name),
    construct: () => stub(name),
  });
}

export function smokeCheck(code) {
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
  return { ok: true };
}
