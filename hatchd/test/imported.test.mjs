// The fix turn after the update to the one data layer is told what each app's
// old data became (data.importedContext, packages/bare/src/legacy.js).
import { test, expect } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.HATCH_DATA_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-imported-')), 'collections.json');
const { setCatalog, importedContext, dataContext } = await import('../src/data.mjs');

test('per app: the imported collections, their fields and where they came from', () => {
  setCatalog([
    { app: 'break-my-vaping', name: 'vaping.puffs', fields: { strength: 'number' }, old: 'hatch.data' },
    { app: 'break-my-vaping', name: 'store', fields: { key: 'string', value: 'string | object' }, old: 'useStore' },
    { app: 'break-my-vaping', name: 'lists', fields: { list: 'string', index: 'number', value: 'object' }, old: 'useSharedList' },
    { app: 'gym', name: 'sets', fields: { kg: 'number' } },
    { app: 'pomodoro', name: 'shared', fields: { key: 'string', value: 'number' }, old: 'nonsense' },
  ]);
  const p = importedContext('break-my-vaping', "const [x] = useShared('streak', 0);");
  expect(p).toContain('- vaping.puffs: strength: number. From its hatch.data collection of the same name');
  expect(p).toContain('- store: key: string, value: string | object. From useStore / hatch.store');
  expect(p).toContain("useList('lists', {order: 'id', prefix: '<key>-'})");
  expect(p).not.toContain('sets');
  // home sees every app's, with how to read them
  expect(importedContext('home', '')).toContain(`- vaping.puffs (app "break-my-vaping": useList('vaping.puffs', {app: 'break-my-vaping'}))`);
  // an unknown `old` never reaches a prompt; an app with no old data and no old calls gets nothing
  expect(importedContext('pomodoro', 'useData()')).toBe('');
  expect(importedContext('gym', 'useList()')).toBe('');
  // old calls but no report yet: the mapping, so the rewrite still looks for the data
  expect(importedContext('gym', "hatch.store.get('x')")).toContain('useStore keys -> collection "store"');
  // the normal turn note is unchanged by `old`
  expect(dataContext('gym')).toContain('- sets (this app): kg: number');
});

test('a rule from before names another app\'s old collection: it reads that app', async () => {
  const { ownerOf } = await import('../src/rules.mjs');
  const { validateRule } = await import('../src/rules/core.mjs');
  const list = [
    { app: 'water', name: 'water.glasses', fields: { ml: 'number' }, old: 'hatch.data' },
    { app: 'automations', name: 'notes', fields: {} },
  ];
  expect(ownerOf('water.glasses', 'automations', list)).toBe('water');
  expect(ownerOf('water.glasses', 'water', list)).toBe(null);
  expect(ownerOf('glasses', 'automations', list)).toBe(null);
  const ctx = { app: 'automations', ownerOf: (c, a) => ownerOf(c, a, list) };
  const r = validateRule({ id: 'nudge', name: 'Water nudge', when: { type: 'time', at: '21:00' }, if: [{ type: 'data', collection: 'water.glasses', since: 'today', measure: 'count', op: '<', value: 6 }], do: [{ type: 'notify', body: 'Drink' }] }, ctx);
  expect(r.errors ?? []).toEqual([]);
  expect(JSON.stringify(r)).toContain('"app":"water"');
});
