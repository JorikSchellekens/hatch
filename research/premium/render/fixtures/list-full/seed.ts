// Made-up content (render fixture, research only).
import hatch from 'hatch';
const members = [
  { id: 'me', name: 'Jo', me: true, online: true, creator: true },
  { id: 'sam', name: 'Sam', me: false, online: true, creator: false },
  { id: 'alex', name: 'Alexandra Constantinopoulos', me: false, online: false, creator: false },
];
(globalThis as any).__HATCH_GROUPS = [{ id: 'g1', name: 'Flat 3', appId: 'list-full', appName: 'Flat 3', me: 'me', creator: 'me', members, online: 2, lastSync: Date.now() - 120000, writable: true, removed: false }];
const db: any = hatch.data('g1');
const day = 86400000;
for (const [name, done] of [['Milk', false], ['Sourdough', false], ['Lemons', true], ['Washing powder, the one without perfume for Sam', false], ['Coffee', true]] as const) void db.put('items', name.toLowerCase().replace(/[^a-z]+/g, '-').slice(0, 48), { name, done });
