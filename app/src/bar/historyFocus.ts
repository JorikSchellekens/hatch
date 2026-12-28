// The visual history (SPEC 4.4): which part of a picture to zoom to. Pure, so
// bun can test it (app/src/runtime/test/historyFocus.test.ts).
//
// A picture comes with the app's element rectangles at that moment, each with
// its source location ("index.tsx:42:7"). A change comes with the lines it
// touched per file (hatchd git.mjs history). The elements written on changed
// lines are the changed part.

/** One element: source "file:line:col", rectangle in dp. */
export type SnapTag = { s: string; x: number; y: number; w: number; h: number };
/** The sidecar next to a picture: the screen size in dp and its elements. */
export type SnapInfo = { w: number; h: number; tags: SnapTag[] };
/** A rectangle as fractions of the picture (0..1). */
export type Focus = { x: number; y: number; w: number; h: number };

const PAD = 16; // dp around the changed part
const MIN_W = 0.45; // never zoom in further than this fraction of the width
const MAX_AREA = 0.6; // an element covering more of the screen is a container, not "the change"

export function focusFor(info: SnapInfo | null, lines: Record<string, [number, number][]> | null | undefined): Focus | null {
  if (!info || !lines || !info.w || !info.h) return null;
  const hit = info.tags.filter((t) => {
    const m = /^(.*):(\d+):\d+$/.exec(t.s);
    if (!m) return false;
    const ranges = lines[m[1]] ?? lines[m[1].split('/').pop() as string];
    if (!ranges) return false;
    const line = Number(m[2]);
    return ranges.some(([a, b]) => line >= a && line <= b) && (t.w * t.h) / (info.w * info.h) <= MAX_AREA && t.w > 0 && t.h > 0;
  });
  if (!hit.length) return null;
  let x0 = Math.min(...hit.map((t) => t.x)) - PAD;
  let y0 = Math.min(...hit.map((t) => t.y)) - PAD;
  let x1 = Math.max(...hit.map((t) => t.x + t.w)) + PAD;
  let y1 = Math.max(...hit.map((t) => t.y + t.h)) + PAD;
  // At least MIN_W of the width, centred on the change.
  const minW = MIN_W * info.w;
  if (x1 - x0 < minW) {
    const c = (x0 + x1) / 2;
    x0 = c - minW / 2;
    x1 = c + minW / 2;
  }
  const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
  x0 = clamp(x0, info.w);
  x1 = clamp(x1, info.w);
  y0 = clamp(y0, info.h);
  y1 = clamp(y1, info.h);
  if (x1 - x0 < 1 || y1 - y0 < 1) return null;
  return { x: x0 / info.w, y: y0 / info.h, w: (x1 - x0) / info.w, h: (y1 - y0) / info.h };
}

/**
 * How to place a picture of a screen (aspect = height / width) in a box so
 * that `focus` fills the box width (or height, if it is tall), centred.
 * Returns the picture's size and offset inside the box.
 */
export function placeCrop(focus: Focus | null, aspect: number, boxW: number, boxH: number) {
  const f = focus ?? { x: 0, y: 0, w: 1, h: 1 };
  // Scale so the focus fits the box in both directions.
  const imgW = Math.min(boxW / f.w, boxH / (f.h * aspect));
  const imgH = imgW * aspect;
  const cx = (f.x + f.w / 2) * imgW;
  const cy = (f.y + f.h / 2) * imgH;
  const left = Math.min(0, Math.max(boxW - imgW, boxW / 2 - cx));
  const top = Math.min(0, Math.max(boxH - imgH, boxH / 2 - cy));
  return { width: imgW, height: imgH, left, top };
}

/** The fields of a history entry the card's words come from (engine HistoryItem). */
export type CardSource = { message: string; auto?: boolean; why?: string | null; summary?: string | null };

/**
 * A card's words: `line` says what changed; `asked` is the owner's request
 * under it, only when the line is not the request itself. Overnight: Hatch's
 * line and its reason (nobody asked). Older changes with no line yet show the
 * request until hatchd has written one.
 */
export function cardText(item: CardSource, overnight: (what: string, why: string) => string): { line: string; asked: string | null } {
  if (item.auto) return { line: item.why ? overnight(item.message, item.why) : item.summary || item.message, asked: null };
  const summary = item.summary?.trim();
  if (!summary || summary === item.message.trim()) return { line: item.message, asked: null };
  return { line: summary, asked: item.message };
}

/** What an Undo or Go back commit went back to ("12ab34^" for an Undo), or null for any other change. */
export const wentBackIn = (message: string): string | null => /^Go back to ([0-9a-f]+\^?)$/.exec(message.trim())?.[1] ?? null;

/**
 * The change the app is at now. `rows`: newest first, `to` set on an Undo or Go
 * back. After an Undo that is the change before the undone one, not the newest.
 * -1: at none of them (the first change was undone).
 */
export function currentRow(rows: { commit: string | null; to: string | null }[]): number {
  let i = rows.length ? 0 : -1;
  while (i >= 0 && rows[i].to) {
    const to = rows[i].to as string;
    const id = to.replace('^', '');
    const at = rows.findIndex((r, k) => k > i && !!r.commit && (r.commit.startsWith(id) || id.startsWith(r.commit)));
    if (at < 0) return i; // older than the list
    i = to.endsWith('^') ? at + 1 : at;
    if (i >= rows.length) return -1;
  }
  return i;
}
