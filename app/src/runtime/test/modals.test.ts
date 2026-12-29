// A dialog or toast inside a Modal is drawn in the Modal's own window, for Hatch and for every app.
import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { withModal } from '../modals';

const repo = path.join(import.meta.dir, '../../../..');
const files = (dir: string): string[] => fs.readdirSync(path.join(repo, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : /\.tsx?$/.test(e.name) ? [`${dir}/${e.name}`] : []));
const read = (f: string) => fs.readFileSync(path.join(repo, f), 'utf8');

describe('Modal', () => {
  test("apps get the kit's as react-native's, and nothing else of it is touched or loaded", () => {
    let loaded = 0;
    const rn = { get View() { return 'view'; }, get Heavy() { loaded++; return 1; }, get Modal() { return 'the plain one'; } };
    const got = withModal(rn, () => 'ours') as typeof rn;
    expect([got.Modal, got.View]).toEqual(['ours', 'view']);
    expect(Object.keys(got).sort()).toEqual(['Heavy', 'Modal', 'View']);
    expect(loaded).toBe(0);
    expect(withModal(rn)).toBe(got); // one for all apps
    expect(read('app/src/runtime/loader.ts')).toContain("if (name === 'react-native') return withModal(");
  });

  test("Hatch's own screens use the kit's too", () => {
    const plain = ['packages/kit/src', 'app/src'].flatMap(files).filter((f) => !f.includes('/test/') && [...read(f).matchAll(/import \{([^}]*)\} from 'react-native';/g)].some((m) => /\bModal\b(?!Props)/.test(m[1])));
    expect(plain).toEqual(['packages/kit/src/modal.tsx']);
  });
});
