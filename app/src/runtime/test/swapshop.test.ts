// Swapshop's rules (apps-default/swapshop/logic.ts): got-it by link identity, who shows on
// which plank, what can go up.
import { expect, test } from 'bun:test';
import { ID_RE } from '../../../../packages/bare/src/scope.js';
import { gotFrom, peopleLine, planks, recordId, shopLine, shareIdOf, shelvable, shopRows, staleFields, type LocalApp, type ShelvedRecord } from '../../../../apps-default/swapshop/logic';

const link = (id: string) => `https://hatch.mempoolsurfer.com/a/${id}#eyJ2IjoxfQ`;
const A = 'a1b2c3d4e5f60718';
const B = '0011223344556677';
const app = (id: string, more: Partial<LocalApp> = {}): LocalApp => ({ id, name: id, color: null, ready: true, origin: 'local', iconStamp: null, shareId: null, ...more });
const rec = (owner: string, appId: string, l: string, more: Partial<ShelvedRecord> = {}): ShelvedRecord => ({ id: `${owner}_${appId}`, app: appId, name: appId, color: null, icon: null, link: l, owner, by: owner, ...more });
const members = [
  { id: 'me', name: 'Jo', me: true },
  { id: 'sam', name: 'Sam', me: false },
  { id: 'alex', name: 'Alex', me: false },
];

test('share ids: only Hatch share links', () => {
  expect(shareIdOf(link(A))).toBe(A);
  expect(shareIdOf(`https://evil.example/a/${A}#x`)).toBe(null);
  expect(shareIdOf(`https://hatch.mempoolsurfer.com/j/${A}#x`)).toBe(null);
});

test('got it is by link identity, not by name', () => {
  const apps = [app('espresso-2', { name: 'Espresso', origin: 'received', shareId: A }), app('budget', { name: 'Budget' })];
  expect(gotFrom(link(A), apps)?.id).toBe('espresso-2');
  // Same name, different link: not got.
  expect(gotFrom(link(B), [app('budget', { name: 'Budget' })])).toBe(null);
});

test('planks: friends with new apps first, own items apart, forged records dropped', () => {
  const apps = [app('x', { origin: 'received', shareId: A })];
  const recs = [
    rec('alex', 'water', link(A)), // got
    rec('sam', 'plants', link(B)), // new
    rec('me', 'chores', link(B)),
    rec('alex', 'fake', link(B), { by: 'sam' }), // written by someone else
    rec('sam', 'other', link(B), { id: 'alex_other' }), // id does not match owner
    rec('sam', 'site', 'https://evil.example/a/0011223344556677#x'),
    rec('gone', 'left', link(B)), // no longer a member
  ];
  const p = planks(recs, members, apps);
  expect(p.friends.map((f) => [f.member.name, f.items.map((i) => i.app), f.fresh])).toEqual([
    ['Sam', ['plants'], 1],
    ['Alex', ['water'], 0],
  ]);
  expect(p.mine.map((r) => r.app)).toEqual(['chores']);
});

test('what can go up: own, built, not Swapshop; built-in apps count', () => {
  const ids = shelvable([app('swapshop'), app('chores'), app('half', { ready: false }), app('from-sam', { origin: 'received' }), app('automations')]).map((a) => a.id);
  expect(ids).toEqual(['automations', 'chores']);
});

test('records follow the app; names of people read naturally', () => {
  expect(staleFields(rec('me', 'a', link(A), { name: 'Old' }), app('a', { name: 'New' }))).toEqual({ name: 'New' });
  expect(staleFields(rec('me', 'a', link(A)), app('a'))).toBe(null);
  expect(peopleLine(members)).toBe('Sam, Alex and you');
  expect(peopleLine([members[0]])).toBe('Just you');
});

test('a shop card says "just you" once', () => {
  const me = members.find((m) => m.me)!;
  expect(shopLine([me], 'Just you so far')).toBe('Just you so far');
  expect(shopLine(members, '2 of 3 here now')).toBe('Sam, Alex and you. 2 of 3 here now');
});

test('record ids fit the data engine with real member ids (64 hex): put up failed on build 258', () => {
  const me = 'f'.repeat(64);
  const ids = ['automations', 'pomodoro', 'a'.repeat(64), 'my.app', 'my-app', 'x'.repeat(47), 'x'.repeat(48)].map((a) => recordId(me, a));
  for (const id of ids) expect(ID_RE.test(id)).toBe(true);
  expect(new Set(ids).size).toBe(ids.length);
  expect(recordId(me, 'pomodoro')).toBe(`${'f'.repeat(16)}_pomodoro`);
  // planks still finds your own record under the new id.
  const mine = { id: recordId(me, 'chores'), app: 'chores', name: 'Chores', color: null, icon: null, link: link(A), owner: me, by: me };
  expect(planks([mine], [{ id: me, name: 'Jo', me: true }], []).mine.map((r) => r.app)).toEqual(['chores']);
});

test('the shop as one list: a name, then its apps with the card ends marked; got follows the link', () => {
  const apps = [app('x', { origin: 'received', shareId: A })];
  const p = planks(
    [rec('sam', 'plants', link(B)), rec('sam', 'water', link(A)), rec('alex', 'one', link(A)), rec('me', 'chores', link(B))],
    members,
    apps
  );
  expect(shopRows(p, apps).map((r) => (r.kind === 'head' ? [r.title, r.count] : [r.r.app, r.first, r.last, r.kind === 'app' ? r.got : 'mine']))).toEqual([
    ['Sam', 2],
    ['plants', true, false, false],
    ['water', false, true, true],
    ['Alex', 1],
    ['one', true, true, true],
    ['Shared by you', null],
    ['chores', true, true, 'mine'],
  ]);
  const keys = shopRows(p, apps).map((r) => r.key);
  expect(new Set(keys).size).toBe(keys.length);
  expect(shopRows({ friends: [], mine: [] }, [])).toEqual([]);
});
