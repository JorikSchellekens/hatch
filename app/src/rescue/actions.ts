// The rescue's actions (SPEC 3.3, the protected core), shared by the rescue
// screen (Rescue.tsx) and safe mode (home/SafeHome.tsx). The engine does them
// as normal changes with Undo; when it cannot be reached, home and the look are
// reset natively instead (HatchLauncher.resetHome / resetTheme), which works
// with no engine at all but cannot be undone.
import HatchLauncher from '../../../modules/hatch-launcher';
import * as engine from '../engine/client';

const HOME = 'home';
/** How long the rescue waits for the engine to answer hello before going native. */
const CONNECT_MS = 6000;
/** A reset is a file copy and one commit; a Go back also rebuilds home. */
const RESET_MS = 30000;
const RESTORE_MS = 90000;

/** `native`: done without the engine (not in any history, so no Undo). */
export type Outcome = { ok: boolean; undoable: boolean; commit: string | null; native?: boolean; error?: string };

/** True once hatchd accepted our hello, within `ms`. Starts the engine if needed. */
export function engineReady(ms = CONNECT_MS): Promise<boolean> {
  engine.connect();
  if (engine.getState().connected) return Promise.resolve(true);
  return new Promise((resolve) => {
    let done = false;
    const finish = (v: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      off();
      resolve(v);
    };
    const timer = setTimeout(() => finish(engine.getState().connected), ms);
    const off = engine.subscribe(() => engine.getState().connected && finish(true));
  });
}

let seq = 0;
const newId = () => `rescue-${Date.now().toString(36)}-${(seq++).toString(36)}`;

function ask(msg: Record<string, unknown>, ms: number) {
  const requestId = newId();
  return engine.request<{ type: string; commit?: string | null; message?: string }>(
    { ...msg, requestId },
    (m) => m.requestId === requestId && (m.type === 'restored' || m.type === 'error'),
    ms
  );
}

/** Home starts fresh: crash count cleared, its React instance reloaded. */
function freshHome() {
  try {
    HatchLauncher?.clearHomeCrashes();
    HatchLauncher?.restartHome();
  } catch {}
}

export type LastChange = { message: string; target: string };

/** Home's newest change and the commit before it (what Undo goes back to), or null. */
export async function lastHomeChange(): Promise<LastChange | null | 'unknown'> {
  if (!(await engineReady())) return 'unknown';
  const items = await engine.history(HOME);
  if (!items) return 'unknown';
  if (items.length < 2) return null;
  return { message: items[0].summary || items[0].message, target: items[1].commit };
}

/** "Undo the last home change": Go back to the commit before it. */
export async function undoHome(target: string): Promise<Outcome> {
  if (!(await engineReady())) return { ok: false, undoable: false, commit: null, error: 'engine' };
  const r = await ask({ type: 'restore', appId: HOME, commit: target }, RESTORE_MS);
  if (r?.type !== 'restored') return { ok: false, undoable: false, commit: null, error: r?.message ?? 'timeout' };
  freshHome();
  return { ok: true, undoable: true, commit: r.commit ?? null };
}

/** "Reset home screen": home as Hatch shipped it, through the engine when it answers. */
export async function resetHome(): Promise<Outcome> {
  if (await engineReady()) {
    const r = await ask({ type: 'resetHome' }, RESET_MS);
    if (r?.type === 'restored') {
      freshHome();
      return { ok: true, undoable: true, commit: r.commit ?? null };
    }
  }
  // No engine, an engine without the shipped copy, or no answer: the APK's copy, natively.
  let ok = false;
  try {
    ok = !!(await HatchLauncher?.resetHome());
  } catch {}
  freshHome();
  return { ok, undoable: false, commit: null, native: true };
}

/** "Reset the look": theme.json with no overrides. `commit` undoes it (undoLook). */
export async function resetLook(): Promise<Outcome> {
  if (await engineReady()) {
    const r = await ask({ type: 'resetTheme' }, RESET_MS);
    if (r?.type === 'restored') return { ok: true, undoable: !!r.commit, commit: r.commit ?? null };
  }
  let ok = false;
  try {
    ok = !!(await HatchLauncher?.resetTheme?.());
  } catch {}
  return { ok, undoable: false, commit: null, native: true };
}

/** Undo of resetLook: the look right before that change. */
export async function undoLook(commit: string): Promise<Outcome> {
  if (!(await engineReady())) return { ok: false, undoable: false, commit: null, error: 'engine' };
  const r = await ask({ type: 'restore', appId: 'theme', commit: `${commit}^` }, RESET_MS);
  return r?.type === 'restored' ? { ok: true, undoable: false, commit: r.commit ?? null } : { ok: false, undoable: false, commit: null, error: r?.message ?? 'timeout' };
}

/** "Use Android's home screen for now": the system's own default home picker. */
export function openAndroidHome(): boolean {
  try {
    return !!HatchLauncher?.openSettings('android.settings.HOME_SETTINGS');
  } catch {
    return false;
  }
}

/** Opens the rescue screen (RescueActivity). False on a shell without it. */
export function openRescue(): boolean {
  try {
    return !!HatchLauncher?.openRescue?.();
  } catch {
    return false;
  }
}
