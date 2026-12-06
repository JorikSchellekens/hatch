// Bundles a worker the way hatchd would: Node builtins become Bare modules
// (bare-node-runtime's map), bare-* stay external (Hatch's Bare process has them),
// WebRTC is stubbed. usage: node build-worker.mjs <entry> <out>
import esbuild from '../../node_modules/esbuild/lib/main.js';
import fs from 'fs';
import path from 'path';
const [entry, out] = process.argv.slice(2);
const map = JSON.parse(fs.readFileSync(new URL('./node_modules/bare-node-runtime/imports.json', import.meta.url)));
const target = (spec) => { const v = map[spec]; return typeof v === 'string' ? v : v?.bare; };
await esbuild.build({
  entryPoints: [entry], outfile: out, bundle: true, format: 'cjs', platform: 'neutral',
  mainFields: ['module', 'main'], conditions: ['node', 'import', 'require', 'default'], logLevel: 'warning',

  plugins: [{
    name: 'bare-builtins',
    setup(b) {
      b.onResolve({ filter: /^webrtc-polyfill$/ }, () => ({ path: path.resolve('stub-webrtc.mjs') }));
      // uTP needs a Node addon with no Android build: TCP only.
      b.onResolve({ filter: /^utp-native$/ }, () => ({ path: path.resolve('stub-utp.cjs') }));
      b.onResolve({ filter: /^(node:)?dgram$/ }, () => ({ path: path.resolve('shim-dgram.cjs') }));
      b.onResolve({ filter: /^(node:)?crypto$/ }, () => ({ path: path.resolve('shim-crypto.cjs') }));
      // Old ES5 libraries call EventEmitter.call(this): use the npm events package, not bare-events.
      b.onResolve({ filter: /^(node:)?events$/ }, () => ({ path: path.resolve('node_modules/events/events.js') }));
      b.onResolve({ filter: /^[a-z_:/]+$/ }, (a) => {
        const t = target(a.path);
        if (t) return { path: t, external: true };
        return undefined;
      });
      b.onResolve({ filter: /^bare-/ }, (a) => ({ path: a.path, external: true }));
    },
  }],
});
console.log(`built ${out} ${fs.statSync(out).size} bytes`);
