// Two apps that pick the same name for a secret or a database do not meet (ownStores.ts).
import { describe, expect, test } from 'bun:test';
import { ownDatabases, ownSecrets } from '../ownStores';

/** Records what the library was called with. */
const spy = (names: string[], more: object = {}) => {
  const calls: unknown[][] = [];
  return { calls, lib: { ...Object.fromEntries(names.map((n) => [n, (...a: unknown[]) => (calls.push([n, ...a]), n)])), ...more } as any };
};

describe('secrets', () => {
  const names = ['getItem', 'getItemAsync', 'deleteItemAsync', 'setItem', 'setItemAsync', 'isAvailableAsync'];

  test('every call names the app, whatever the app says itself', () => {
    const { calls, lib } = spy(names);
    const s = ownSecrets('notes', lib);
    expect(s.getItem('token')).toBe('getItem');
    s.getItemAsync('token', { keychainService: 'x', hatchApp: 'mail' });
    s.deleteItemAsync('token');
    s.setItem('token', 'v');
    s.setItemAsync('token', 'v', { requireAuthentication: true });
    s.isAvailableAsync();
    expect(calls).toEqual([
      ['getItem', 'token', { hatchApp: 'notes' }],
      ['getItemAsync', 'token', { keychainService: 'x', hatchApp: 'notes' }],
      ['deleteItemAsync', 'token', { hatchApp: 'notes' }],
      ['setItem', 'token', 'v', { hatchApp: 'notes' }],
      ['setItemAsync', 'token', 'v', { requireAuthentication: true, hatchApp: 'notes' }],
      ['isAvailableAsync'],
    ]);
  });
});

describe('databases', () => {
  const names = ['openDatabaseAsync', 'openDatabaseSync', 'deleteDatabaseAsync', 'deleteDatabaseSync', 'importDatabaseFromAssetAsync'];
  const shared = '/data/user/0/dev.hatch/files/SQLite';
  const db = (more = {}) => {
    const { calls, lib } = spy(names, { defaultDatabaseDirectory: shared, SQLiteProvider: 'Provider', useSQLiteContext: 'hook', ...more });
    return { calls, lib: ownDatabases('notes', lib) };
  };

  test('a name alone is in the app its own folder, in every call', () => {
    const { calls, lib } = db();
    lib.openDatabaseSync('a.db');
    lib.openDatabaseAsync('a.db', { useNewConnection: true });
    lib.deleteDatabaseSync('a.db');
    lib.deleteDatabaseAsync('a.db');
    lib.importDatabaseFromAssetAsync('a.db', { assetId: 1 });
    const own = 'stores/notes/SQLite';
    expect(calls).toEqual([
      ['openDatabaseSync', 'a.db', undefined, own],
      ['openDatabaseAsync', 'a.db', { useNewConnection: true }, own],
      ['deleteDatabaseSync', 'a.db', own],
      ['deleteDatabaseAsync', 'a.db', own],
      ['importDatabaseFromAssetAsync', 'a.db', { assetId: 1 }, own],
    ]);
    expect(lib.defaultDatabaseDirectory).toBe(own);
    expect(lib.useSQLiteContext).toBe('hook');
  });

  test('the folder all apps once shared, spelled out, is its own one too; another folder stays as asked', () => {
    const { calls, lib } = db();
    for (const dir of [shared, `${shared}/`, `file://${shared}`, '/data/user/0/dev.hatch/files/mine']) lib.openDatabaseSync('a.db', {}, dir);
    expect(calls.map((c) => c[3])).toEqual(['stores/notes/SQLite', 'stores/notes/SQLite', 'stores/notes/SQLite', '/data/user/0/dev.hatch/files/mine']);
  });

  test('SQLiteProvider opens there as well', () => {
    const { lib } = db();
    const el = lib.SQLiteProvider({ databaseName: 'a.db', children: null });
    expect(el.type).toBe('Provider');
    expect(el.props).toMatchObject({ databaseName: 'a.db', directory: 'stores/notes/SQLite' });
  });

  test('the calls wrapped here are all the ones expo-sqlite and expo-secure-store have that take a name', async () => {
    const read = (p: string) => Bun.file(new URL(`../../../../node_modules/${p}`, import.meta.url)).text();
    const sqlite = (await read('expo-sqlite/src/SQLiteDatabase.ts')) + (await read('expo-sqlite/src/hooks.tsx'));
    const taking = (src: string, param: string) => [...src.matchAll(/^export (?:async )?function (\w+)\(([^)]*)\)/gm)].filter((m) => new RegExp(`\\b${param}\\b`).test(m[2])).map((m) => m[1]);
    expect(taking(sqlite, 'directory').filter((n) => n !== 'SQLiteProvider').sort()).toEqual([...names].sort());
    expect(taking(await read('expo-secure-store/src/SecureStore.ts'), 'options').sort()).toEqual(['deleteItemAsync', 'getItem', 'getItemAsync', 'setItem', 'setItemAsync']);
  });
});
