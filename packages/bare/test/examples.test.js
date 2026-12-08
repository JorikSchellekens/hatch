// The eight group examples (examples/*/logic.ts): two (or three) phones in one
// process, on a local DHT, write what each app's screen writes, and every
// phone works out the same result. Records go through the real engine
// (encrypted Autobase, blind-pairing join, swarm sync).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, until, groupOf } from './helpers.js';

const ex = (name) => import(new URL(`../../../examples/${name}/logic.ts`, import.meta.url).href);

/** Waits until every engine sees `n` records in collection c, then returns each engine's list. */
async function synced(engines, id, c, n, what = c) {
  const out = [];
  for (const e of engines) {
    out.push(await until(async () => {
      const r = await e.t.query(id, c);
      return r.length === n ? r : null;
    }, 30000, `${what} on every phone`));
  }
  return out;
}

const file = { core: 'ab'.repeat(32), blob: { byteOffset: 0, blockOffset: 0, blockLength: 1, byteLength: 3 }, size: 3, name: 'x', type: 'image/jpeg' };

test('trip-split: expenses from both phones give the same balances and payments', async (t) => {
  const { engines, teardown } = await setup(3);
  t.after(teardown);
  const [a, b, c] = engines;
  const L = await ex('trip-split');
  const { id } = await groupOf(engines, { appId: 'trip-split', name: 'Lisbon' });
  const members = [a.device, b.device, c.device];
  await a.t.put(id, 'expenses', 'e1', { what: 'Dinner', cents: 9000, paidBy: a.device, split: [] });
  await b.t.put(id, 'expenses', 'e2', { what: 'Taxi', cents: 3000, paidBy: b.device, split: [a.device, b.device] });
  await c.t.put(id, 'expenses', 'e3', { what: 'Museum', cents: 1001, paidBy: c.device, split: [] });
  const lists = await synced(engines, id, 'expenses', 3);
  const results = lists.map((l) => JSON.stringify(L.settleUp(L.balances(l, members))));
  assert.equal(new Set(results).size, 1, 'every phone agrees');
  const bal = L.balances(lists[0], members);
  assert.equal(Object.values(bal).reduce((x, y) => x + y, 0), 0, 'balances sum to zero');
  const pay = L.settleUp(bal);
  // Settling: everyone ends at zero.
  const after = { ...bal };
  for (const p of pay) {
    after[p.from] += p.cents;
    after[p.to] -= p.cents;
  }
  assert.deepEqual(Object.values(after), [0, 0, 0]);
});

test('photo-feed: photos and likes from both phones, one like per person', async (t) => {
  const { engines, teardown } = await setup(2);
  t.after(teardown);
  const [a, b] = engines;
  const L = await ex('photo-feed');
  const { id } = await groupOf(engines, { appId: 'photo-feed', name: 'Beach' });
  const real = await a.t.filePut(id, { base64: Buffer.from('jpg').toString('base64'), name: 'a.jpg', type: 'image/jpeg' });
  await a.t.put(id, 'photos', 'p1', { file: real, caption: 'Sunset' }, 1000);
  await b.t.put(id, 'photos', 'p2', { file, caption: 'Waves' }, 2000);
  await synced(engines, id, 'photos', 2);
  await a.t.put(id, 'likes', L.likeId('p2', a.device), { photo: 'p2' });
  await b.t.put(id, 'likes', L.likeId('p2', b.device), { photo: 'p2' });
  await b.t.put(id, 'likes', L.likeId('p2', b.device), { photo: 'p2' }); // twice: still one
  const [la, lb] = await synced(engines, id, 'likes', 2);
  const fa = L.feed(await a.t.query(id, 'photos'), la, a.device);
  const fb = L.feed(await b.t.query(id, 'photos'), lb, b.device);
  assert.deepEqual(fa.map((p) => [p.caption, p.likes]), [['Waves', 2], ['Sunset', 0]]);
  assert.deepEqual(fb.map((p) => [p.caption, p.likes]), [['Waves', 2], ['Sunset', 0]]);
  // b opens a's photo: the bytes come from a's phone.
  const got = await b.t.fileGet(id, real);
  assert.equal((await import('fs')).readFileSync(got.path, 'utf8'), 'jpg');
});

test('file-drop: a file added on one phone opens on the other', async (t) => {
  const { engines, teardown } = await setup(2);
  t.after(teardown);
  const [a, b] = engines;
  const L = await ex('file-drop');
  const { id } = await groupOf(engines, { appId: 'file-drop', name: 'Docs' });
  const bytes = Buffer.alloc(300 * 1024, 7);
  const ref = await a.t.filePut(id, { base64: bytes.toString('base64'), name: 'tickets.pdf', type: 'application/pdf' });
  await a.t.put(id, 'files', 'f1', { file: ref, note: 'Train tickets' });
  const [, lb] = await synced(engines, id, 'files', 1);
  const shelf = L.shelf(lb);
  assert.equal(shelf.total, 300 * 1024);
  assert.equal(L.size(shelf.total), '300 KB');
  const got = await b.t.fileGet(id, shelf.items[0].file);
  assert.equal(got.size, bytes.length);
});

test('group-chat: messages, reactions and read marks', async (t) => {
  const { engines, teardown } = await setup(3);
  t.after(teardown);
  const [a, b, c] = engines;
  const L = await ex('group-chat');
  const { id } = await groupOf(engines, { appId: 'group-chat', name: 'Friends' });
  await a.t.put(id, 'messages', 'm1', { text: 'Dinner at 8?' }, 1000);
  await b.t.put(id, 'messages', 'm2', { text: 'Yes' }, 2000);
  await synced(engines, id, 'messages', 2);
  await c.t.put(id, 'reactions', L.reactionId('m1', c.device, 'heart'), { msg: 'm1', kind: 'heart' });
  await b.t.put(id, 'reactions', L.reactionId('m1', b.device, 'heart'), { msg: 'm1', kind: 'heart' });
  await c.t.put(id, 'reads', c.device, { upTo: 2000 });
  await b.t.put(id, 'reads', b.device, { upTo: 1000 });
  await synced(engines, id, 'reactions', 2);
  await synced(engines, id, 'reads', 2);
  for (const e of engines) {
    const th = L.thread(await e.t.query(id, 'messages'), await e.t.query(id, 'reactions'), await e.t.query(id, 'reads'), e.device);
    assert.deepEqual(th.map((m) => m.text), ['Dinner at 8?', 'Yes']);
    assert.deepEqual(th[0].reactions.map((r) => [r.kind, r.count]), [['heart', 2]]);
    assert.deepEqual(th[0].seenBy, [b.device, c.device].filter((d) => d !== e.device).sort());
    assert.deepEqual(th[1].seenBy, [c.device].filter((d) => d !== e.device));
  }
  assert.equal(L.unread(await a.t.query(id, 'messages'), await a.t.query(id, 'reads'), a.device), 1);
});

test('shopping-list: offline adds of the same thing merge into one item', async (t) => {
  const { engines, teardown } = await setup(2);
  t.after(teardown);
  const [a, b] = engines;
  const L = await ex('shopping-list');
  const { id } = await groupOf(engines, { appId: 'shopping-list', name: 'Flat 3' });
  await a.suspend();
  await b.suspend();
  await a.t.put(id, 'items', L.itemId('Milk '), { name: 'Milk', done: false });
  await b.t.put(id, 'items', L.itemId('milk'), { name: 'milk', done: false });
  await b.t.put(id, 'items', L.itemId('Bread'), { name: 'Bread', done: false });
  await a.t.patch(id, 'items', L.itemId('Milk'), { done: true });
  await a.resume();
  await b.resume();
  await synced(engines, id, 'items', 2);
  const view = async (e) => JSON.stringify(L.sorted(await e.t.query(id, 'items')).map((i) => [i.id, i.done]));
  await until(async () => (await view(a)) === (await view(b)), 30000, 'same list on both phones');
  assert.deepEqual(JSON.parse(await view(a)).map((x) => x[0]).sort(), ['bread', 'milk']);
});

test('meetup-poll: votes from three phones pick the same best option', async (t) => {
  const { engines, teardown } = await setup(3);
  t.after(teardown);
  const [a, b, c] = engines;
  const L = await ex('meetup-poll');
  const { id } = await groupOf(engines, { appId: 'meetup-poll', name: 'Dinner' });
  await a.t.put(id, 'options', 'fri', { label: 'Friday 19:00' }, 1);
  await b.t.put(id, 'options', 'sat', { label: 'Saturday 18:00' }, 2);
  await synced(engines, id, 'options', 2);
  await a.t.put(id, 'votes', L.voteId('fri', a.device), { option: 'fri', answer: 'yes' });
  await a.t.put(id, 'votes', L.voteId('sat', a.device), { option: 'sat', answer: 'maybe' });
  await b.t.put(id, 'votes', L.voteId('sat', b.device), { option: 'sat', answer: 'yes' });
  await c.t.put(id, 'votes', L.voteId('sat', c.device), { option: 'sat', answer: 'yes' });
  await c.t.put(id, 'votes', L.voteId('fri', c.device), { option: 'fri', answer: 'no' });
  await c.t.put(id, 'votes', L.voteId('fri', c.device), { option: 'fri', answer: 'maybe' }); // changed their mind
  // c's changed answer replaces their first one: still 5 votes, and fri gets a maybe.
  const want = JSON.stringify([['sat', 5], ['fri', 3]]);
  for (const e of engines) {
    await until(async () => JSON.stringify(L.tally(await e.t.query(id, 'options'), await e.t.query(id, 'votes')).map((x) => [x.option.id, x.score])) === want, 30000, 'same tally');
    assert.equal((await e.t.query(id, 'votes')).length, 5);
  }
});

test('chores: the turn moves on when someone marks a chore done', async (t) => {
  const { engines, teardown } = await setup(2);
  t.after(teardown);
  const [a, b] = engines;
  const L = await ex('chores');
  const { id } = await groupOf(engines, { appId: 'chores', name: 'House' });
  await a.t.put(id, 'chores', 'bins', { name: 'Bins', everyDays: 7, order: [a.device, b.device] }, 0);
  await synced(engines, id, 'chores', 1);
  await a.t.put(id, 'done', 'd1', { chore: 'bins' }, L.DAY);
  await synced(engines, id, 'done', 1);
  for (const e of engines) {
    const s = L.status((await e.t.query(id, 'chores'))[0], await e.t.query(id, 'done'), 2 * L.DAY);
    assert.equal(s.turn, b.device);
    assert.equal(s.due, 8 * L.DAY);
    assert.equal(s.overdue, false);
  }
  await b.t.put(id, 'done', 'd2', { chore: 'bins' }, 9 * L.DAY);
  await synced(engines, id, 'done', 2);
  const s = L.status((await a.t.query(id, 'chores'))[0], await a.t.query(id, 'done'), 20 * L.DAY);
  assert.equal(s.turn, a.device);
  assert.equal(s.overdue, true);
  assert.deepEqual(L.scores(await a.t.query(id, 'done')).map((x) => x.count), [1, 1]);
});

test('word-game: turns alternate, an offline move out of turn does not count, leaderboard agrees', async (t) => {
  const { engines, teardown } = await setup(2);
  t.after(teardown);
  const [a, b] = engines;
  const L = await ex('word-game');
  const { id } = await groupOf(engines, { appId: 'word-game', name: 'Words' });
  await a.t.put(id, 'games', 'g1', { letters: 'TRAINSOEL', players: [a.device, b.device], rounds: 2 });
  await synced(engines, id, 'games', 1);
  await a.t.put(id, 'moves', L.moveId('g1', 0), { game: 'g1', n: 0, word: 'train' });
  await synced(engines, id, 'moves', 1);
  // b plays move 1, and a (offline, impatient) also writes a move 2 out of order: it waits for its turn.
  await b.t.put(id, 'moves', L.moveId('g1', 1), { game: 'g1', n: 1, word: 'snore' });
  await b.t.put(id, 'moves', L.moveId('g1', 2), { game: 'g1', n: 2, word: 'lit' }); // b out of turn: does not count
  await synced(engines, id, 'moves', 3);
  for (const e of engines) {
    const st = L.replay((await e.t.query(id, 'games'))[0], await e.t.query(id, 'moves'));
    assert.equal(st.moves.length, 2);
    assert.equal(st.turn, a.device);
  }
  await a.t.put(id, 'moves', L.moveId('g1', 2), { game: 'g1', n: 2, word: 'rails' });
  await b.t.put(id, 'moves', L.moveId('g1', 3), { game: 'g1', n: 3, word: 'toe' });
  const lists = await until(async () => {
    const out = [];
    for (const e of engines) {
      const st = L.replay((await e.t.query(id, 'games'))[0], await e.t.query(id, 'moves'));
      if (!st.over) return null;
      out.push(st);
    }
    return out;
  }, 30000, 'game over on both phones');
  const boards = lists.map((st) => JSON.stringify(L.leaderboard([st])));
  assert.equal(boards[0], boards[1]);
  const board = L.leaderboard([lists[0]]);
  assert.equal(board[0].member, a.device, 'TRAIN + RAILS beats SNORE + TOE');
  assert.equal(board[0].wins, 1);
});
