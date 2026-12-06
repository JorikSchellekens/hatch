// Chores: whose turn it is and when it is due. Pure, shared by the app and its sync test.
import type { GroupRecord } from 'hatch';

/** A chore goes round `order` (member ids). */
export type Chore = { name: string; everyDays: number; order: string[] };
export type Done = { chore: string };

export const DAY = 24 * 60 * 60 * 1000;

export type Status = { chore: GroupRecord<Chore>; turn: string | null; lastDone: number | null; due: number; overdue: boolean };

/** Whose turn: the person after whoever did it last (or the first in order). Due: last done + every. */
export function status(chore: GroupRecord<Chore>, done: GroupRecord<Done>[], now: number): Status {
  const log = done.filter((d) => d.chore === chore.id).sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  const last = log[log.length - 1] ?? null;
  const order = chore.order;
  let turn: string | null = order[0] ?? null;
  if (last && order.length) {
    const i = order.indexOf(last.by);
    turn = order[(i + 1) % order.length];
  }
  const lastDone = last?.at ?? null;
  const due = (lastDone ?? chore.at) + chore.everyDays * DAY;
  return { chore, turn, lastDone, due, overdue: now > due };
}

/** Times each member did any chore, most first. */
export function scores(done: GroupRecord<Done>[]): { member: string; count: number }[] {
  const m = new Map<string, number>();
  for (const d of done) m.set(d.by, (m.get(d.by) ?? 0) + 1);
  return [...m.entries()].map(([member, count]) => ({ member, count })).sort((a, b) => b.count - a.count || (a.member < b.member ? -1 : 1));
}
