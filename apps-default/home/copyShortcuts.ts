// An app copy stands in for its original (hatch.launcher.apps.list, copyOf).
// Pinned shortcuts of the original on home move to the copy when the copy has
// the same shortcut, and move back after "Back to the original". Icons of the
// apps themselves need nothing: the copy's row keeps the original's key.
import type { Layout, IconRef } from './layout';

type Shortcut = Extract<IconRef, { type: 'shortcut' }>;

/** Every pinned shortcut of `from` whose id `ids` accepts now belongs to `to`. Same layout object when nothing moved. */
export function moveShortcuts(layout: Layout, from: string, to: string, ids: (id: string) => boolean): { layout: Layout; moved: Shortcut[] } {
  const moved: Shortcut[] = [];
  const swap = <T extends IconRef>(r: T): T => {
    if (r.type !== 'shortcut' || r.package !== from || !ids(r.shortcutId)) return r;
    moved.push(r);
    return { ...r, package: to };
  };
  const dock = layout.dock.map((d) => (d ? swap(d) : d));
  const pages = layout.pages.map((p) => ({
    ...p,
    items: p.items.map((i) => {
      if (i.type === 'widget') return i;
      if (i.type === 'folder') return { ...i, items: i.items.map(swap) };
      return swap(i);
    }),
  }));
  return moved.length ? { layout: { ...layout, dock, pages }, moved } : { layout, moved };
}

/** Packages of pinned shortcuts on home. */
export function shortcutPackages(layout: Layout): Set<string> {
  const out = new Set<string>();
  const see = (r: IconRef | null) => r?.type === 'shortcut' && out.add(r.package);
  layout.dock.forEach(see);
  for (const p of layout.pages) for (const i of p.items) {
    if (i.type === 'folder') i.items.forEach(see);
    else if (i.type !== 'widget') see(i);
  }
  return out;
}
