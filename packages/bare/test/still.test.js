// A phone's own view is put together again now and then. Whoever reads meanwhile sees it whole.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, groupOf } from './helpers.js';

test('while Autobase takes the view the others signed, no read misses anything that was there', async (t) => {
  const { engines, teardown } = await setup(2);
  t.after(teardown);
  const [a, b] = engines;
  const { id } = await groupOf(engines);
  const { scope } = b.scopes.get(id);
  const at = { scope: id, ns: '_', c: 'items' };
  const short = [];
  let least = 0;
  const look = async (where) => {
    const n = least;
    const seen = {
      totals: (await b.totals(at)).count,
      since: (await b.totals({ ...at, since: 1 })).count,
      records: (await b.records({ ...at, limit: 500 })).items.length,
      list: (await scope.list('r/')).length,
      get: n ? ((await b.get({ ...at, id: '0-0' })) ? n : 0) : n,
      members: (await b.info(id)).members.length === 2 ? n : 0,
    };
    for (const [how, k] of Object.entries(seen)) if (k < n) short.push(`${where} ${how}: ${k} of ${n}`);
  };
  // An app reads again when it is told that something changed.
  const told = [];
  const onEvent = b.onEvent;
  b.onEvent = (ev) => (onEvent(ev), ev.type === 'change' && told.push(look('told')));
  for (let round = 0; round < 6; round++) {
    for (let i = 0; i < 5; i++) await b.t.put(id, 'items', `${round}-${i}`, { n: 1 });
    least += 5;
    void a.t.put(id, 'items', `a-${round}`, { n: 1 });
    let busy = true;
    const taken = scope.base.forceFastForward().finally(() => (busy = false));
    while (busy) {
      await look('loop');
      await new Promise((r) => setImmediate(r));
    }
    await taken;
  }
  await Promise.all(told);
  assert.deepEqual(short, []);
});
