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

// sdk/kit.d.ts must declare exactly what packages/kit exports (SPEC 6.3).
const kitIndex = fs.readFileSync('packages/kit/src/index.ts', 'utf8');
const kitNames = new Set();
for (const m of kitIndex.matchAll(/export (?:type )?\{([^}]*)\}/g)) {
  for (const n of m[1].split(',').map((s) => s.trim()).filter(Boolean)) kitNames.add(n.split(/\s+as\s+/).pop());
}
const kitDts = fs.readFileSync('sdk/kit.d.ts', 'utf8');
const dtsNames = new Set(
  [...kitDts.matchAll(/^\s*export (?:declare )?(?:function|const|type|class)\s+([A-Za-z0-9_]+)/gm)].map((m) => m[1])
);
dtsNames.delete('TextStyle');
dtsNames.delete('TextVariant'); // declared for prop types, exported by components.tsx too
const kitMissing = [...kitNames].filter((n) => !dtsNames.has(n));
const kitExtra = [...dtsNames].filter((n) => !kitNames.has(n));
if (kitMissing.length || kitExtra.length) {
  console.error('sdk/kit.d.ts out of step with packages/kit/src/index.ts:', { missing: kitMissing, extra: kitExtra });
  process.exit(1);
}
console.log(`kit.d.ts ok: ${kitNames.size} exports`);

// sdk/hatch.d.ts must list the same top-level modules as createHatch() returns (SPEC 7).
const hatchSrc = fs.readFileSync('app/src/runtime/hatch.ts', 'utf8');
// createHatch builds `const api = {...}` and returns it (or its dry-run copy for self-tests).
const ret = /const api = \{\s*([\s\S]*?)\s*\};\s*return /.exec(hatchSrc);
const implKeys = ret ? ret[1].split(',').map((s) => s.trim().split(':')[0]).filter(Boolean).sort() : [];
const hatchDts = fs.readFileSync('sdk/hatch.d.ts', 'utf8');
const typeBlock = /export type Hatch = \{([\s\S]*?)\};/.exec(hatchDts);
const dtsKeys = typeBlock ? [...typeBlock[1].matchAll(/^\s*([a-zA-Z]+):/gm)].map((m) => m[1]).sort() : [];
if (!implKeys.length || JSON.stringify(implKeys) !== JSON.stringify(dtsKeys)) {
  console.error('sdk/hatch.d.ts out of step with app/src/runtime/hatch.ts:', { impl: implKeys, dts: dtsKeys });
  process.exit(1);
}
console.log(`hatch.d.ts ok: ${implKeys.join(', ')}`);

// The app restarts hatchd when the running one is older than the one it ships.
const daemonVersion = /export const VERSION = '([^']+)'/.exec(fs.readFileSync('hatchd/src/config.mjs', 'utf8'))?.[1];
const appVersion = /export const HATCHD_VERSION = '([^']+)'/.exec(fs.readFileSync('app/src/engine/client.ts', 'utf8'))?.[1];
if (!daemonVersion || daemonVersion !== appVersion) {
  console.error('hatchd VERSION and HATCHD_VERSION in app/src/engine/client.ts differ:', { daemonVersion, appVersion });
  process.exit(1);
}
console.log(`hatchd version ok: ${daemonVersion}`);
