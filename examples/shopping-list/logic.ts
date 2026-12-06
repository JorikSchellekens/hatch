// Shopping List. Pure, shared by the app and its sync test.
import type { GroupRecord } from 'hatch';

export type Item = { name: string; done: boolean; qty?: number };

/** Still to get first (oldest first), then got (most recent first). */
export function sorted(items: GroupRecord<Item>[]): GroupRecord<Item>[] {
  const todo = items.filter((i) => !i.done).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  const done = items.filter((i) => i.done).sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1));
  return [...todo, ...done];
}

/** A stable id from the name, so two people adding "Milk" offline get one item. */
export function itemId(name: string): string {
  const s = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
  return s || 'item';
}
