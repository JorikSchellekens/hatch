// What home put on the sheet (kit AppSheet) and what was found in it. The field reads the button's
// word and the finished name from here, the sheet its answers: one search for both.
import React from 'react';
import { appSheetStore, type AppSheetProps } from '../../../packages/kit/src/appSheet';
import { usedScore } from '../../../packages/kit/src/used';
import type { LauncherItem } from '@hatch/kit';
import { find, type Found } from './find';

export const useHomeApps = () => React.useSyncExternalStore(appSheetStore.subscribe, appSheetStore.get);
/** Home gave its list to the sheet. A home with a list of its own keeps that, and the bar stays a bar. */
export const useSheetOn = () => useHomeApps() !== null;
export const columnsOf = (p: AppSheetProps) => Math.max(1, Math.min(8, Math.round(p.columns ?? 4)));

let last: { apps: AppSheetProps | null; text: string; found: Found<LauncherItem> } | null = null;
export function foundFor(apps: AppSheetProps | null, text: string): Found<LauncherItem> {
  if (last && last.apps === apps && last.text === text) return last.found;
  const found = find(apps?.items ?? [], text, { used: usedScore, max: apps ? 2 * columnsOf(apps) : 0, wish: apps?.wish });
  last = { apps, text, found };
  return found;
}

/** The few that stand ready before anything is typed: the most used, then what home suggests, then the first of the list. */
export function ready(apps: AppSheetProps): LauncherItem[] {
  const n = columnsOf(apps);
  const byKey = new Map(apps.items.map((i) => [i.key, i]));
  const used = [...apps.items].filter((i) => usedScore(i.key) > 0).sort((a, b) => usedScore(b.key) - usedScore(a.key));
  const hinted = (apps.suggested ?? []).map((k) => byKey.get(k)).filter((i): i is LauncherItem => !!i);
  return [...new Set([...used, ...hinted, ...apps.items])].slice(0, n);
}

/** Enter on a found app: home opens it, as if it was touched. False when Enter is not "Open". */
export function openFound(text: string): boolean {
  const apps = appSheetStore.get();
  const first = apps && foundFor(apps, text).apps[0];
  if (!first) return false;
  apps.handlers.onPress?.(first, null as never);
  return true;
}
