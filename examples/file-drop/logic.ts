// File Drop: files for the group. Pure, shared by the app and its sync test.
import type { GroupFile, GroupRecord } from 'hatch';

export type Drop = { file: GroupFile; note: string };

export function size(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Newest first, plus the total size. */
export function shelf(drops: GroupRecord<Drop>[]): { items: GroupRecord<Drop>[]; total: number } {
  const items = [...drops].sort((a, b) => b.at - a.at || (a.id < b.id ? 1 : -1));
  return { items, total: items.reduce((n, d) => n + (d.file?.size ?? 0), 0) };
}
