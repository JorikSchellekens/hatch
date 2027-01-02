// One search, one rule for Enter. Nothing is lit until you type; then the lit answer stands nearest
// the field and the button says what Enter does with it. Pure; tested in runtime/test/sheet.test.ts.
import { searchSuggestion } from '../../../packages/kit/src/searchSuggestion';
import { openName } from '../runtime/openIntent';
import { S } from '../strings';
import type { Inside } from './inside';

/** What Hatch does with words that name no app. Home may say it better (kit AppSheet `wish`). */
export type Wish = { verb: string; title: string; detail: string };
export type Found<T> = {
  /** Best first. */
  apps: T[];
  wish: Wish | null;
  /** People and things inside other apps, over the apps; on their own when no app has the name. */
  inside: Inside[];
  /** The button's word; null when there is nothing for Enter to do. */
  verb: string | null;
  /** The end of the best app's name, after what was typed. */
  rest: string;
};

const low = (s: string) => s.toLocaleLowerCase();
/** 0 the name starts so, 1 a word in it does, 2 first letters or somewhere inside, 3 not at all. */
function match(label: string, q: string): number {
  const l = low(label);
  if (l.startsWith(q)) return 0;
  const words = l.split(/[\s._-]+/).filter(Boolean);
  if (words.some((_, i) => words.slice(i).join(' ').startsWith(q))) return 1;
  if (q.length > 2 && l.includes(q)) return 2;
  return q.length > 1 && words.length > 1 && words.map((w) => w[0]).join('').startsWith(q) ? 2 : 3;
}

export function wishOf(text: string): Wish {
  const ask = searchSuggestion(text).kind === 'ask';
  return ask ? { verb: S.verbAsk, title: S.wishAsk, detail: S.wishAskDetail } : { verb: S.verbMake, title: S.wishMake, detail: S.wishMakeDetail };
}

export function find<T extends { key: string; label: string }>(items: readonly T[], text: string, o: { used: (key: string) => number; max: number; wish?: (text: string) => Wish | null; inside?: Inside[] }): Found<T> {
  const said = text.trim().replace(/\s+/g, ' ');
  if (!said) return { apps: [], wish: null, inside: [], verb: null, rest: '' };
  // Home knows words that are a wish even when they start like an app's name ("Maps in dark green").
  const own = o.wish?.(said) ?? null;
  const named = openName(said);
  const best = (q: string) =>
    items
      .map((item) => ({ item, m: match(item.label, q) }))
      .filter((x) => x.m < 3)
      .sort((a, b) => Number(low(b.item.label) === q) - Number(low(a.item.label) === q) || a.m - b.m || o.used(b.item.key) - o.used(a.item.key) || a.item.label.localeCompare(b.item.label));
  const hits = own ? [] : best(low(named ?? said));
  const ends = (name: string) => (said.length > 1 && !/\s$/.test(text) && low(name).startsWith(low(said)) ? name.slice(said.length) : '');
  const inside = own ? [] : o.inside ?? [];
  if (!hits.length) {
    if (inside.length) return { apps: [], wish: null, inside, verb: S.verbOpen, rest: ends(inside[0].label) };
    const wish = own ?? wishOf(said);
    return { apps: [], wish, inside: [], verb: wish.verb, rest: '' };
  }
  const rest = ends(hits[0].item.label);
  return { inside, apps: hits.slice(0, o.max).map((h) => h.item), wish: null, verb: S.verbOpen, rest };
}

/** The lit one keeps its place nearest the thumb; the others stay left to right as they were, so nobody has to cross. */
export function seat<T extends { key: string }>(apps: readonly T[], columns: number, was: ReadonlyMap<string, number>): T[] {
  const out: T[] = [];
  for (let i = 0; i < apps.length; i += columns) {
    const line = apps.slice(i, i + columns);
    const lit = i === 0 ? line.splice(0, 1) : [];
    const at = line.map((item, j) => ({ item, x: was.get(item.key) ?? j + lit.length, j }));
    out.push(...lit, ...at.sort((a, b) => a.x - b.x || a.j - b.j).map((a) => a.item));
  }
  return out;
}
