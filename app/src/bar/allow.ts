// The Done card's Allow (2026-12-08, "missing grants are never silent"): a turn
// wrote a rule that needs an Android setting or a Hatch grant the phone does
// not have yet. hatchd sends what the new rules need (rules.mjs turnNeeds) as
// `allow` on Done; here the bar drops what the phone allows by now (the owner
// may have switched it on meanwhile) and shows the first one left: its line
// and one Allow button. The owner decides; Hatch never switches anything on.
// Pure: the native checks are passed in, so this is tested off the phone.

/** One need from hatchd: an Android setting (`kind`), or a Hatch grant for a rule. */
export type AllowItem = { kind: string; line: string; cap?: string; app?: string; key?: string };

/** The first item still missing, or null. `has(kind)` answers for Android settings; grants are asked on tap. */
export function nextAllow(items: AllowItem[] | null | undefined, has: (kind: string) => boolean): AllowItem | null {
  for (const it of items ?? []) {
    if (!it || typeof it.line !== 'string' || !it.line) continue;
    if (it.kind === 'grant') return it;
    let ok = false;
    try {
      ok = has(it.kind);
    } catch {}
    if (!ok) return it;
  }
  return null;
}

type Native = { has(kind: string): boolean; openSettings(kind: string): boolean; askPending(app: string, key: string | null): Promise<string> };

/** Tap on Allow: the Android screen for a setting, or Hatch's own ask for a rule's grant (asked as home, which manages rules). */
export function allowNow(native: Native | null, item: AllowItem): void {
  if (!native) return;
  try {
    if (item.kind === 'grant') void native.askPending('home', item.key ?? null).catch(() => {});
    else native.openSettings(item.kind);
  } catch {}
}
