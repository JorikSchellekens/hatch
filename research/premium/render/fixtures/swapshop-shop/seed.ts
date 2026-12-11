// Swapshop on a shop with two friends' planks and your own (render fixture, research only).
import hatch from 'hatch';
import icons from './icons.json';
const I = icons as Record<string, { name: string; color: string; uri: string }>;
const scene = (globalThis as any).__SWAP_SCENE ?? 'shop';
const members = [
  { id: 'me', name: 'Jo', me: true, online: true, creator: true },
  { id: 'sam', name: 'Sam', me: false, online: true, creator: false },
  { id: 'alex', name: 'Alexandra', me: false, online: false, creator: false },
];
const who = scene === 'alone' ? members.slice(0, 1) : members;
(globalThis as any).__HATCH_GROUPS = scene === 'first' ? [] : [{ id: 'g1', name: 'The flat', appId: 'swapshop', appName: 'Swapshop', me: 'me', creator: 'me', members: who, online: 2, lastSync: Date.now() - 120000, writable: true, removed: false }];
const hex = (n: number) => n.toString(16).padStart(16, '0');
const link = (n: number) => `https://hatch.mempoolsurfer.com/a/${hex(n)}#eyJ2IjoxfQ`;
// This phone's apps: yours, plus one you already got from Sam (by its link id).
const local = [
  ...['automations', 'chores', 'trip-split', 'shopping-list', 'group-chat', 'swapshop'].map((id) => ({ id, name: I[id].name, color: I[id].color, icon: null, ready: true, origin: 'local', from: null, noUpdates: false, iconStamp: 's1', shareId: null })),
  { id: 'espresso', name: 'Espresso', color: '#8D5A3B', icon: null, ready: true, origin: 'received', from: 'Sam', noUpdates: false, iconStamp: 's1', shareId: hex(1) },
];
const iconOf = (id: string) => I[id]?.uri ?? null;
(hatch as any).launcher = {
  miniApps: { list: async () => local, icon: (id: string) => iconOf(id), open: () => true },
  on: () => () => {},
};
(hatch as any).share = { link: async (id: string) => link(100 + id.length) };
const shelf: [string, string, string, string | null, number][] = scene === 'shop' ? [
  ['sam', 'espresso', 'Espresso', null, 1],
  ['sam', 'plants', 'Plant Waterer', null, 2],
  ['sam', 'pomodoro', 'Pomodoro', null, 3],
  ['sam', 'mental-math', 'Mental Math', null, 4],
  ['sam', 'which-model', 'Which Model', null, 5],
  ['alex', 'up-next', 'Up Next', null, 6],
  ['alex', 'shopping-list', 'Shopping List', iconOf('shopping-list'), 7],
  ['me', 'chores', 'Chores', iconOf('chores'), 8],
  ['me', 'trip-split', 'Trip Split', iconOf('trip-split'), 9],
] : [];
const colors: Record<string, string> = { espresso: '#8D5A3B', plants: '#2E7D32', pomodoro: '#C62828', 'mental-math': '#5E35B1', 'which-model': '#7B1FA2', 'up-next': '#1565C0' };
(async () => {
  const db = hatch.data('g1');
  for (const [owner, app, name, icon, n] of shelf) {
    (globalThis as any).__HATCH_BY = owner;
    await db.put('shelf', `${owner}_${app}`, { app, name, color: colors[app] ?? I[app]?.color ?? null, icon, link: link(n), owner, stamp: 's1' });
  }
  (globalThis as any).__HATCH_BY = undefined;
})();
