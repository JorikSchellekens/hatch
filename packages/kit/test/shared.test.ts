// Persistence of the Yjs update log (SPEC 6.6), against an in-memory backend.
import { expect, test, mock } from 'bun:test';
mock.module('expo', () => ({ requireOptionalNativeModule: () => null }));
const Y = await import('yjs');
const shared = await import('../src/shared');

function memoryBackend() {
  const logs = new Map<string, string[]>();
  const kv = new Map<string, string>();
  return {
    logs,
    sharedLoad: (id: string) => [...(logs.get(id) ?? [])],
    sharedAppend: (id: string, u: string) => logs.set(id, [...(logs.get(id) ?? []), u]),
    sharedCompact: (id: string, s: string) => logs.set(id, [s]),
    storeRead: (id: string) => kv.get(id) ?? null,
    storeWrite: (id: string, j: string) => kv.set(id, j),
  };
}

test('base64 round trip', () => {
  for (const n of [0, 1, 2, 3, 4, 5, 255, 1000]) {
    const u = new Uint8Array(n).map((_, i) => (i * 37 + 11) & 255);
    expect([...shared.fromBase64(shared.toBase64(u))]).toEqual([...u]);
    expect(shared.toBase64(u)).toBe(Buffer.from(u).toString('base64'));
  }
});

test('doc survives a restart via the update log, and compacts', () => {
  const be = memoryBackend();
  shared.__setStorage(be);
  const doc = shared.appDoc('a');
  doc.getMap('shared').set('count', 1);
  const list = doc.getArray('list:todo');
  for (let i = 0; i < 250; i++) list.push([{ text: `item ${i}`, done: false }]);
  doc.getText('text:note').insert(0, 'hello');
  expect(be.logs.get('a')!.length).toBeLessThanOrEqual(201);
  // "restart": new module state, same storage
  shared.__setStorage(be);
  const again = shared.appDoc('a');
  expect(again.getMap('shared').get('count')).toBe(1);
  expect(again.getArray('list:todo').length).toBe(250);
  expect(again.getText('text:note').toString()).toBe('hello');
  // a torn line is skipped, the rest still loads
  be.logs.set('a', [...be.logs.get('a')!, 'AAA']);
  shared.__setStorage(be);
  expect(shared.appDoc('a').getArray('list:todo').length).toBe(250);
});

test('two phones edit offline and merge (CRDT sanity)', () => {
  const a = new Y.Doc();
  const b = new Y.Doc();
  a.getArray('list:shop').push(['milk']);
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  a.getArray('list:shop').push(['eggs']);
  b.getArray('list:shop').push(['bread']);
  Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  expect(a.getArray('list:shop').toArray()).toEqual(b.getArray('list:shop').toArray());
  expect(a.getArray('list:shop').length).toBe(3);
});

test('store persists per app', () => {
  const be = memoryBackend();
  shared.__setStorage(be);
  shared.appStore('x').set('tab', 2);
  shared.__setStorage(be);
  expect(shared.appStore('x').get('tab')).toBe(2);
  expect(shared.appStore('y').get('tab')).toBeUndefined();
});

test('a self-test scratch copy reads the real data and never writes it (SPEC 4.4)', () => {
  const be = memoryBackend();
  shared.__setStorage(be);
  shared.appDoc('notes').getMap('shared').set('items', 3);
  shared.appStore('notes').set('tab', 'all');
  const logLines = be.logs.get('notes')!.length;
  shared.markScratch('notes.selftest', 'notes');
  const doc = shared.appDoc('notes.selftest');
  expect(doc.getMap('shared').get('items')).toBe(3);
  doc.getMap('shared').set('items', 0); // a test tap on "Reset"
  const kv = shared.appStore('notes.selftest');
  expect(kv.get('tab')).toBe('all');
  kv.set('tab', 'done');
  expect(be.logs.get('notes')!.length).toBe(logLines);
  expect(be.logs.has('notes.selftest')).toBe(false);
  expect(be.storeRead('notes.selftest')).toBe(null);
  expect(JSON.parse(be.storeRead('notes')!).tab).toBe('all');
  // A fresh mount starts from the real data again.
  shared.markScratch('notes.selftest', 'notes');
  expect(shared.appDoc('notes.selftest').getMap('shared').get('items')).toBe(3);
  shared.dropScratch('notes.selftest');
});
