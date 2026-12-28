// Trip Split: who paid what, who owes whom. Pure, shared by the app and its sync test.
import type { DataRecord } from 'hatch';

/** An expense. `split` is who shares it (member ids); empty means everyone. */
export type Expense = { what: string; cents: number; paidBy: string; split: string[] };

/** Net per member in cents: positive means they are owed money. */
export function balances(expenses: DataRecord<Expense>[], members: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of members) out[m] = 0;
  for (const e of expenses) {
    const who = e.split.length ? e.split : members;
    if (!who.length || !(e.cents > 0)) continue;
    out[e.paidBy] = (out[e.paidBy] ?? 0) + e.cents;
    // Split in whole cents; the first people in id order take the leftover cents.
    const sorted = [...who].sort();
    const share = Math.floor(e.cents / sorted.length);
    let left = e.cents - share * sorted.length;
    for (const m of sorted) {
      const extra = left > 0 ? 1 : 0;
      left -= extra;
      out[m] = (out[m] ?? 0) - share - extra;
    }
  }
  return out;
}

/** The fewest simple payments that settle everything: largest debtor pays largest creditor. */
export function settleUp(bal: Record<string, number>): { from: string; to: string; cents: number }[] {
  const owe = Object.entries(bal).filter(([, v]) => v < 0).map(([k, v]) => ({ k, v: -v })).sort((a, b) => b.v - a.v || (a.k < b.k ? -1 : 1));
  const get = Object.entries(bal).filter(([, v]) => v > 0).map(([k, v]) => ({ k, v })).sort((a, b) => b.v - a.v || (a.k < b.k ? -1 : 1));
  const out: { from: string; to: string; cents: number }[] = [];
  let i = 0;
  let j = 0;
  while (i < owe.length && j < get.length) {
    const c = Math.min(owe[i].v, get[j].v);
    if (c > 0) out.push({ from: owe[i].k, to: get[j].k, cents: c });
    owe[i].v -= c;
    get[j].v -= c;
    if (owe[i].v === 0) i++;
    if (get[j].v === 0) j++;
  }
  return out;
}

export const money = (cents: number) => (cents < 0 ? '-' : '') + (Math.abs(cents) / 100).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ',');
