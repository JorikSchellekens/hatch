// A change to an ordinary Android app, run as a normal turn (design/COPY_UX_AUDIT.md
// gap 2; hatchd androidTurns.mjs). This window runs the job (decode, Claude's
// edit, build, Android's installer) and reports each step; the bar, the sheet,
// Stop, Done with Undo, the away line and the icon ring then show it the same
// way as a change to a Hatch app. Nothing here blocks home.
//
// Steps and their lines (COPY.md bar.status.*):
//   Looking at your app…          decoding the app (first time) or opening the project
//   Changing {name}…              Claude's turn
//   This change lets {name}: …    the bar asks (permissions or components added)
//   Getting {name} ready…         build and sign
//   Fixing a small problem…       the build failed once: Claude repairs it
//   Android asks once to install it   the first install (Android's confirm)
// Then Android's answer ends the turn: Done with Undo on the bar that asked, with
// the same timing as for a Hatch app (the copy does not open by itself; its icon
// opens it and clears the ready mark), or why not. A failed first copy has no
// copy to open: its line offers Try again. That answer is kept natively (CopyInstallResults.kt), so the
// turn still ends when Hatch restarted in between.
import HatchLauncher, { type AppCopyInstallResult } from '../../../modules/hatch-launcher';
import * as engine from '../engine/client';

export const COPY_LINES = {
  looking: 'Looking at your app…', // bar.status.looking
  changing: 'Making changes…', // bar.status.changing
  building: (name: string) => `Getting ${name} ready…`, // bar.status.copyBuild
  fixing: 'Fixing a small problem…', // bar.status.fixing
  install: 'Android asks once to install it', // copy.install
  asks: (name: string, changes: string[]) => `This change lets ${name}: ${changes.join('; ')}`, // copy.asks.title
  allow: 'Allow and change', // copy.asks.yes
  deny: "Don't change", // copy.asks.no
  notInstalled: "Android didn't install it. Your app is as it was.", // bar.error.notInstalled
  installFailed: "Android couldn't install it. Your app is as it was.", // bar.error.installFailed
  undone: 'Undone', // bar.done.undone
} as const;

function native() {
  if (!HatchLauncher) throw new Error('The launcher is not available in this version of Hatch');
  return HatchLauncher;
}

type Running = { pkg: string; name: string; text: string; from: string | null; summary: string; detached: boolean; stopped: boolean };
/** Turns this window runs, by requestId: re-claimed after a reconnect. */
const running = new Map<string, Running>();
/** Copy package -> original, from the last app list (to open an app's copy, and clear its line). */
const copyOfPkg = new Map<string, string>();
const copyByOriginal = new Map<string, string>();

/** The launcher's app list passes through here: which copy stands in for which original. */
export function rememberApps(rows: { package: string; copyOf?: string; active?: boolean }[]) {
  copyOfPkg.clear();
  copyByOriginal.clear();
  for (const r of rows) {
    if (!r.copyOf || r.active === false) continue;
    copyOfPkg.set(r.package, r.copyOf);
    copyByOriginal.set(r.copyOf, r.package);
  }
}

/** The original package behind `pkg` (itself when it is not a copy). */
export function originalOf(pkg: string): string {
  return copyOfPkg.get(pkg) ?? pkg;
}

/** Opens the Android app behind an `android:<pkg>` id: its copy when there is one. */
export function openAndroidApp(appId: string): boolean {
  const original = engine.androidPackage(appId);
  engine.dismissStatus(appId);
  try {
    return native().launch(copyByOriginal.get(original) ?? original, null);
  } catch {
    return false;
  }
}

function step(requestId: string, summary: string, detached = false) {
  const r = running.get(requestId);
  if (r) {
    r.summary = summary;
    r.detached = detached;
  }
  engine.androidStep(requestId, summary, detached);
}

class Stopped extends Error {}

function check(requestId: string) {
  if (running.get(requestId)?.stopped) throw new Stopped();
}

/** The person's answer to the bar's question, or false when the turn is stopped first. */
function answer(requestId: string): Promise<boolean> {
  return new Promise((resolve) => {
    const off = engine.onMessage((m) => {
      if (m?.requestId !== requestId) return;
      if (m.type === 'androidChoice') {
        off();
        resolve(m.pick === 'yes');
      } else if (m.type === 'done' && m.stopped) {
        off();
        resolve(false);
      }
    });
  });
}

/** Plain words for a failure; the raw text stays in the log (sheet.failed.* with Details is the bar's). */
function plain(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? '');
  return raw || "That change didn't work. Your app is as it was."; // bar.error.copyFailed
}

/**
 * Starts a change to `pkg` (the original's package) and returns the turn's
 * requestId at once; the work goes on in the background. `from`: the window
 * whose bar shows it (null: home).
 */
export function changeAndroidApp(o: { pkg: string; name: string; text: string; user?: number; from?: string | null }): string {
  hook();
  const requestId = engine.startAndroidTurn(o.pkg, o.name, o.text, o.from ?? null, COPY_LINES.looking);
  running.set(requestId, { pkg: o.pkg, name: o.name, text: o.text, from: o.from ?? null, summary: COPY_LINES.looking, detached: false, stopped: false });
  void run(requestId, o);
  return requestId;
}

async function run(requestId: string, o: { pkg: string; name: string; text: string; user?: number }) {
  const N = native();
  let id: string | null = null;
  // No copy yet: if this fails there is nothing to open, so its line offers Try again.
  const first = !copyByOriginal.has(o.pkg);
  const end = (e: Parameters<typeof engine.androidEnd>[1]) => {
    running.delete(requestId);
    engine.androidEnd(requestId, { pkg: o.pkg, name: o.name, text: o.text, ...e, ...(e.error && first ? { retry: true } : null) });
  };
  try {
    const refused = await N.appCopyRefusal(o.pkg).catch(() => null);
    if (refused) return end({ error: refused, code: 'refused' });
    id = await N.beginAppCopy(o.pkg, o.user ?? null, o.text);
    check(requestId);
    step(requestId, COPY_LINES.changing);
    let result = await engine.editApkCopy(id, o.text, undefined, requestId);
    check(requestId);
    if (!result.changed) return end({ answer: result.answer, commit: null });
    const build = async (): Promise<boolean> => {
      step(requestId, COPY_LINES.building(o.name));
      const first = await N.buildAppCopy(id!, null);
      if (first.ready) return true;
      engine.androidChoose(requestId, COPY_LINES.asks(o.name, first.changes), [
        { pick: 'yes', label: COPY_LINES.allow },
        { pick: 'no', label: COPY_LINES.deny },
      ]);
      if (!(await answer(requestId))) return false;
      check(requestId);
      step(requestId, COPY_LINES.building(o.name));
      return (await N.buildAppCopy(id!, first.fingerprint)).ready;
    };
    let built: boolean;
    try {
      built = await build();
    } catch (error) {
      if (error instanceof Stopped) throw error;
      step(requestId, COPY_LINES.fixing);
      result = await engine.editApkCopy(id, o.text, error instanceof Error ? error.message : 'The app build failed.', requestId);
      check(requestId);
      built = await build();
    }
    if (!built) return end({ stopped: true });
    check(requestId);
    // The job id is the new version's name: Done gets Undo with it.
    const commit = id;
    answers.set(requestId, result.answer);
    step(requestId, first ? COPY_LINES.install : COPY_LINES.building(o.name), true);
    await N.installAppCopy(o.pkg, requestId, commit);
    // The turn ends with Android's answer (takeResults).
  } catch (error) {
    // Stopped in the bar: hatchd already said "Stopped. Your app is as it was." (androidTurns.mjs cancel).
    if (error instanceof Stopped || running.get(requestId)?.stopped) {
      running.delete(requestId);
      return;
    }
    end({ error: plain(error) });
  } finally {
    if (id) await N.discardAppCopy(id).catch(() => {});
  }
}

/** Claude's answer for a turn waiting on Android's installer, for its Done. */
const answers = new Map<string, string>();

/** How long a Done waits for its bar's window to come back to the front (Android's install screen covered it). */
const FRONT_WAIT_MS = 3000;

/** Resolves when `where` ("home" or an app id) is in front again, or after ms. */
function inFront(where: string, ms: number): Promise<void> {
  if (engine.isVisible(where)) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      off();
      resolve();
    };
    const off = engine.onVisibleChange(() => engine.isVisible(where) && done());
    const timer = setTimeout(done, ms);
  });
}

/** Android answered an install: end its turn. */
function takeResults() {
  let list: AppCopyInstallResult[] = [];
  try {
    list = native().takeAppCopyResults();
  } catch {
    return;
  }
  for (const r of list) {
    if (r.outcome === 'waiting' || !r.request) continue;
    const requestId = r.request;
    const was = running.get(requestId);
    const name = r.name ?? was?.name ?? r.original;
    running.delete(requestId);
    const answer = answers.get(requestId) ?? '';
    answers.delete(requestId);
    if (r.outcome === 'installed') {
      if (r.copy) {
        copyOfPkg.set(r.copy, r.original);
        copyByOriginal.set(r.original, r.copy);
      }
      // Done and Undo as for a Hatch app: on the bar that asked, when the person sees it. The first
      // install's Android screen may still cover it for a moment; past that it is the ready mark's.
      void inFront(was?.from ?? 'home', FRONT_WAIT_MS).then(() =>
        engine.androidEnd(requestId, { pkg: r.original, name, text: was?.text, commit: r.commit, answer })
      );
    } else {
      engine.androidEnd(requestId, {
        pkg: r.original,
        name,
        text: was?.text,
        error: r.outcome === 'cancelled' ? COPY_LINES.notInstalled : COPY_LINES.installFailed,
        code: r.outcome === 'cancelled' ? 'not-installed' : 'install-failed',
        ...(r.first ? { retry: true } : null),
      });
    }
  }
}

/** Undo of a change: the version before it goes back (a reinstall), shown as a reverse turn. */
function undo(turn: engine.Turn, doneText?: string): string | null {
  if (!turn.appId) return null;
  const pkg = engine.androidPackage(turn.appId);
  const name = turn.name ?? pkg;
  const undoing = 'Undoing…'; // bar.status.undoing
  const requestId = engine.startAndroidTurn(pkg, name, '', turn.from, undoing, { reverse: true, doneText: doneText ?? COPY_LINES.undone });
  running.set(requestId, { pkg, name, text: '', from: turn.from, summary: undoing, detached: false, stopped: false });
  const fail = (error: string) => {
    running.delete(requestId);
    engine.androidEnd(requestId, { pkg, name, error });
  };
  native()
    .undoAppCopy(pkg)
    .then(async (staged) => {
      // The first change: only the original is before it ("Back to the original" in the menu).
      if (!staged) return fail(`This was the first change. To undo it, hold ${name} and choose Back to the original.`); // bar.error.undoFirst
      step(requestId, undoing, true);
      // No commit: an Undo is not undone again from its Done.
      await native().installAppCopy(pkg, requestId, null);
    })
    .catch((error) => fail(plain(error)));
  return requestId;
}

let hooked = false;
/** Once per JS instance: Android's install answers, reconnects, Stop, Try again and Undo. */
export function hook() {
  if (hooked || !HatchLauncher) return;
  hooked = true;
  HatchLauncher.addListener('onAppCopyInstall', takeResults);
  engine.onMessage((m) => {
    if (m?.type === 'hello') {
      // This window still runs these: hatchd hears it again (a restart or a reconnect lost it).
      for (const [requestId, r] of running) if (!r.detached) engine.reclaimAndroidTurn(requestId, r.pkg, r.name, r.text, r.summary);
      takeResults();
    } else if (m?.type === 'done' && m.stopped && running.has(m.requestId)) {
      // The job notices at its next step and discards its work.
      running.get(m.requestId)!.stopped = true;
    }
  });
  engine.setAndroidHandlers({
    retry: (turn) => (turn.appId ? changeAndroidApp({ pkg: engine.androidPackage(turn.appId), name: turn.name ?? engine.androidPackage(turn.appId), text: turn.text, from: turn.from }) : null),
    undo,
  });
  takeResults();
}
