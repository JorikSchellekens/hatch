// app/metro.config.js leaves some modules out of a release bundle. That is right only while the
// library calls them in development alone, so a new version of the library must pass here again.
import { expect, test } from 'bun:test';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const app = path.resolve(import.meta.dir, '../../../app');
const modules = path.resolve(app, '../node_modules');
const config = createRequire(path.join(app, 'package.json'))('./metro.config.js');
const read = (file) => fs.readFileSync(path.join(modules, file), 'utf8');

test('a release bundle has an empty module; a development bundle and any other file get the real one', () => {
  const resolve = (name, from, dev) =>
    config.resolver.resolveRequest({ dev, originModulePath: from, resolveRequest: () => 'the real one' }, name, 'android');
  for (const [name, user] of Object.entries(config.DEV_ONLY)) {
    const from = path.join(modules, user);
    expect(read(user)).toContain(`'${name}'`);
    expect(resolve(name, from, false)).toEqual({ type: 'empty' });
    expect(resolve(name, from, true)).toBe('the real one');
    expect(resolve(name, path.join(app, 'src/Grid.tsx'), false)).toBe('the real one');
  }
  expect(resolve('react', path.join(app, 'src/Grid.tsx'), false)).toBe('the real one');
});

test('Reanimated checks the worklets version in development only', () => {
  const src = path.join(modules, 'react-native-reanimated/src');
  let calls = 0;
  for (const file of fs.readdirSync(src, { recursive: true })) {
    if (!/\.tsx?$/.test(file) || file.endsWith('workletsVersion.ts')) continue;
    const text = fs.readFileSync(path.join(src, file), 'utf8');
    const all = text.match(/assertWorkletsVersion\(\)/g)?.length ?? 0;
    const inDev = [...text.matchAll(/if \(__DEV__\) \{([^{}]*)\}/g)].filter((m) => m[1].includes('assertWorkletsVersion()')).length;
    expect({ file, calls: all }).toEqual({ file, calls: inDev });
    calls += all;
  }
  expect(calls).toBeGreaterThan(0);
});

test('expo-sqlite connects to the database viewer in development only', () => {
  const text = read('expo-sqlite/build/SQLiteDevToolsClient.js');
  expect(text.match(/require\('expo\/devtools'\)/g)).toHaveLength(1);
  expect(text).toMatch(/async function maybeInitClientAsync\(\) \{\s*if \(!__DEV__ \|\| client != null\) \{\s*return;\s*\}[^}]*try \{[^}]*\} = require\('expo\/devtools'\)/);
});
