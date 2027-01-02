// The worklet strings in a release bundle are shortened (app/build-tools/shortWorklets.js) and still
// do the same: evaluated here the way the UI thread does it, `eval(code)` with `__closure` set.
import { expect, test } from 'bun:test';
import { createRequire } from 'node:module';
import path from 'node:path';

const app = path.resolve(import.meta.dir, '../../../app');
const require = createRequire(path.join(app, 'package.json'));
const { transformSync } = require('@babel/core');
const config = require('./babel.config.js');
const { shorten } = require('./build-tools/shortWorklets');

/** The worklet strings in the code Babel makes of `source`, as Metro asks for it. */
function strings(source, isDev) {
  const env = process.env.BABEL_ENV;
  process.env.BABEL_ENV = isDev ? 'development' : 'production'; // the worklets plugin reads it
  try {
    const { code } = transformSync(source, {
      filename: path.join(app, 'index.ts'),
      cwd: app,
      babelrc: false,
      configFile: false,
      caller: { name: 'metro', bundler: 'metro', platform: 'android', engine: 'hermes', isDev, supportsStaticESM: true },
      ...config({ caller: (read) => read({ isDev }) }),
    });
    return [...code.matchAll(/\bcode:\s*("(?:[^"\\]|\\.)*")/g)].map((m) => JSON.parse(m[1]));
  } finally {
    if (env === undefined) delete process.env.BABEL_ENV;
    else process.env.BABEL_ENV = env;
  }
}

const SOURCE = `
  const limits = { lowest: 2, highest: 9 };
  export function keepInside(value: number, unusedParameter: number) {
    'worklet';
    const biggerThanLowest = Math.max(value, limits.lowest);
    const smallerThanHighest = Math.min(biggerThanLowest, limits.highest);
    return smallerThanHighest;
  }
`;

test('a release bundle has the short string, and it does the same', () => {
  const [short] = strings(SOURCE, false);
  expect(short).not.toContain('biggerThanLowest');
  const fn = (0, eval)(short);
  fn.__closure = [{ lowest: 2, highest: 9 }];
  expect([1, 5, 20].map((n) => fn.call(fn, n))).toEqual([2, 5, 9]);
  // Names are in error messages, and a library may read the number of parameters.
  expect(fn.name).toStartWith('keepInside');
  expect(fn.length).toBe(2);
});

test('a development bundle keeps its names', () => {
  expect(strings(SOURCE, true)[0]).toContain('biggerThanLowest');
});

test('what a worklet reads from the outside keeps its name; a worklet that returns nothing stays', () => {
  const short = shorten('(function f(a){const[box]=this.__closure;globalThis.__out=box.value+a;_notify(a);})');
  expect(short).toContain('globalThis.__out');
  expect(short).toContain('_notify(');
  expect(short).toContain('.value');
  expect(shorten('(function empty(){})')).toBe('(function empty(){})');
});
