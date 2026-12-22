// Root of the HOME activity ("HatchHome", SPEC 3.1, 3.3). It runs in its own
// React instance (HomeHost.kt), never torn down while Hatch is the default
// home app, so a misbehaving mini-app cannot take the launcher down.
//
// It loads the `home` mini-app (/sdcard/Hatch/apps/home) over the wallpaper
// (transparent root) and draws the Hatch bar above it. Safe mode (SPEC 3.3):
//   - the home bundle fails to load, or throws while rendering: switch to the
//     built-in fallback home (SafeHome) at once, unless a new build broke while
//     settling and an older good build is on screen (that one stays);
//   - native crashes of this instance are counted in HomeHost.kt; 2 within
//     30 s and the next start goes straight to the fallback;
//   - holding the Hatch bar for 3 s opens the same menu on any home screen.
// Getting fixed (SPEC 3.3): when home fails after a Hatch update and hatchd is
// fixing it (or could not), the compiled Getting fixed screen shows instead of
// the fallback home; every crash is told to hatchd (one fix within a day of an
// update, afterUpdate.mjs), and home reloads by itself when the fix lands.
//
// layout.json: the home app reads and writes it at runtime (hatch.launcher.
// layout). A rebuild whose code is unchanged (hatchd rebuilt it because a
// .json file changed, e.g. Claude moved an icon) does not reload the app; it
// only tells it to read layout.json again ('home:layoutChanged').
import React from 'react';
import { AppState, BackHandler, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { HatchAppProvider, HatchBarProvider, ThemeProvider, wallpaperSeed } from '@hatch/kit';
import { useThemeOverrides } from '../../../packages/kit/src/theme';
import HatchRuntime from '../../../modules/hatch-runtime';
import HatchLauncher from '../../../modules/hatch-launcher';
import { HatchShare } from '../../../modules/hatch-runtime/sharing';
import { evaluateBundle, makeAppConsole, type LoadedApp } from '../runtime/loader';
import { emit, on } from '../runtime/bus';
import { installGlobalErrorHandler, registerSurface } from '../runtime/errors';
import HatchBar from '../bar/HatchBar';
import * as engine from '../engine/client';
import HatchEngine from '../../../modules/hatch-engine';
import SafeHome, { SafeMenu, type SafeReason } from './SafeHome';
import * as rescue from '../rescue/actions';
import { useUpdateFix } from '../engine/useEngine';
import GettingFixed, { showsFixing } from '../fixing/GettingFixed';
import WhatsNew from '../onboarding/WhatsNew';
import { installNotifyTaps } from '../runtime/notifyTaps';

const HOME = 'home';
/** A build counts as good once it has run this long without an error. */
const RENDER_SETTLE_MS = 1000;
/** Holding the Hatch bar this long opens the safe-mode menu (SPEC 3.3). */

installGlobalErrorHandler();

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; app: LoadedApp; generation: number }
  | { kind: 'safe'; reason: SafeReason; error: string | null };

function errorText(e: unknown) {
  const err = e instanceof Error ? e : new Error(String(e));
  return String(err.stack || err).slice(0, 2000);
}

/** The bundle without hatchd's "// hatch-bundle <seq>" banner, which changes every build. */
function codeKey(code: string) {
  return code.replace(/^\/\/ hatch-bundle \d+\n/, '');
}

class HomeErrorBoundary extends React.Component<{ onError: (e: Error) => void; children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    this.props.onError(error);
  }
  render() {
    return this.state.error ? null : this.props.children;
  }
}

/**
 * The morning notification (SPEC 4.4 overnight) opens Hatch with the improved
 * app: show its history, scrolled to last night's entries.
 */
function useMorning() {
  React.useEffect(() => {
    const show = (json: string | null | undefined) => {
      if (!json) return;
      try {
        const m = JSON.parse(json) as { appId: string; name?: string; since?: number };
        setTimeout(() => emit('bar:sheet', { appId: null, mode: 'history', target: m.appId, targetName: m.name ?? m.appId, since: m.since }), 400);
      } catch {}
    };
    const take = () => {
      try {
        show(HatchEngine.takeMorning());
      } catch {}
    };
    take();
    const subs = [AppState.addEventListener('change', (a) => a === 'active' && take())];
    try {
      subs.push(HatchEngine.addListener('onMorning', (e) => show(e.json)));
    } catch {}
    return () => subs.forEach((x) => x.remove());
  }, []);
}

/**
 * Tells hatchd whether the home screen is in front (HomeActivity resumed or
 * paused): while any Hatch window is, a ready app gets no Android notification,
 * the bar's line says it instead.
 */
function useHomeVisible() {
  React.useEffect(() => {
    engine.appVisible('home', AppState.currentState === 'active');
    if (!HatchLauncher) return;
    const subs = [
      HatchLauncher.addListener('onHomeShown', () => engine.appVisible('home', true)),
      HatchLauncher.addListener('onHomeHidden', () => engine.appVisible('home', false)),
      // Older shells have no onHomeHidden: going to the background still counts.
      AppState.addEventListener('change', (a) => a !== 'active' && engine.appVisible('home', false)),
    ];
    return () => subs.forEach((x) => x.remove());
  }, []);
}

/** The kit theme, following live wallpaper colour changes (no activity recreate). */
function LiveTheme({ children }: { children: React.ReactNode }) {
  const o = useThemeOverrides();
  const [seed, setSeed] = React.useState(wallpaperSeed);
  React.useEffect(() => {
    if (!HatchLauncher) return;
    const sub = HatchLauncher.addListener('onColorsChanged', () => setSeed(wallpaperSeed()));
    return () => sub.remove();
  }, []);
  // theme.json's seed still wins over the wallpaper (DESIGN 10).
  return <ThemeProvider seed={o.seed ?? seed}>{children}</ThemeProvider>;
}

export default function HomeHost() {
  React.useEffect(installNotifyTaps, []);
  const [access, setAccess] = React.useState(() => HatchRuntime.hasAllFilesAccess());
  const [state, setState] = React.useState<State>(() => {
    const crash = HatchLauncher?.homeCrashState();
    return crash?.safe ? { kind: 'safe', reason: 'crashes', error: crash.lastError } : { kind: 'loading' };
  });
  const [menu, setMenu] = React.useState(false);
  const fix = useUpdateFix(HOME);
  useMorning();
  useHomeVisible();
  const generation = React.useRef(0);
  const loadRequest = React.useRef(0);
  const current = React.useRef<State>(state);
  current.current = state;
  const loadedKey = React.useRef<string | null>(null);
  const lastGood = React.useRef<LoadedApp | null>(null);
  const trial = React.useRef<{ app: LoadedApp; reported: boolean; timer: ReturnType<typeof setTimeout> | null } | null>(null);
  const log = React.useMemo(() => makeAppConsole(HOME), []);

  const goSafe = React.useCallback((reason: SafeReason, error: string | null) => {
    if (trial.current?.timer) clearTimeout(trial.current.timer);
    setState({ kind: 'safe', reason, error });
  }, []);

  const showApp = React.useCallback((app: LoadedApp) => {
    generation.current += 1;
    setState({ kind: 'ready', app, generation: generation.current });
  }, []);

  const tryBuild = React.useCallback(
    (app: LoadedApp) => {
      if (trial.current?.timer) clearTimeout(trial.current.timer);
      showApp(app);
      const tr = { app, reported: false, timer: null as ReturnType<typeof setTimeout> | null };
      trial.current = tr;
      tr.timer = setTimeout(() => {
        if (trial.current !== tr || tr.reported) return;
        tr.reported = true;
        lastGood.current = app;
        engine.reportRender(HOME, true, undefined, app.seq);
      }, RENDER_SETTLE_MS);
    },
    [showApp]
  );

  /** Every error from the home app's code ends up here. */
  const onHomeError = React.useCallback(
    (error: Error) => {
      const text = errorText(error);
      log.write('error', ['[hatch] home error:', error]);
      const crash = HatchLauncher?.recordHomeCrash(text);
      const tr = trial.current;
      if (tr && !tr.reported) {
        tr.reported = true;
        if (tr.timer) clearTimeout(tr.timer);
        engine.reportRender(HOME, false, text, tr.app.seq);
        // A new build broke while settling: the last good one stays (SPEC 6.2).
        if (lastGood.current && lastGood.current !== tr.app && !crash?.safe) {
          showApp(lastGood.current);
          return;
        }
      } else {
        // Broke after it settled: after a Hatch update this starts one fix (Getting fixed).
        const cur = current.current;
        engine.reportCrash(HOME, text, cur.kind === 'ready' ? cur.app.seq : null);
      }
      goSafe('render', text);
    },
    [goSafe, log, showApp]
  );

  const load = React.useCallback(
    async (reason: 'open' | 'reload') => {
      const request = ++loadRequest.current;
      if (!HatchRuntime.hasAllFilesAccess()) {
        setAccess(false);
        goSafe('noAccess', null);
        return;
      }
      setAccess(true);
      const t0 = Date.now();
      try {
        const code = await HatchRuntime.readBundle(HOME);
        if (request !== loadRequest.current) return;
        const key = codeKey(code);
        if (reason === 'reload' && key === loadedKey.current && current.current.kind === 'ready') {
          // Same code, rebuilt because a .json changed: just re-read the layout.
          emit('home:layoutChanged', null);
          return;
        }
        if (current.current.kind === 'safe' && reason === 'reload' && current.current.reason === 'crashes') {
          // Crash-loop safe mode: a new build (Undo, Fix it, Reset) gets a fresh chance.
          HatchLauncher?.clearHomeCrashes();
        }
        const app = evaluateBundle(HOME, code);
        loadedKey.current = key;
        tryBuild(app);
        log.write('info', [`[hatch] home ${reason}: read+eval ${Date.now() - t0} ms (eval ${app.evalMs} ms, ${code.length} chars, build ${app.seq ?? '-'})`]);
      } catch (e) {
        if (request !== loadRequest.current) return;
        const text = errorText(e);
        log.write('error', [`[hatch] home ${reason} failed:`, e]);
        engine.reportRender(HOME, false, text);
        // A broken bundle never replaces a working one (SPEC 6.2).
        if (reason === 'reload' && current.current.kind === 'ready') return;
        goSafe('load', text);
      }
    },
    [goSafe, log, tryBuild]
  );

  // Engine connection and default apps (home may be the first Hatch screen ever shown).
  React.useEffect(() => {
    engine.connect();
    // Started in crash-loop safe mode: hatchd hears about it (after an update: one fix).
    const crashed = current.current;
    if (crashed.kind === 'safe' && crashed.reason === 'crashes') engine.reportCrash(HOME, crashed.error ?? 'Home crashed twice within 30 seconds.');
    // New, changed or restored mini-apps: the home app refreshes its icons.
    const offEngine = engine.onMessage((m) => {
      // The engine announces the bundle after writing it. Use that signal
      // as well as the file watcher so Home can pick up the new version.
      if (m.type === 'bundled' && m.appId === HOME) load('reload');
      if (m.appId !== HOME && (m.type === 'appCreated' || m.type === 'appReady' || m.type === 'done' || m.type === 'restored' || m.type === 'appRemoved' || (m.type === 'error' && m.removed))) {
        emit('home:miniAppsChanged', m.appId ?? null);
      }
      // One request changed several apps (apps: [...]): the others changed too.
      if ((m.type === 'done' || m.type === 'restored') && Array.isArray(m.apps)) {
        for (const other of m.apps) if (other !== m.appId && other !== HOME) emit('home:miniAppsChanged', other);
      }
    });
    if (HatchRuntime.hasAllFilesAccess()) {
      const engineFiles = HatchRuntime.installEngineFiles().catch(() => {});
      HatchRuntime.installDefaults().then(
        async (installed) => {
          if (installed.includes(HOME)) load('reload');
          // Built-in apps already here follow this APK (hatchd/src/defaults.mjs); a new
          // home bundle reloads through the bundle watcher.
          await engineFiles;
          engine.send({ type: 'updateDefaults' });
        },
        () => {}
      );
    }
    // A received app was added (Nearby or a .hatch file): redraw.
    const shareSub = HatchShare.addListener('onAppsChanged', (e) => emit('home:miniAppsChanged', e?.appId ?? null));
    // The owner chose to try a home screen someone sent (SPEC 6.5): hatchd swaps it in as one
    // change with Go back (hatchd also picks it up at its next start if this is missed).
    const homeSub = HatchShare.addListener('onHomeShared', () => engine.send({ type: 'applySharedHome' }));
    return () => {
      offEngine();
      shareSub.remove();
      homeSub.remove();
    };
  }, [load]);

  React.useEffect(() => {
    if (current.current.kind !== 'safe' || current.current.reason !== 'crashes') load('open');
    HatchRuntime.watchBundle(HOME);
    const subs = [
      HatchRuntime.addListener('onBundleChanged', (e) => e.appId === HOME && load('reload')),
      HatchRuntime.addListener('onReloadRequest', (e) => e.appId === HOME && load('reload')),
    ];
    const offs = [on('app:reload', (id: string) => id === HOME && load('reload')), registerSurface(HOME, onHomeError)];
    // Back to the front after granting files access in Settings.
    const appState = AppState.addEventListener('change', (s) => {
      if (s === 'active' && current.current.kind === 'safe' && current.current.reason === 'noAccess' && HatchRuntime.hasAllFilesAccess()) {
        HatchRuntime.installDefaults().finally(() => load('reload'));
      }
    });
    return () => {
      loadRequest.current++;
      HatchRuntime.unwatchBundle(HOME);
      subs.forEach((s) => s.remove());
      offs.forEach((off) => off());
      appState.remove();
      if (trial.current?.timer) clearTimeout(trial.current.timer);
    };
  }, [load, onHomeError]);

  // Back never leaves home: it closes the topmost thing (drawer, folder, menu).
  React.useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (menu) setMenu(false);
      else emit('home:back', null);
      return true;
    });
    const native = HatchLauncher?.addListener('onHomeBack', () => emit('home:back', null));
    return () => {
      sub.remove();
      native?.remove();
    };
  }, [menu]);

  const safeActions = useSafeActions(() => load('reload'));

  // The fix landed (or home went back to before the update): load it again, even if no new bundle arrives.
  const fixState = fix?.state;
  React.useEffect(() => {
    if ((fixState === 'fixed' || fixState === 'reverted') && current.current.kind === 'safe' && current.current.reason !== 'noAccess') load('reload');
  }, [fixState, load]);

  let body: React.ReactNode = null;
  if (state.kind === 'ready') {
    const C = state.app.Component;
    body = (
      <HomeErrorBoundary key={state.generation} onError={onHomeError}>
        <C />
      </HomeErrorBoundary>
    );
  } else if (state.kind === 'safe' && state.reason !== 'noAccess' && showsFixing(fix)) {
    // Home broke after a Hatch update: the compiled Getting fixed screen (SPEC 3.3).
    body = <GettingFixed item={fix} target="home" name="Home" onShippedHome={() => load('reload')} />;
  } else if (state.kind === 'safe') {
    body = <SafeHome reason={state.reason} error={state.error} actions={safeActions} hasAccess={access} />;
  }

  return (
    <GestureHandlerRootView style={styles.fill}>
      <SafeAreaProvider>
        <LiveTheme>
          <View style={styles.fill}>
            <HatchAppProvider appId={HOME}>
              <HatchBarProvider hidden={false}>{body}</HatchBarProvider>
            </HatchAppProvider>
          </View>
          {/* Once, for people who had Hatch before the tour: "See what's new" (onboarding/WhatsNew.tsx).
              A full-screen, touch-through overlay of its own, never in home's layout (build 222);
              before the bar, so the bar and its sheet draw above it. */}
          {state.kind === 'ready' ? <WhatsNew /> : null}
          {/* Host-rendered, outside the home app's tree (SPEC 4.0). */}
          {access ? (
            // A silent 3 s hold on the bar opens the rescue (owner decision 4, SPEC 3.3);
            // the in-home menu only if this shell has no rescue screen.
            <HatchBar appId={null} onHomeOptions={() => rescue.openRescue() || setMenu(true)} />
          ) : null}
          <SafeMenu open={menu} onClose={() => setMenu(false)} actions={safeActions} />
        </LiveTheme>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

export type SafeActions = {
  /** The commit one change back, or null when there is nothing to undo. */
  undoTo: string | null;
  busy: boolean;
  undo(): void;
  fix(error: string | null): void;
  reset(): void;
  /** Opens the rescue screen (false on a shell without it). */
  rescue(): boolean;
};

function useSafeActions(reload: () => void): SafeActions {
  const [undoTo, setUndoTo] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const refresh = React.useCallback(() => {
    engine.history(HOME).then((items) => setUndoTo(items && items.length >= 2 ? items[1].commit : null));
  }, []);
  React.useEffect(() => {
    refresh();
    const off = engine.onMessage((m) => {
      const touchedHome = m.appId === HOME || (Array.isArray(m.apps) && m.apps.includes(HOME));
      if (touchedHome && (m.type === 'done' || m.type === 'restored' || m.type === 'error')) {
        setBusy(false);
        refresh();
      }
    });
    return off;
  }, [refresh]);
  return {
    undoTo,
    busy,
    undo: () => {
      if (!undoTo) return;
      setBusy(true);
      engine.restoreTo(HOME, undoTo);
    },
    fix: (error) => {
      setBusy(true);
      engine.fixApp(HOME, error ?? 'The home screen does not look or work right. Check index.tsx and layout.json.');
    },
    // The rescue's reset: one change with Undo through the engine, natively when it is not there.
    reset: () => {
      setBusy(true);
      rescue
        .resetHome()
        .then(() => reload())
        .finally(() => setBusy(false));
    },
    rescue: () => rescue.openRescue(),
  };
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: 'transparent' },
});
