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
export type StatusWorking = 'ring' | 'none';
export type StatusReady = 'dot' | 'ring' | 'none';
export type IconStyle = 'lens' | 'tile' | 'flat';
export type BarMaterial = 'solid' | 'frost';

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
    /**
     * What home's sheet is made of (SPEC 3.5): Hatch's frosted glass, or one plain colour. Same shape, same movement.
     * Where glass cannot be shown honestly (glass/place.ts whyNoGlass) it is plain by itself.
     */
    material: BarMaterial;
    /** How much the glass hides of what is behind it: 0 as clear as the words on it allow, 1 nearly solid. */
    frosting: number;
  };
  /** Hatch answers a touch with a small vibration, where Android has them on. */
  vibration: boolean;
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
  /** An app being worked on, ready, or needing you, after you moved away (owner request 2026-12-06). */
  status: {
    /** On the icon while Claude works on it: the turning dotted ring, or nothing. */
    working: StatusWorking;
    /** On the icon once it is ready (or needs you), until it is opened: a dot, a thin ring, or nothing. */
    ready: StatusReady;
    /** The Hatch bar's small line above the pill ("Tip Splitter is ready"). */
    bar: boolean;
    /** An Android notification when Hatch is not on screen (hatchd reads this one). */
    notify: boolean;
  };
  /**
   * Mini-app icons (drawn natively by AppIcon.kt, previewed by hatchd/src/glyph.mjs;
   * this copy is for the app's own use and tests): a lens, the house tile or the flat look.
   */
  icons: {
    /** 'lens': a piece of coloured glass. 'tile': gradient of the app colour, light glyph, soft depth. 'flat': one tone, coloured glyph. */
    style: IconStyle;
    /** How strong the tile's top-to-bottom gradient is, 0 to 1. */
    gradient: number;
    /** Highlight on the top half and shadow under the glyph, 0 to 1. */
    depth: number;
    /** Use the glyph each app drew for itself (icon.svg) when it passed Hatch's checks. */
    glyphs: boolean;
  };
};

export const UI_DEFAULTS: HatchUi = {
  bar: { align: 'center', size: 1, idleLabel: 'Find or make anything', idleOpacity: 0.4, material: 'frost', frosting: 0 },
  vibration: true,
  changes: { layout: 'list', pictures: true },
  sheet: { radius: 'lg' },
  status: { working: 'ring', ready: 'dot', bar: true, notify: true },
  icons: { style: 'lens', gradient: 0.6, depth: 0.5, glyphs: true },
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
  const status = obj(o.status);
  const icons = obj(o.icons);
  const D = UI_DEFAULTS;
  const label = typeof bar.idleLabel === 'string' ? bar.idleLabel.replace(/\s+/g, ' ').trim().slice(0, UI_LIMITS.idleLabelMax) : D.bar.idleLabel;
  return {
    bar: {
      align: pick(bar.align, ['center', 'left', 'right'] as const, D.bar.align),
      size: clamp(bar.size, UI_LIMITS.barSize, D.bar.size),
      idleLabel: label,
      idleOpacity: clamp(bar.idleOpacity, UI_LIMITS.idleOpacity, D.bar.idleOpacity),
      material: pick(bar.material, ['solid', 'frost'] as const, D.bar.material),
      frosting: clamp(bar.frosting, [0, 1], D.bar.frosting),
    },
    vibration: typeof o.vibration === 'boolean' ? o.vibration : D.vibration,
    changes: {
      layout: pick(changes.layout, ['list', 'grid'] as const, D.changes.layout),
      pictures: typeof changes.pictures === 'boolean' ? changes.pictures : D.changes.pictures,
    },
    sheet: { radius: pick(sheet.radius, ['sm', 'md', 'lg'] as const, D.sheet.radius) },
    status: {
      working: pick(status.working, ['ring', 'none'] as const, D.status.working),
      ready: pick(status.ready, ['dot', 'ring', 'none'] as const, D.status.ready),
      bar: typeof status.bar === 'boolean' ? status.bar : D.status.bar,
      notify: typeof status.notify === 'boolean' ? status.notify : D.status.notify,
    },
    icons: {
      style: pick(icons.style, ['lens', 'tile', 'flat'] as const, D.icons.style),
      gradient: clamp(icons.gradient, [0, 1], D.icons.gradient),
      depth: clamp(icons.depth, [0, 1], D.icons.depth),
      glyphs: typeof icons.glyphs === 'boolean' ? icons.glyphs : D.icons.glyphs,
    },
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
  'worklet';
  if (align === 'left') return margin + pillW / 2;
  if (align === 'right') return screenW - margin - pillW / 2;
  return screenW / 2;
}
