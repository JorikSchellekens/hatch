// Builds hatchd into one file for the v2 engine (run with bun).
// usage: bun hatchd/build-v2.mjs <entry> <outfile>
// Bun inlines require.resolve() as an absolute path on the build machine, so
// react-native-worklets' require.resolve("@babel/preset-typescript") crashed
// hatchd on the phone (2026-12-06). Turn every such call in the worklets plugin
// into a real require (babel accepts a plugin or preset module in place of its
// path), and fail the build if any
// build-machine path is left in the output.
import path from 'node:path';
const [entry, outfile] = process.argv.slice(2);
const res = await Bun.build({
  entrypoints: [entry],
  target: 'bun',
  outdir: path.dirname(outfile),
  naming: path.basename(outfile),
  plugins: [{
    name: 'inline-require-resolve',
    setup(b) {
      b.onLoad({ filter: /react-native-worklets[\\/]plugin[\\/]index\.js$/ }, async (a) => {
        const t = (await Bun.file(a.path).text())
          .replace(/require\.resolve\(("(?!react-native-worklets\/package\.json")[^"]+")\)/g, 'require($1)');
        return { contents: t, loader: 'js' };
      });
    },
  }],
});
if (!res.success) { for (const l of res.logs) console.error(l); process.exit(1); }
const out = await Bun.file(outfile).text();
const root = path.resolve(import.meta.dir, '..');
// Known inert references: esbuild's own __dirname (the engine sets
// ESBUILD_BINARY_PATH), and worklets' package.json lookups used only for
// dedicated worklet files, which hatchd never writes. TypeScript's own lib
// folder (its default lib location): hatchd's typecheck reads its lib files
// from the type pack instead (hatchd/src/typecheck.mjs getDefaultLibLocation).
const inert = [/esbuild[\/]lib/, /react-native-worklets[\/]package\.json/, /typescript[\/]lib/];
const leaks = [];
for (const base of [root, '/home/runner/']) {
  let i = out.indexOf(base);
  while (i !== -1) {
    const ref = out.slice(i, i + 200).split('"')[0];
    if (!inert.some((r) => r.test(ref))) leaks.push(ref);
    i = out.indexOf(base, i + 1);
  }
}
if (leaks.length) { console.error(`build-v2: build-machine path left in ${outfile}: ${leaks.join(', ')}`); process.exit(1); }
console.log(`build-v2: ${outfile} ${out.length} bytes, no build-machine paths`);
