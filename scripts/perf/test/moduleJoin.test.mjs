// The code that joins modules (app/build-tools/moduleJoin.js) against the JS rules for import and
// export, through the same Metro plugin that the release build runs.
import { expect, test } from 'bun:test';
import { createRequire } from 'node:module';
import path from 'node:path';

const app = path.resolve(import.meta.dir, '../../../app');
const require = createRequire(path.join(app, 'package.json'));
require('./build-tools/moduleJoin.js');
const { transformSync } = require('@babel/core');
const { importExportLiveBindingsPlugin } = require(path.join(app, '../node_modules/@expo/metro-config/build/transform-plugins'));

const compile = (source) => transformSync(source, { babelrc: false, configFile: false, plugins: [[importExportLiveBindingsPlugin, {}]] }).code;

/** Runs files that import each other by name; gives back one file's exports. */
function load(files, first) {
  const done = {};
  const read = (name) => {
    if (done[name]) return done[name].exports;
    const module = (done[name] = { exports: {} });
    const file = files[name];
    if (typeof file !== 'string') module.exports = file;
    else new Function('require', 'module', 'exports', compile(file))(read, module, module.exports);
    return module.exports;
  };
  return read(first);
}

test('no file carries its own copy of the code', () => {
  const code = compile("import d from 'a'; import * as all from 'b'; export * from 'c'; export const x = [d, all]; export default x;");
  expect(code).not.toContain('defineProperty');
  expect(code).not.toContain('Object.keys');
  const names = [...new Set(code.match(/__hatch\w+/g))].sort();
  expect(names).toEqual(['__hatchDefault', '__hatchExport', '__hatchExportAll', '__hatchModule', '__hatchNamespace']);
  for (const name of names) expect(typeof globalThis[name]).toBe('function');
});

test('the config loads that code before the first module', () => {
  const list = require('./metro.config.js').serializer.getPolyfills({ platform: 'android' });
  expect(list[0]).toBe(path.join(app, 'build-tools/moduleJoin.js'));
  expect(list.length).toBeGreaterThan(1);
});

test('an export is a getter: it can be listed, not written, and always gives the newest value', () => {
  const m = load({ m: 'export let n = 1; export function up() { n++; } export default 7;' }, 'm');
  expect(Object.keys(m).sort()).toEqual(['default', 'n', 'up']);
  expect(Object.getOwnPropertyDescriptor(m, 'n')).toMatchObject({ enumerable: true, configurable: false, set: undefined });
  expect(Object.getOwnPropertyDescriptor(m, '__esModule')).toMatchObject({ value: true, enumerable: false });
  m.up();
  expect([m.n, m.default]).toEqual([2, 7]);
});

test('export *: all but the default, the file\'s own names win, and values stay new', () => {
  const m = load({ m: "export * from 'a'; export const own = 'm';", a: "export let n = 1; export const own = 'a'; export const up = () => { n++; }; export default 1;" }, 'm');
  expect(Object.keys(m).sort()).toEqual(['n', 'own', 'up']);
  expect(m.own).toBe('m');
  m.up();
  expect(m.n).toBe(2);
});

test('import of an old style module: default is the whole module, * has its keys and the default', () => {
  const old = { a: 1, default: 'not this', get late() { return this.a; } };
  const m = load({ m: "import d from 'old'; import * as all from 'old'; export { d, all };", old }, 'm');
  expect(m.d).toBe(old);
  expect(m.all.default).toBe(old);
  expect(m.all.a).toBe(1);
  old.a = 2;
  expect([m.all.a, Object.keys(m.all).sort()]).toEqual([2, ['a', 'default', 'late']]);
  const none = load({ m: "import d from 'none'; import * as all from 'none'; export { d, all };", none: null }, 'm');
  expect([none.d, none.all.default]).toEqual([null, null]);
});

test('two files that import each other', () => {
  const m = load({ a: "import { b } from 'b'; export const a = 'a'; export const both = () => a + b();", b: "import { a } from 'a'; export const b = () => a + 'b';" }, 'a');
  expect(m.both()).toBe('aab');
});
