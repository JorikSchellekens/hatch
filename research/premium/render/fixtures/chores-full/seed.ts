// Made-up content (render fixture, research only).
import hatch from 'hatch';
const members = [
  { id: 'me', name: 'Jo', me: true, online: true, creator: true },
  { id: 'sam', name: 'Sam', me: false, online: true, creator: false },
  { id: 'alex', name: 'Alexandra Constantinopoulos', me: false, online: false, creator: false },
];
(globalThis as any).__HATCH_GROUPS = [{ id: 'g1', name: 'Flat 3', appId: 'chores-full', appName: 'Flat 3', me: 'me', creator: 'me', members, online: 2, lastSync: Date.now() - 120000, writable: true, removed: false }];
const db: any = hatch.data('g1');
const day = 86400000;
const order = members.map((m) => m.id);
for (const [name, everyDays, ago] of [['Bins', 7, 9], ['Kitchen floor and the worktops', 3, 1], ['Water the plants', 1, 0]] as const)
  void db.add('chores', { name, everyDays, order }, { at: Date.now() - ago * day });
