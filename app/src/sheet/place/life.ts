// The past of a thing: its versions as pictures, and everything that was said about it. Out of its history as
// hatchd keeps it (git.mjs history), newest first. Pure; tested in runtime/test/place.test.ts.
import type { HistoryItem } from '../../engine/client';

type Item = Pick<HistoryItem, 'commit' | 'time' | 'message' | 'auto' | 'why' | 'summary'>;

export type Version = {
  /** The change that made it: `^` of it is the version before. */
  commit: string;
  /** Whose picture it has: its own, or that of the version it went back to. Null: not known any more. */
  shot: string | null;
  time: number;
  /** What changed, in a few words. */
  line: string;
  /** What the person said, word for word. */
  asked: string | null;
  how: 'made' | 'changed' | 'back';
  /** Hatch did it overnight, and why. */
  auto: boolean;
  why: string | null;
  /** `back`: when the version it went back to was made. */
  of: number | null;
};

export type Saying = {
  commit: string;
  time: number;
  asked: string | null;
  line: string;
  auto: boolean;
  why: string | null;
  /** It is not in the thing any more. */
  undone: boolean;
  /** It can be taken out without what came after it. */
  loose: boolean;
};

/** "12ab34^" for an Undo, "12ab34" for Go back to here. */
const backIn = (message: string) => /^Go back to ([0-9a-f]+)(\^?)$/.exec(message.trim());
/** Put aside by Hatch itself (hatchd removeApp, defaults.mjs): nobody asked, nothing to see. */
function silent(it: Item, names: readonly string[]): boolean {
  const [, did, what] = /^(Keep|Remove) (.+)$/.exec(it.message.trim()) ?? [];
  if (did) return names.includes(what) || (did === 'Remove' && it.summary?.trim() === `Removed ${what}`);
  return / before the (Hatch update|reset)$/.test(it.message);
}
const same = (a: string, b: string) => a.startsWith(b) || b.startsWith(a);

function words(it: Item): Pick<Version, 'line' | 'asked'> {
  const message = it.message.trim();
  const summary = it.summary?.trim() || null;
  return { line: summary ?? message, asked: it.auto || it.why || summary === message ? null : message };
}

/** How the thing stood: its versions, oldest first, and the changes that are in it. */
type Stood = { versions: Version[]; inside: string[] };

/** `names`: the app's id and its name, for what Hatch wrote about it. */
export function lifeOf(items: readonly Item[], names: readonly string[]): { versions: Version[]; said: Saying[] } {
  const around: { commit: string; before: Stood; after: Stood }[] = [];
  const all: Item[] = [];
  let now: Stood = { versions: [], inside: [] };
  for (const it of [...items].reverse()) {
    const before = now;
    const { versions, inside } = now;
    const back = backIn(it.message);
    const nobody = silent(it, names);
    const plain = { commit: it.commit, time: it.time, auto: !!it.auto, why: it.why ?? null };
    if (back) {
      const to = around.find((a) => same(a.commit, back[1]));
      const then = back[2] ? to?.before : to?.after;
      // An Undo of the last thing that happened: as if it never did.
      if (back[2] && to && to.after === now) now = to.before;
      else {
        const was = then?.versions[then.versions.length - 1];
        now = { versions: [...versions, { ...plain, line: '', asked: null, how: 'back', shot: was?.shot ?? null, of: was ? was.of ?? was.time : null }], inside: then?.inside ?? [] };
      }
    } else if (!nobody || !versions.length) {
      now = { versions: [...versions, { ...plain, ...(nobody ? { line: '', asked: null } : words(it)), how: versions.length ? 'changed' : 'made', shot: it.commit, of: null }], inside: [...inside, it.commit] };
      if (!nobody) all.push(it);
    }
    around.push({ commit: it.commit, before, after: now });
  }
  const inside = new Set(now.inside);
  return {
    versions: [...now.versions].reverse(),
    said: all.map((it, i) => ({ commit: it.commit, time: it.time, ...words(it), auto: !!it.auto, why: it.why ?? null, undone: !inside.has(it.commit), loose: i > 0 && inside.has(it.commit) })),
  };
}

/** The change to open at: one that was asked for, or last night's first. 0, the newest, when it is not there. */
export function openAt(versions: readonly Version[], at: { commit?: string | null; since?: number | null } | null | undefined): number {
  if (!at) return 0;
  const i = versions.findIndex((v) => (at.commit ? same(v.commit, at.commit) : at.since ? v.auto && v.time >= at.since : false));
  return Math.max(0, i);
}

/** "today, 14:10", "yesterday, 9:05", "on Monday", "on 12 December": the end of "Changed ...". */
export function whenOf(t: number, now: number): string {
  const day = (x: number) => new Date(new Date(x).setHours(0, 0, 0, 0)).getTime();
  const days = Math.round((day(now) - day(t)) / 86_400_000);
  const clock = new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (days <= 0) return `today, ${clock}`;
  if (days === 1) return `yesterday, ${clock}`;
  if (days < 7) return `on ${new Date(t).toLocaleDateString([], { weekday: 'long' })}`;
  const year = new Date(t).getFullYear() !== new Date(now).getFullYear();
  return `on ${new Date(t).toLocaleDateString([], { day: 'numeric', month: 'long', ...(year ? { year: 'numeric' } : null) })}`;
}
/** The same standing alone: "Today, 14:10", "12 December". */
export const dateOf = (t: number, now: number) => whenOf(t, now).replace(/^on /, '').replace(/^./, (c) => c.toUpperCase());
