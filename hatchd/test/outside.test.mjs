// A part's code may use its own files and what Hatch supplies, nothing else on the
// phone: everything the engine reads while it builds and checks an app ends up in
// the bundle, or in an error Claude reads. Each case tries to get a fake key out of
// a file next to the app's folder. Run through the bundler and the check tool.
import { afterAll, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-outside-'));
const root = path.join(tmp, 'Hatch');
const apps = path.join(root, 'apps');
const out = path.join(tmp, 'private');
const KEY = 'FAKEKEY5ecret';
fs.mkdirSync(apps, { recursive: true });
fs.mkdirSync(path.join(out, 'pkg'), { recursive: true });
fs.mkdirSync(path.join(out, 'names'), { recursive: true });
const put = (f, text) => (fs.mkdirSync(path.dirname(f), { recursive: true }), fs.writeFileSync(f, text));
put(path.join(out, 'key.txt'), `${KEY}\n`);
put(path.join(out, 'key'), `${KEY} not code\n`);
put(path.join(out, 'key.json'), `{"key":"${KEY}"}\n`);
put(path.join(out, 'bad.json'), `{"key" ${KEY}}\n`);
put(path.join(out, 'key.js'), `module.exports = "${KEY}";\n`);
put(path.join(out, 'bad.js'), `one two ${KEY}\n`);
put(path.join(out, 'key.ts'), `export const key = "${KEY}" as const;\n`);
put(path.join(out, 'key.css'), `.${KEY} { color: red }\n`);
put(path.join(out, 'jsx', 'jsx-dev-runtime.js'), `exports.jsxDEV = () => "${KEY}"; exports.Fragment = 1;\n`);
put(path.join(out, 'key.js.map'), `{"version":3,"sources":["${KEY}"],"sourcesContent":["${KEY}"],"names":[],"mappings":"AAAA"}\n`);
put(path.join(out, 'pkg', 'index.js'), `module.exports = "${KEY}";\n`);
put(path.join(out, 'pkg', 'package.json'), `{"name":"pkg","main":"index.js"}\n`);
put(path.join(out, 'names', `${KEY}.json`), '{}\n');
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

process.env.HATCH_ROOT = root;
process.env.HATCH_PRIVATE = out;
process.env.HATCHD_ENTRY = path.resolve(import.meta.dir, '../src/index.mjs');

const APP = 'export default function App() { return null; }\n';
let n = 0;
/** A new app folder with these files; `links` are symlinks {name: target}. */
function part(files, links = {}) {
  const dir = path.join(apps, `p${++n}`);
  put(path.join(dir, 'app.json'), `{"id":"p${n}","name":"P","entry":"index.tsx"}\n`);
  put(path.join(dir, 'index.tsx'), APP);
  for (const [f, text] of Object.entries(files)) put(path.join(dir, f), text);
  for (const [f, target] of Object.entries(links)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.symlinkSync(target, path.join(dir, f));
  }
  return dir;
}
const abs = (f) => path.join(out, f);
const rel = (f) => `../../../private/${f}`;
const use = (spec, how = '') => `import * as k from ${JSON.stringify(spec)}${how};\nconsole.log(k);\n${APP}`;
const pkg = (json, spec = 'evil') => ({ 'index.tsx': use(spec), 'node_modules/evil/package.json': JSON.stringify({ name: 'evil', version: '1.0.0', ...json }) });

// [what, app files, symlinks]: each must be refused.
const REFUSED = [
  ['a relative import', { 'index.tsx': use(rel('key.js')) }],
  ['an absolute import', { 'index.tsx': use(abs('key.js')) }],
  ['a path that leaves and comes back', { 'index.tsx': use('./lib/../../../../private/key.js'), 'lib/a.js': '' }],
  ['a file of another app', { 'index.tsx': use('../other/key.js') }],
  ['import()', { 'index.tsx': `import(${JSON.stringify(rel('key.js'))}).then(console.log);\n${APP}` }],
  ['import() of a pattern', { 'index.tsx': `const f = (x: string) => import(\`${rel('names')}/\${x}.json\`);\nconsole.log(f);\n${APP}` }],
  ['require()', { 'index.js': `console.log(require(${JSON.stringify(abs('key.js'))})); module.exports.default = () => null;\n`, 'app.json': '{"id":"x","name":"X","entry":"index.js"}' }],
  ['require() of a pattern', { 'index.js': `const f = (x) => require(${JSON.stringify(rel('names') + '/')} + x + '.json'); console.log(f); module.exports.default = () => null;\n`, 'app.json': '{"id":"x","name":"X","entry":"index.js"}' }],
  ['export from', { 'index.tsx': `export * from ${JSON.stringify(rel('key.js'))};\n${APP}` }],
  ['json', { 'index.tsx': use(rel('key.json')) }],
  ['json with an attribute', { 'index.tsx': `import k from ${JSON.stringify(abs('key.json'))} with { type: 'json' };\nconsole.log(k);\n${APP}` }],
  ['text', { 'index.tsx': use(rel('key.txt')) }],
  ['text with an attribute', { 'index.tsx': `import k from ${JSON.stringify(rel('key'))} with { type: 'text' };\nconsole.log(k);\n${APP}` }],
  ['bytes with an attribute', { 'index.tsx': `import k from ${JSON.stringify(rel('key'))} with { type: 'bytes' };\nconsole.log(k);\n${APP}` }],
  ['a css file', { 'index.tsx': `import ${JSON.stringify(rel('key.css'))};\n${APP}` }],
  ['css @import', { 'index.tsx': `import './a.css';\n${APP}`, 'a.css': `@import ${JSON.stringify(rel('key.css'))};\n` }],
  ['css url()', { 'index.tsx': `import './a.css';\n${APP}`, 'a.css': `a { background: url(${rel('key.txt')}) }\n` }],
  ['a jsxImportSource pragma', { 'index.tsx': `/** @jsxImportSource ${rel('jsx')} */\nexport default function App() { return <a />; }\n` }],
  ['a file with a syntax error', { 'index.tsx': use(rel('bad.js')) }],
  ['a json file with a syntax error', { 'index.tsx': use(rel('bad.json')) }],
  ['a linked file', { 'index.tsx': use('./k.js') }, { 'k.js': abs('key.js') }],
  ['a linked file with a syntax error', { 'index.tsx': use('./k.js') }, { 'k.js': abs('bad.js') }],
  ['a file in a linked folder', { 'index.tsx': use('./lib/key.json') }, { lib: out }],
  ['a link to a link', { 'index.tsx': use('./a.json') }, { 'a.json': 'b.json', 'b.json': rel('key.json') }],
  ['a linked entry file', { 'app.json': '{"id":"x","name":"X","entry":"main.js"}' }, { 'main.js': abs('bad.js') }],
  ['an entry outside', { 'app.json': JSON.stringify({ id: 'x', name: 'X', entry: rel('key.js') }) }],
  ['a worker outside', { 'app.json': JSON.stringify({ id: 'x', name: 'X', entry: 'index.tsx', worker: rel('key.js') }) }],
  ['an import in a worker', { 'app.json': '{"id":"x","name":"X","entry":"index.tsx","worker":"worker.js"}', 'worker.js': `console.log(require(${JSON.stringify(rel('key.js'))}));\n` }],
  ['an import in a worklet file', { 'index.tsx': `import { useAnimatedStyle } from 'react-native-reanimated';\nimport k from ${JSON.stringify(rel('key.json'))};\nexport default () => useAnimatedStyle(() => ({ k }));\n` }],
  ['package.json main', pkg({ main: `../../${rel('key.js')}` })],
  ['package.json exports', pkg({ exports: { '.': `./../../${rel('key.js')}` } })],
  ['package.json browser', { ...pkg({ main: 'a.js', browser: `../../${rel('key.js')}` }), 'node_modules/evil/a.js': '' }],
  ['package.json react-native', { ...pkg({ main: 'a.js', 'react-native': `../../${rel('key.js')}` }), 'node_modules/evil/a.js': '' }],
  ['the app\'s own package.json imports', { 'index.tsx': use('#k'), 'package.json': JSON.stringify({ name: 'x', imports: { '#k': `./${rel('key.js')}` } }) }],
  ['a linked package', { 'index.tsx': use('pkg') }, { 'node_modules/pkg': abs('pkg') }],
  ['a linked node_modules', { 'index.tsx': use('pkg') }, { node_modules: out }],
  ['an import inside a package', { ...pkg({ main: 'a.js' }), 'node_modules/evil/a.js': `module.exports = require(${JSON.stringify(abs('key.js'))});\n` }],
  ['yarn pnp data', { 'index.tsx': use('pkg'), '.pnp.data.json': JSON.stringify({ enableTopLevelFallback: true, ignorePatternData: null, fallbackExclusionList: [], fallbackPool: [], dependencyTreeRoots: [{ name: 'x', reference: 'workspace:.' }], packageRegistryData: [[null, [[null, { packageLocation: './', packageDependencies: [['pkg', '1']], linkType: 'SOFT' }]]], ['pkg', [['1', { packageLocation: `./${rel('pkg/')}`, packageDependencies: [], linkType: 'HARD' }]]]] }) }],
  ['tsconfig paths', { 'index.tsx': use('secret'), 'tsconfig.json': JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { secret: [rel('key.js')] } } }) }],
  ['tsconfig rootDirs and baseUrl', { 'index.tsx': use('key.js'), 'tsconfig.json': JSON.stringify({ compilerOptions: { baseUrl: rel('') } }) }],
];
// Read by a tool without an import: the app builds, and nothing of the file shows.
const IGNORED = [
  ['tsconfig extends', { 'tsconfig.json': JSON.stringify({ extends: rel('bad.json') }) }],
  ['tsconfig jsxImportSource', { 'index.tsx': 'export default function App() { return <a />; }\n', 'tsconfig.json': JSON.stringify({ compilerOptions: { jsx: 'react-jsx', jsxImportSource: rel('jsx') } }) }],
  ['a source map comment', { 'index.tsx': `import './a.js';\n${APP}//# sourceMappingURL=${rel('key.js.map')}\n`, 'a.js': `export const a = 1;\n//# sourceMappingURL=${abs('key.js.map')}\n` }],
  ['a source map comment in a worklet file', { 'index.tsx': `import { useAnimatedStyle } from 'react-native-reanimated';\nexport default () => useAnimatedStyle(() => ({}));\n//# sourceMappingURL=${rel('key.js.map')}\n` }],
  ['legal comments', { 'index.tsx': `/*! @license ${rel('key.txt')} */\n//! @preserve ${abs('key.txt')}\n${APP}` }],
  ['a types reference', { 'index.tsx': `/// <reference path=${JSON.stringify(rel('key.ts'))} />\n${APP}` }],
];

const { bundleApp } = await import('../bundler/bundle.mjs');
const { runChecks } = await import('../src/turnTools.mjs');

async function build(dir) {
  let text = '';
  try {
    await bundleApp(dir);
  } catch (e) {
    return { ok: false, text: `${e?.message}\n${JSON.stringify(e?.errors ?? null)}` };
  }
  for (const f of fs.readdirSync(path.join(dir, 'dist'))) text += fs.readFileSync(path.join(dir, 'dist', f), 'utf8');
  return { ok: true, text };
}

for (const [what, files, links] of REFUSED) {
  test(`refused: ${what}`, async () => {
    const dir = part(files, links);
    const b = await build(dir);
    const report = await runChecks(dir);
    expect([b.text.includes(KEY), report.includes(KEY)]).toEqual([false, false]);
    expect(b.ok).toBe(false);
    expect(report).not.toBe('All checks passed.');
    // Plain, and about the import. (tsconfig and pnp are not followed, so the name is just
    // not found; esbuild itself refuses ".." in package.json exports and imports.)
    if (!/tsconfig|pnp|exports|package\.json imports/.test(what)) expect(b.text).toMatch(/outside this app's folder/);
  }, 60000);
}
for (const [what, files, links] of IGNORED) {
  test(`not read: ${what}`, async () => {
    const dir = part(files, links);
    const b = await build(dir);
    expect(b.text).not.toContain(KEY);
    expect(b.ok).toBe(true);
    expect(await runChecks(dir)).not.toContain(KEY);
  }, 60000);
}

test('the message names the import and where it is', async () => {
  const b = await bundleApp(part({ 'index.tsx': use('../../../private/key.js') })).catch((e) => e.message);
  expect(b).toMatch(/^index\.tsx:1:\d+: "\.\.\/\.\.\/\.\.\/private\/key\.js" is outside this app's folder/);
});

test('an app still uses its own files in every way it could', async () => {
  const dir = part(
    {
      'index.tsx': `import { a } from './lib/a';\nimport j from './lib/data.json';\nimport t from './note.txt';\nimport w from './raw' with { type: 'text' };\nimport p from 'good';\nimport q from 'good/sub';\nimport l from './linked';\nimport { Text } from '@hatch/kit';\nconsole.log(a, j, t, w, p, q, l, Text, (x: string) => import(\`./lang/\${x}.json\`));\n${APP}`,
      'lib/a.ts': "export { b as a } from '../b';\n",
      'b.ts': "export const b = 'OWN-b';\n",
      'lib/data.json': '{"j":"OWN-json"}',
      'note.txt': 'OWN-text',
      raw: 'OWN-raw',
      'lang/en.json': '{"hi":"OWN-lang"}',
      'real/linked.js': "export default 'OWN-linked';\n",
      'node_modules/good/package.json': '{"name":"good","main":"./dist/i.js","exports":{".":"./dist/i.js","./sub":"./dist/s.js"}}',
      'node_modules/good/dist/i.js': "module.exports = 'OWN-pkg';\n",
      'node_modules/good/dist/s.js': "module.exports = 'OWN-sub';\n",
    },
    { 'linked.js': 'real/linked.js' }
  );
  const b = await build(dir);
  for (const x of ['b', 'json', 'text', 'raw', 'lang', 'linked', 'pkg', 'sub']) expect(b.text).toContain(`OWN-${x}`);
  expect(b.ok).toBe(true);
}, 60000);

test('a link put in place between the check and the read gets nothing', async () => {
  const { readInside } = await import('../bundler/inside.mjs');
  const open = fs.openSync;
  const swap = (dir, what) => {
    fs.renameSync(path.join(dir, what), path.join(dir, 'was'));
    fs.symlinkSync(what === 'lib' ? out : abs('key.js'), path.join(dir, what));
  };
  for (const what of ['key.js', 'lib']) {
    const dir = part({ 'key.js': 'own', 'lib/key.js': 'own' });
    fs.openSync = (...a) => (swap(dir, what), open(...a));
    let got;
    try {
      got = String(readInside(dir, path.join(dir, what === 'lib' ? 'lib/key.js' : 'key.js')));
    } catch (e) {
      got = e.message;
    } finally {
      fs.openSync = open;
    }
    expect(got).not.toContain(KEY);
    expect(got).not.toBe('own');
  }
});

test('the type check does not quote a file outside', async () => {
  const { checkAppSources } = await import('../src/typecheck.mjs');
  process.env.HATCH_TYPES = path.join(tmp, 'types.json');
  put(process.env.HATCH_TYPES, JSON.stringify({ files: { '/hatch-types/sdk/kit.d.ts': 'export {};', '/hatch-types/sdk/hatch.d.ts': 'export {};' } }));
  for (const [files, links] of [
    [{ 'index.tsx': `import { key } from ${JSON.stringify(rel('key'))};\nconst x: 1 = key;\nexport default x;\n` }],
    [{ 'index.tsx': `import { key } from './k';\nconst x: 1 = key;\nexport default x;\n` }, { 'k.ts': abs('key.ts') }],
  ]) expect(JSON.stringify(checkAppSources(part(files, links)))).not.toContain(KEY);
  delete process.env.HATCH_TYPES;
});

test('other files the engine reads from an app folder stay inside it', async () => {
  const { refreshGlyph } = await import('../src/glyph.mjs');
  const rules = await import('../src/rules.mjs');
  put(path.join(out, 'icon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><text y="12">${KEY}</text></svg>`);
  const linked = part({}, { 'icon.svg': abs('icon.svg'), 'rules.json': abs('bad.json') });
  const g = await refreshGlyph(linked, root);
  expect(g.ok).toBe(false);
  expect(JSON.stringify(g)).not.toContain(KEY);
  put(path.join(out, 'pic.png'), KEY);
  const pic = part({}, { 'icon.png': abs('pic.png') });
  expect((await refreshGlyph(pic, root)).ok).toBe(false);
  expect(fs.existsSync(path.join(pic, '.hatch', 'icon-full.png'))).toBe(false);
  expect(rules.readApp(path.basename(linked)).errors.join()).toMatch(/outside this app's folder/);
  // An icon that names outside files: refused as text, and the renderer has no files.
  const svg = (body, head = '') => `${head}<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 24 24">${body}<path d="M0 0h24v24H0z"/></svg>`;
  for (const icon of [
    svg('&k;', `<!DOCTYPE svg [<!ENTITY k SYSTEM "${abs('key.txt')}">]>`),
    svg(`<image href="${abs('key.txt')}"/>`),
    svg(`<use xlink:href="${abs('icon.svg')}#a"/>`),
    svg(`<filter id="f"><feImage href="file://${abs('icon.svg')}"/></filter>`),
    svg(`<style>@font-face { src: url(${abs('key.txt')}) }</style>`),
  ]) {
    const r = await refreshGlyph(part({ 'icon.svg': icon }), root);
    expect([icon.slice(0, 60), r.ok]).toEqual([icon.slice(0, 60), false]);
  }
});
