// Fails if the bundler externals and the host require map disagree.
import fs from 'node:fs';
const ext = JSON.parse(fs.readFileSync('hatchd/bundler/externals.json', 'utf8')).modules;
const src = fs.readFileSync('app/src/runtime/hostModules.ts', 'utf8');
const host = [...src.matchAll(/^\s*'([^']+)': \(\) => require\(/gm)].map((m) => m[1]);
const want = ext.filter((e) => e !== 'hatch'); // "hatch" is built per app in loader.ts
const missing = want.filter((e) => !host.includes(e));
const extra = host.filter((h) => !want.includes(h));
const pkg = JSON.parse(fs.readFileSync('app/package.json', 'utf8'));
const notInstalled = want.filter((e) => {
  const name = e.startsWith('@') ? e.split('/').slice(0, 2).join('/') : e.split('/')[0];
  return !(name in pkg.dependencies);
});
if (missing.length || extra.length || notInstalled.length) {
  console.error({ missing, extra, notInstalled });
  process.exit(1);
}
console.log(`externals ok: ${want.length} host modules + hatch`);
