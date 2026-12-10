// One trip group with three people and a few expenses (render fixture, research only).
import hatch from 'hatch';
const members = [
  { id: 'me', name: 'Jo', me: true, online: true, creator: true },
  { id: 'sam', name: 'Sam', me: false, online: true, creator: false },
  { id: 'alex', name: 'Alex', me: false, online: false, creator: false },
];
(globalThis as any).__HATCH_GROUPS = [{ id: 'g1', name: 'Lisbon', appId: 'trip-lisbon', appName: 'Trip Split', me: 'me', creator: 'me', members, online: 2, lastSync: Date.now() - 120000, writable: true, removed: false }];
const db = hatch.data('g1');
const day = 86400000;
for (const [what, cents, paidBy, ago] of [['Flights', 41200, 'me', 5], ['Apartment', 63000, 'sam', 4], ['Dinner at Taberna', 8640, 'alex', 1], ['Tram passes', 2400, 'me', 0]] as const)
  void db.add('expenses', { what, cents, paidBy, split: [] }, { at: Date.now() - ago * day });
