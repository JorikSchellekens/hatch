// Swapshop's rules, pure and typed (no React, no hatch): which apps can go up,
// who has which plank, and whether you already have an app behind a link.

/** One app on someone's plank. Record id: `${owner}_${app}` (one per person per app). */
export type Shelved = {
  /** The app's id on the owner's phone. */
  app: string;
  name: string;
  color: string | null;
  /** A data: URI of the app's icon, or null when it was too big or unreadable. */
  icon: string | null;
  /** The app's Hatch share link (hatch.share.link). */
  link: string;
  /** Member id of whoever put it up. */
  owner: string;
  /** The owner's iconStamp when the icon was read: a new stamp means a new icon. */
  stamp?: string | null;
};

/** `by`: the member who last wrote the record (Hatch adds it). */
export type ShelvedRecord = Shelved & { id: string; by?: string };

/** What miniApps.list() gives, as far as Swapshop needs it. */
export type LocalApp = {
  id: string;
  name: string;
  color: string | null;
  ready: boolean;
  origin: 'local' | 'received';
  iconStamp: string | null;
  shareId: string | null;
};

export type Member = { id: string; name: string; me: boolean };

export const COLLECTION = 'shelf';
export const SELF = 'swapshop';

/**
 * A record id the data engine takes (packages/bare/src/scope.js ID_RE: 1 to 64 of
 * A-Z a-z 0-9 _ -). Member ids are 64 hex (a device key), so the owner's whole id
 * does not fit: its first 16 hex, then the app id, or for an app id that is long
 * or has a dot, its first 30 characters and a hash of the whole id. The record
 * still names its owner and app in full; planks checks the id against them.
 */
export function recordId(owner: string, app: string): string {
  const who = owner.slice(0, 16);
  const plain = /^[A-Za-z0-9_-]+$/.test(app) && app.length <= 47;
  return `${who}_${plain ? app : `${app.slice(0, 30).replace(/[^A-Za-z0-9_-]/g, '-')}-${fnv(app)}`}`;
}

/** 16 hex of two FNV-1a 32-bit hashes of `s` (different offsets). */
function fnv(s: string): string {
  const one = (h: number) => {
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
    return h.toString(16).padStart(8, '0');
  };
  return one(0x811c9dc5) + one(0x01000193);
}

/**
 * The link's id: the 16 hex after /a/ in https://hatch.mempoolsurfer.com/a/<id>#...
 * Null for anything that is not a Hatch share link, so a plank never opens other sites.
 */
export function shareIdOf(link: string): string | null {
  return /^https:\/\/hatch\.mempoolsurfer\.com\/a\/([0-9a-f]{16})#[A-Za-z0-9_-]+$/.exec(String(link ?? '').trim())?.[1] ?? null;
}

/**
 * Apps of yours that can go up: made on this phone (built-in apps count as
 * yours, owner decision), built, and not Swapshop itself. Apps from other
 * people are theirs to share. Home is never in miniApps.list().
 */
export function shelvable(apps: LocalApp[]): LocalApp[] {
  return apps.filter((a) => a.origin === 'local' && a.ready && a.id !== SELF && a.id !== 'home').sort((a, b) => a.name.localeCompare(b.name));
}

/** The app on this phone that came from `link`, if any. */
export function gotFrom(link: string, apps: LocalApp[]): LocalApp | null {
  const id = shareIdOf(link);
  if (!id) return null;
  return apps.find((a) => a.shareId === id) ?? null;
}

export type Plank = { member: Member; items: ShelvedRecord[]; fresh: number };

/**
 * Friends' planks (members still in the group, with something up), the ones
 * with apps you have not got first, then by name; and your own items.
 */
export function planks(records: ShelvedRecord[], members: Member[], apps: LocalApp[]): { friends: Plank[]; mine: ShelvedRecord[] } {
  const me = members.find((m) => m.me);
  const by = new Map<string, ShelvedRecord[]>();
  for (const r of records) {
    // Only a record its owner wrote, under the owner's own id, with a real Hatch link.
    if (r.id !== recordId(r.owner, r.app) || (r.by != null && r.by !== r.owner) || !shareIdOf(r.link)) continue;
    (by.get(r.owner) ?? by.set(r.owner, []).get(r.owner)!).push(r);
  }
  const sortItems = (xs: ShelvedRecord[]) => [...xs].sort((a, b) => a.name.localeCompare(b.name));
  const friends = members
    .filter((m) => !m.me && by.has(m.id))
    .map((m) => {
      const items = sortItems(by.get(m.id)!);
      return { member: m, items, fresh: items.filter((r) => !gotFrom(r.link, apps)).length };
    })
    .sort((a, b) => (b.fresh > 0 ? 1 : 0) - (a.fresh > 0 ? 1 : 0) || a.member.name.localeCompare(b.member.name));
  return { friends, mine: me ? sortItems(by.get(me.id) ?? []) : [] };
}

/** How many apps on friends' planks you have not got yet. */
export const freshCount = (friends: Plank[]) => friends.reduce((n, p) => n + p.fresh, 0);

/** Splits items into rows of `n` (one plank per row). */
export function rows<T>(items: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += n) out.push(items.slice(i, i + n));
  return out;
}

/**
 * Largest icon kept in a record, as base64 characters. A record holds at most
 * 64 KB; this leaves room for the rest and keeps a plank of many apps light.
 * Typical icon size at 144 px needs measuring on the S23.
 */
export const ICON_CAP = 24_000;

/** Fields to change on your own record so it matches the app now, or null when it does. */
export function staleFields(r: Shelved, a: LocalApp): Partial<Shelved> | null {
  const out: Partial<Shelved> = {};
  if (r.name !== a.name) out.name = a.name;
  if ((r.color ?? null) !== (a.color ?? null)) out.color = a.color;
  return Object.keys(out).length ? out : null;
}

/** "Sam, Alex and you", "Just you". */
export function peopleLine(members: Member[]): string {
  const others = members.filter((m) => !m.me).map((m) => m.name);
  if (!others.length) return 'Just you';
  return [...others, 'you'].reduce((s, n, i, xs) => (i === 0 ? n : i === xs.length - 1 ? `${s} and ${n}` : `${s}, ${n}`), '');
}

/**
 * The line under a shop's name: who is in it, then how it is doing. On your own
 * the status already says "Just you so far", so the people part is left out.
 */
export function shopLine(members: Member[], status: string): string {
  if (!members.some((m) => !m.me)) return status;
  return status ? `${peopleLine(members)}. ${status}` : peopleLine(members);
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One line of the shop: a name, or an app in a card (`first` and `last` round its corners). */
export type Row =
  | { kind: 'head'; key: string; title: string; count: number | null }
  | { kind: 'app'; key: string; r: ShelvedRecord; by: string; got: boolean; first: boolean; last: boolean }
  | { kind: 'mine'; key: string; r: ShelvedRecord; first: boolean; last: boolean };

/** The shop as one flat list, so only the rows on screen are drawn. */
export function shopRows(p: { friends: Plank[]; mine: ShelvedRecord[] }, apps: LocalApp[]): Row[] {
  const have = new Set(apps.map((a) => a.shareId).filter(Boolean));
  const out: Row[] = [];
  for (const f of p.friends) {
    out.push({ kind: 'head', key: f.member.id, title: f.member.name, count: f.items.length });
    f.items.forEach((r, i) => out.push({ kind: 'app', key: r.id, r, by: f.member.name, got: have.has(shareIdOf(r.link)), first: i === 0, last: i === f.items.length - 1 }));
  }
  if (p.mine.length) out.push({ kind: 'head', key: 'mine', title: 'Shared by you', count: null });
  p.mine.forEach((r, i) => out.push({ kind: 'mine', key: r.id, r, first: i === 0, last: i === p.mine.length - 1 }));
  return out;
}
