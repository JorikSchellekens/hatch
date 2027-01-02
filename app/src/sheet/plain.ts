// What Hatch's own list takes from a home that gives none (PlainList.tsx): its layout.json, which may be anything.
import type { LauncherItem } from '@hatch/kit';

type App = { key: string; package: string; activity?: string; user?: number; label: string; suspended?: boolean; work?: boolean; edited?: boolean; copyOf?: string };
type Mini = { id: string; name: string; color: string | null; ready: boolean; iconStamp: string | null };
export type Kept = { columns: number; size: number; hidden: string[]; dock: string[] };

const within = (v: unknown, or: number, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.min(max, Math.max(min, v))) : or);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown): v is string => typeof v === 'string';

export function keptOf(layout: unknown): Kept {
  const l = (layout && typeof layout === 'object' ? layout : {}) as { grid?: { columns?: unknown; iconSize?: unknown }; hidden?: unknown; dock?: unknown };
  return {
    columns: within(l.grid?.columns, 4, 2, 7),
    size: within(l.grid?.iconSize, 60, 40, 84),
    hidden: list(l.hidden).filter(text),
    dock: (list(l.dock) as ({ key?: unknown; id?: unknown } | null)[]).flatMap((d) => (text(d?.key) ? [d.key] : text(d?.id) ? [`mini:${d.id}`] : [])),
  };
}

const byName = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true }).compare;
/** Every app but the hidden ones, and everything made with Hatch, by name. */
export function plainItems(apps: readonly App[], minis: readonly Mini[], hidden: readonly string[]): LauncherItem[] {
  const gone = new Set(hidden);
  return [
    ...apps.filter((a) => !gone.has(a.key)).map((a) => ({ type: 'app' as const, key: a.key, package: a.package, activity: a.activity, user: a.user, label: a.label, suspended: a.suspended, work: a.work, edited: a.edited, copyOf: a.copyOf })),
    ...minis.map((m) => ({ type: 'mini' as const, key: `mini:${m.id}`, id: m.id, label: m.name, color: m.color, ready: m.ready, iconStamp: m.iconStamp ?? undefined })),
  ].sort((a, b) => byName(a.label, b.label));
}
