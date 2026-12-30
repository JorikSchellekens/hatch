// "open gym": what the words can name, and opening it with no Claude turn (runtime/openIntent.ts).
import * as engine from '../engine/client';
import { openTarget, type OpenTarget } from '../runtime/openIntent';
import HatchLauncher from '../../../modules/hatch-launcher';
import HatchRuntime from '../../../modules/hatch-runtime';

/** Every app "open ..." can name: the owner's Hatch apps, and the phone's apps when Hatch is the launcher. */
async function openables(): Promise<OpenTarget[]> {
  const out: OpenTarget[] = [];
  for (const a of await HatchRuntime.listApps().catch(() => [])) {
    if (a.id === 'home' || !a.hasBundle) continue;
    let name: unknown = null;
    try {
      name = a.manifest ? JSON.parse(a.manifest).name : null;
    } catch {}
    out.push({ kind: 'hatch', id: a.id, label: typeof name === 'string' && name.trim() ? name : a.id });
  }
  if (HatchLauncher) {
    for (const a of await HatchLauncher.listApps().catch(() => [])) {
      if (a.hatch || a.paused) continue;
      out.push({ kind: 'android', key: a.key, package: a.package, activity: a.activity, user: a.user, label: a.label });
    }
  }
  return out;
}

/** "open gym": opens the app the words name, with no Claude turn (runtime/openIntent.ts). True when it opened one. */
export async function openNamed(text: string): Promise<boolean> {
  const hit = await openTarget(text, openables);
  if (!hit) return false;
  try {
    if (hit.kind === 'hatch') engine.openAppNow(hit.id);
    else if (!HatchLauncher?.launch(hit.package, { activity: hit.activity, user: hit.user })) return false;
  } catch {
    return false;
  }
  return true;
}
