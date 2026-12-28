// What another phone or a broken caller may send: refused, with the process and
// everyone else's data still there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import createTestnet from 'hyperdht/testnet.js';
import { Decoder, encodeBin, encodeJson, MAX_BIN, MAX_LINE, MAX_MESSAGE, PART } from '../src/frames.js';
import { MAX_PAGE, MAX_RECORD } from '../src/scope.js';
import { setup, groupOf, until } from './helpers.js';
import { spawnProcess, bareBin } from './client.js';

const runtime = process.env.HATCH_BARE_RUNTIME ?? (bareBin() ? 'bare' : 'node');

function decode(chunks) {
  const got = { json: [], bin: [], bad: [] };
  const d = new Decoder((o) => got.json.push(o), (m, b) => got.bin.push({ m, b }), (w) => got.bad.push(w));
  for (const c of chunks) d.push(c);
  return got;
}
const cut = (buf, n) => Array.from({ length: Math.ceil(buf.length / n) }, (_, i) => buf.subarray(i * n, (i + 1) * n));

test('a long message arrives whole, in any pieces, between short ones', () => {
  const big = { id: 2, r: 'é'.repeat(3 * PART) };
  const wire = Buffer.concat([encodeJson({ id: 1 }), encodeJson(big), encodeBin({ meta: { a: 1 } }, Buffer.from([1, 2])), encodeJson({ id: 3 })]);
  for (const n of [65536, 99991, wire.length]) {
    const got = decode(cut(wire, n));
    assert.deepEqual(got.json, [{ id: 1 }, big, { id: 3 }]);
    assert.deepEqual([...got.bin[0].b], [1, 2]);
    assert.deepEqual(got.bad, []);
  }
  for (const size of [PART - 12, PART - 11, PART - 10, PART, 2 * PART - 11]) assert.equal(decode([encodeJson({ r: 'x'.repeat(size) })]).json[0].r.length, size);
});

test('too big to send is an error for the sender', () => {
  assert.throws(() => encodeJson({ r: 'x'.repeat(MAX_MESSAGE) }), { code: 'TOO_BIG' });
  assert.throws(() => encodeBin({}, Buffer.alloc(MAX_BIN + 1)), { code: 'TOO_BIG' });
});

test('what cannot be read is skipped and the next message still arrives', () => {
  const next = encodeJson({ id: 9 });
  const long = Buffer.from('x'.repeat(MAX_LINE + 10) + '\n');
  const part = (j, b) => Buffer.concat([Buffer.from(JSON.stringify({ bin: 1, n: b.length, j }) + '\n'), b]);
  const cases = {
    'a long line at once': [long],
    'a long line in pieces': cut(long, 65536),
    'no JSON': [Buffer.from('{nope\n')],
    'a number': [Buffer.from('5\n')],
    'null': [Buffer.from('null\n')],
    'bytes that are no text': [Buffer.from([0xff, 0xfe, 10])],
    'a negative size': [Buffer.from('{"bin":1,"n":-5}\n')],
    'a size that is no number': [Buffer.from('{"bin":1,"n":"many"}\n')],
    'a binary frame past the limit': [Buffer.from(`{"bin":1,"n":${MAX_BIN + 1}}\n`), ...cut(Buffer.alloc(MAX_BIN + 1), 1 << 20)],
    'a message past the limit': [...Array.from({ length: MAX_MESSAGE / PART + 1 }, () => part(1, Buffer.alloc(PART, 120))), part(2, Buffer.from('x'))],
    'parts that make no JSON': [part(1, Buffer.from('{"a"')), part(2, Buffer.from('oops'))],
  };
  for (const [what, chunks] of Object.entries(cases)) {
    const got = decode([...chunks, next]);
    assert.deepEqual(got.json, [{ id: 9 }], what);
    assert.equal(got.bad.length, 1, what);
  }
});

test(`the data process outlives bad calls and carries big data (${runtime})`, async (t) => {
  const testnet = await createTestnet(3);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hatch-hostile-'));
  const p = spawnProcess(runtime, ['groups', '--dir', dir, '--bootstrap', testnet.bootstrap.map((b) => `${b.host}:${b.port}`).join(',')]);
  t.after(async () => { p.kill(); await testnet.destroy(); fs.rmSync(dir, { recursive: true, force: true }); });
  await p.waitEvent((e) => e.type === 'ready');
  const put = (id, v) => p.callAs('notes', 'put', { c: 'notes', id, v });
  await put('first', { text: 'hello' });

  // One line with the bytes in it, as an older Hatch or a broken caller sends it.
  p.child.stdin.write(`{"id":99999,"m":"filePut","as":"notes","a":[{"base64":"${'A'.repeat(3 << 20)}"}]}\n`);
  p.child.stdin.write('{broken\n');
  assert.equal((await p.callAs('notes', 'get', { c: 'notes', id: 'first' })).text, 'hello');

  // A 3 MB file inside a message, and one Hatch wrote down.
  const bytes = Buffer.alloc(3 << 20, 7);
  const ref = await p.callAs('notes', 'filePut', { base64: bytes.toString('base64'), name: 'photo.jpg', type: 'image/jpeg' });
  assert.equal(ref.size, bytes.length);
  const there = await p.callAs('notes', 'fileGet', { ref });
  assert.ok(fs.readFileSync(there.path).equals(bytes));
  const own = path.join(dir, 'in');
  fs.writeFileSync(own, bytes);
  assert.equal((await p.request({ m: 'filePut', as: 'notes', a: [{ name: 'b' }], file: own })).size, bytes.length);
  await assert.rejects(p.callAs('notes', 'filePut', { path: own }), /as bytes/);

  // A page over 1 MB.
  const text = 'x'.repeat(60_000);
  await p.callAs('notes', 'write', { ops: Array.from({ length: 40 }, (_, i) => ({ t: 'put', c: 'long', id: 'r' + i, v: { text } })) });
  assert.equal((await p.callAs('notes', 'records', { c: 'long', limit: 500 })).items.length, 40);
  await assert.rejects(put('huge', { text: 'x'.repeat(70_000) }), { code: 'TOO_BIG' });
  assert.equal(p.events.some((e) => e.type === 'fatal'), false);
});

test('pages stop at their size and go on with next; a record cannot grow past reading', async (t) => {
  const { engines: [a], teardown } = await setup(1);
  t.after(teardown);
  const text = 'x'.repeat(60_000);
  const n = Math.ceil(MAX_PAGE / 60_000) + 5;
  await a.write({ ns: 'notes', ops: Array.from({ length: n }, (_, i) => ({ t: 'put', c: 'long', id: 'r' + i, v: { text }, at: i })) });
  for (const order of ['newest', 'oldest', 'id']) {
    const one = await a.records({ ns: 'notes', c: 'long', limit: 500, order });
    assert.ok(one.next && one.items.length < n);
    const two = await a.records({ ns: 'notes', c: 'long', limit: 500, order, after: one.next });
    assert.equal(two.next, null);
    assert.equal(new Set([...one.items, ...two.items].map((r) => r.id)).size, n, order);
  }
  await a.put({ ns: 'notes', c: 'one', id: 'a', v: { n: 1 } });
  const grow = async () => { for (let i = 0; i < 30; i++) await a.update({ ns: 'notes', c: 'one', id: 'a', v: { ['f' + i]: text } }); };
  await assert.rejects(grow(), { code: 'TOO_BIG' });
  await assert.rejects(a.write({ ns: 'notes', ops: Array.from({ length: 30 }, (_, i) => ({ t: 'update', c: 'one', id: 'a', v: { ['g' + i]: text } })) }), { code: 'TOO_BIG' });
  assert.equal((await a.get({ ns: 'notes', c: 'one', id: 'a' })).n, 1);
});

test('a member can write anything: the others keep going', async (t) => {
  const { engines: [a, b], teardown } = await setup(2);
  t.after(teardown);
  const { id } = await groupOf([a, b]);
  await a.put({ ns: 'mine', c: 'notes', id: 'own', v: { text: 'mine' } });
  const scope = b.scopes.get(id).scope;
  const no = { toString: 1, valueOf: 1 }; // cannot be turned into text
  const nested = (n) => { let v = 1; for (let i = 0; i < n; i++) v = { v }; return v; };
  const put = (rid, v, more) => ({ t: 'put', ns: '_', c: 'trip.expenses', id: rid, v, at: 1, ...more });
  const key = 'ab'.repeat(32);
  const ops = [
    5, [], 'x', { t: no },
    put('names', { constructor: 1, toString: 'a', hasOwnProperty: true, valueOf: 2, n: 1 }),
    put('names', { constructor: 2, toString: 5 }),
    put('proto', JSON.parse('{"__proto__":{"x":1},"n":1}')),
    put('time', { n: 1e308 }, { at: 1e308 }), put('time2', { n: 1e308 }, { at: no }),
    put(no, { n: 1 }), put(['x'], { n: 1 }), put('c', { n: 1 }, { c: no }), put('c', { n: 1 }, { c: ['trip.expenses'] }), put('v', null), put('v', [1]), put('v', 'text'),
    { t: 'update', c: 'trip.expenses', id: no, v: {} }, { t: 'del', c: no, id: no },
    { t: 'member', device: key, writer: 'zz'.repeat(32), name: no }, { t: 'member', device: no, writer: no },
    { t: 'member', device: key, writer: 'cd'.repeat(32), name: no },
    { t: 'member', device: 'x'.repeat(100_000), writer: 'ef'.repeat(32), name: 'long' },
    { t: 'invite', id: 'bad1', publicKey: 'zz', discoveryKey: 'zz', expires: 9e15 }, { t: 'invite', id: 'bad2', publicKey: no, discoveryKey: no, expires: no }, { t: 'invite', id: 'bad3' },
    { t: 'uninvite', id: no }, { t: 'meta', creator: no }, { t: 'rename', name: no }, { t: 'app', link: no }, { t: 'remove', device: no }, { t: 'rekey', device: b.device, writer: 'zz', base: no },
    { t: 'moved', key: 5, sealed: { [a.device]: 'zz' } }, { t: 'upgrade', scope: no },
    put('deep', nested(400)), put('deeper', nested(3000)),
    put('big', { text: 'x'.repeat(5 * MAX_RECORD) }),
  ];
  for (const op of ops) await scope.append(op);
  // A block that is no JSON at all.
  const enc = scope.base.valueEncoding;
  scope.base.valueEncoding = { preencode: (s) => { s.end += 5; }, encode: (s) => { s.buffer.set(Buffer.from('{nope'), s.start); s.start += 5; }, decode: () => ({}) };
  await scope.append({});
  scope.base.valueEncoding = enc;
  await b.put({ scope: id, c: 'trip.expenses', id: 'honest', v: { what: 'Dinner', amount: 60 } });

  const row = await until(() => a.get({ scope: id, c: 'trip.expenses', id: 'honest' }), 30000, 'the honest record after the bad ones');
  assert.equal(row.amount, 60);
  const page = await a.records({ scope: id, c: 'trip.expenses', limit: 500 });
  assert.equal(page.tooBig, 2); // deep and big; the op with deeper did nothing
  assert.ok(page.items.some((r) => r.id === 'names'));
  await assert.rejects(a.get({ scope: id, c: 'trip.expenses', id: 'big' }), { code: 'TOO_BIG' });
  const info = await a.info(id);
  assert.ok(info.members.every((m) => m.id.length === 64 && typeof m.name === 'string'));
  assert.ok(JSON.stringify(info).length < 5000);
  assert.equal((await a.list()).length, 1);
  await a.totals({ scope: id, c: 'trip.expenses' });
  // The creator can still delete what is too big, let people in and take the member out.
  assert.equal(await a.del({ scope: id, c: 'trip.expenses', id: 'big' }), true);
  assert.ok((await a.invite(id)).link);
  const moved = await a.remove(id, b.device);
  assert.ok((await a.records({ scope: moved.id, c: 'trip.expenses', limit: 500 })).items.some((r) => r.id === 'honest'));
  assert.equal((await a.get({ ns: 'mine', c: 'notes', id: 'own' })).text, 'mine');
});

test('a group that cannot go on ends alone', async (t) => {
  const { engines: [a], teardown } = await setup(1);
  t.after(teardown);
  const g = await a.create({ appId: 'trip', name: 'Broken' });
  a.scopes.get(g.id).scope.base._onError(new Error('damaged'));
  await until(() => a.events.find((e) => e.type === 'error' && e.where === 'scope'), 5000, 'the error event');
  await a.put({ ns: 'mine', c: 'notes', id: 'x', v: { n: 1 } });
  assert.equal((await a.get({ ns: 'mine', c: 'notes', id: 'x' })).n, 1);
});
