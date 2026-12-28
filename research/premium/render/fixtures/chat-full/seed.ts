// Made-up content (render fixture, research only).
import hatch from 'hatch';
const members = [
  { id: 'me', name: 'Jo', me: true, online: true, creator: true },
  { id: 'sam', name: 'Sam', me: false, online: true, creator: false },
  { id: 'alex', name: 'Alexandra Constantinopoulos', me: false, online: false, creator: false },
];
(globalThis as any).__HATCH_GROUPS = [{ id: 'g1', name: 'Flat 3', appId: 'chat-full', appName: 'Flat 3', me: 'me', creator: 'me', members, online: 2, lastSync: Date.now() - 120000, writable: true, removed: false }];
const db: any = hatch.data('g1');
const day = 86400000;
for (const [text, by, ago] of [['Who is in tonight?', 'sam', 50], ['Me, back by seven', 'me', 44], ['Same', 'alex', 40], ['I can cook if somebody gets lemons and that bread from the bakery by the station', 'sam', 12], ['On it', 'me', 2]] as const) {
  (globalThis as any).__HATCH_BY = by;
  void db.add('messages', { text }, { at: Date.now() - ago * 60000 });
}
(globalThis as any).__HATCH_BY = 'me';
