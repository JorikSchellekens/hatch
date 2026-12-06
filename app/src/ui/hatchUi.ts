// Hatch's own look (SPEC 3.4): the bar and the sheets read their look and
// feel from /sdcard/Hatch/apps/home/ui.json, a file in the home app, so
// "make the bar smaller" is a normal home change (one Changes card, Go back)
// and the look travels when home is shared (SPEC 6.5).
//
// Every value is checked and clamped here. The bar can move, shrink a little
// and change its words, but never disappear or become too small to touch.
// What is not here on purpose (SPEC 3.4 "Fixed"): grant and permission
// dialogs, Go back / Undo / Remove, the safe-mode hold, sign-in and engine
// states.
//
// Pure (no react-native), so it runs under `bun test`.

export type BarAlign = 'center' | 'left' | 'right';
export type ChangesLayout = 'list' | 'grid';
export type SheetRadius = 'sm' | 'md' | 'lg';

export type HatchUi = {
  bar: {
    /** Where the idle pill sits. The expanded bar is always full width. */
    align: BarAlign;
    /** Idle pill size, 0.7 to 1.3 (1 = the design size). */
    size: number;
    /** Home's idle words. Empty: just the wave mark. At most 24 characters. */
    idleLabel: string;
    /** Idle pill fill opacity, 0.15 to 1 (the label and mark stay opaque). */
    idleOpacity: number;
  };
  changes: {
    /** Changes cards one per row, or two per row. */
    layout: ChangesLayout;
    /** Show the before/after pictures on each card. */
    pictures: boolean;
  };
  sheet: {
    /** Top corner size of the sheets, from the theme's radii. */
    radius: SheetRadius;
  };
};

export const UI_DEFAULTS: HatchUi = {
  bar: { align: 'center', size: 1, idleLabel: 'Ask Hatch', idleOpacity: 0.4 },
  changes: { layout: 'list', pictures: true },
  sheet: { radius: 'lg' },
};

export const UI_LIMITS = {
  barSize: [0.7, 1.3] as const,
  idleOpacity: [0.15, 1] as const,
  idleLabelMax: 24,
};

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const pick = <T extends string>(v: unknown, allowed: readonly T[], d: T): T => (allowed.includes(v as T) ? (v as T) : d);
const clamp = (v: unknown, [lo, hi]: readonly [number, number], d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** ui.json (any shape) to a complete, safe HatchUi: unknown keys dropped, missing ones default. */
export function validUi(input: unknown): HatchUi {
  const o = obj(input);
  const bar = obj(o.bar);
  const changes = obj(o.changes);
  const sheet = obj(o.sheet);
  const D = UI_DEFAULTS;
  const label = typeof bar.idleLabel === 'string' ? bar.idleLabel.replace(/\s+/g, ' ').trim().slice(0, UI_LIMITS.idleLabelMax) : D.bar.idleLabel;
  return {
    bar: {
      align: pick(bar.align, ['center', 'left', 'right'] as const, D.bar.align),
      size: clamp(bar.size, UI_LIMITS.barSize, D.bar.size),
      idleLabel: label,
      idleOpacity: clamp(bar.idleOpacity, UI_LIMITS.idleOpacity, D.bar.idleOpacity),
    },
    changes: {
      layout: pick(changes.layout, ['list', 'grid'] as const, D.changes.layout),
      pictures: typeof changes.pictures === 'boolean' ? changes.pictures : D.changes.pictures,
    },
    sheet: { radius: pick(sheet.radius, ['sm', 'md', 'lg'] as const, D.sheet.radius) },
  };
}

/** Parses ui.json text; null when it is not JSON (the caller keeps the last good look). */
export function parseUi(text: string | null | undefined): HatchUi | null {
  if (text == null || text.trim() === '') return validUi({});
  try {
    return validUi(JSON.parse(text));
  } catch {
    return null;
  }
}

/** The idle pill's horizontal centre, for gestures that start from it (point at). */
export function idleCenterX(align: BarAlign, screenW: number, pillW: number, margin: number): number {
  if (align === 'left') return margin + pillW / 2;
  if (align === 'right') return screenW - margin - pillW / 2;
  return screenW / 2;
}
