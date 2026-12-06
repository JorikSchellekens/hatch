// Libraries Hatch ships for app workers that are too big or too fiddly to
// bundle on the phone: built here as CommonJS files that the worker's
// require() loads on first use (src/main.js, --libs). Their own requires go
// through the same worker table (Node builtins to Bare modules, shims).
// usage: node scripts/build-libs.mjs <outDir>
import esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const HERE = path.dirname(new URL(import.meta.url).pathname);
const PKG = path.resolve(HERE, '..');
// Keep in step with `prebuilt` in gen-worker-modules.cjs.
export const LIBS = { webtorrent: "module.exports = require('webtorrent').default ?? require('webtorrent');" };

export async function buildLibs(out) {
  const names = new Set(require(path.join(PKG, 'src/worker-modules.cjs')).names);
  fs.mkdirSync(out, { recursive: true });
  const sizes = {};
  for (const [name, entry] of Object.entries(LIBS)) {
    const r = await esbuild.build({
      stdin: { contents: entry, resolveDir: PKG, sourcefile: `${name}-entry.cjs`, loader: 'js' },
      bundle: true,
      write: false,
      format: 'cjs',
      platform: 'node',
      mainFields: ['module', 'main'],
      conditions: ['node', 'import', 'require'],
      target: 'es2022',
      minify: true,
      legalComments: 'none',
      logLevel: 'silent',
      plugins: [
        {
          name: 'worker-table',
          setup(b) {
            b.onResolve({ filter: /^[^./]/ }, (a) => (names.has(a.path) || a.path.startsWith('bare-') ? { path: a.path, external: true } : undefined));
          },
        },
      ],
    });
    const file = path.join(out, `${name}.cjs`);
    fs.writeFileSync(file, r.outputFiles[0].text);
    sizes[name] = fs.statSync(file).size;
  }
  return sizes;
}

if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const out = path.resolve(process.argv[2] ?? path.join(PKG, '../../build/bare/libs'));
  console.log('libs:', JSON.stringify(await buildLibs(out)), '->', out);
}
