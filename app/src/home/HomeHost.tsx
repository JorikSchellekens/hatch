// Root of the HOME activity ("HatchHome", SPEC 3.1, 3.3). It runs in its own
// React instance (HomeHost.kt), never torn down while Hatch is the default
// home app, so a misbehaving mini-app cannot take the launcher down.
//
// It loads the `home` mini-app (/sdcard/Hatch/apps/home) over the wallpaper
// (transparent root) and draws the Hatch bar above it. Safe mode (SPEC 3.3):
//   - the home bundle fails to load, or throws while rendering: switch to the
//     built-in fallback home (SafeHome) at once, unless a new build broke while
//     settling and an older good build was on screen (that one comes back,
//     runtime/versions.ts);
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
import { AppState, BackHandler, StyleSheet, View, useWindowDimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { HatchAppProvider, HatchBarProvider } from '@hatch/kit';
import HatchRuntime from '../../../modules/hatch-runtime';
import HatchLauncher, { getHomeLayer, type HomeLayer } from '../../../modules/hatch-launcher';
import { HatchShare } from '../../../modules/hatch-runtime/sharing';
import { AppCode, makeAppConsole, type LoadedApp } from '../runtime/loader';
import { Versions, type Shown } from '../runtime/versions';
import { heldFor, setHeld } from '../runtime/heldVersions';
import { KeepPlace } from '../../../packages/kit/src/keep';
import { busyUntil, noteBusy, onBusy } from '../../../packages/kit/src/busy';
import { emit, on } from '../runtime/bus';
import { installGlobalErrorHandler, registerSurface } from '../runtime/errors';
import { releaseApp } from '../runtime/resources';
import HatchBar from '../bar/HatchBar';
import { usePlaces } from '../sheet/place/open';
import * as engine from '../engine/client';
import HatchEngine from '../../../modules/hatch-engine';
import { readBuilt } from './firstBundle';
import { maybeNewBuild } from './newBuild';
import SafeHome, { SafeMenu, type SafeReason } from './SafeHome';
import * as rescue from '../rescue/actions';
import { useUpdateFix } from '../engine/useEngine';
import GettingFixed, { showsFixing } from '../fixing/GettingFixed';
import HomeCards from '../onboarding/HomeCards';
import { watchMiniApps } from '../runtime/launcher';
import { installNotifyTaps } from '../runtime/notifyTaps';
import LiveTheme from './LiveTheme';
import BubbleBridge from '../bubble/BubbleBridge';
import { homeQuiet } from '../glass/barGlass';
import GlassStage from '../glass/GlassStage';
import { keepOffset } from '../glass/offset';
import HomeSheet from '../sheet/HomeSheet';
import { PLAIN_AIR, usePlain } from '../sheet/PlainList';
import SheetArea from '../sheet/SheetArea';
import OverBlur from '../sheet/over/OverBlur';
import HomeOver from '../sheet/over/HomeOver';
import { FIELD, fieldHeight } from '../sheet/motion';
import { useHatchUi } from '../ui/useHatchUi';
import { OnSheet } from '../sheet/ink';
import { backPage } from '../sheet/page';
import { go, sheetHeight } from '../sheet/state';

const HOME = 'home';
/** Holding the Hatch bar this long opens the safe-mode menu (SPEC 3.3). */

installGlobalErrorHandler();

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; shown: Shown<LoadedApp> }
  | { kind: 'safe'; reason: SafeReason; error: string | null };

function errorText(e: unknown) {
  const err = e instanceof Error ? e : new Error(String(e));
  return String(err.stack || err).slice(0, 2000);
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
        setTimeout(() => emit('place:open', { appId: m.appId, name: m.name ?? m.appId, at: { since: m.since } }), 400);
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
    const hidden = () => {
      engine.appVisible('home', false);
      heldFor(HOME)?.(); // nobody is looking: a version that waited comes in
    };
    if (!HatchLauncher) return;
    const subs = [
      HatchLauncher.addListener('onHomeShown', () => engine.appVisible('home', true)),
      HatchLauncher.addListener('onHomeHidden', hidden),
      // Older shells have no onHomeHidden: going to the background still counts.
      AppState.addEventListener('change', (a) => a !== 'active' && hidden()),
    ];
    return () => subs.forEach((x) => x.remove());
  }, []);
}

/** The kit theme, following live wallpaper colour changes (no activity recreate). */
export default function HomeHost() {
  React.useEffect(installNotifyTaps, []);
  React.useEffect(keepOffset, []);
  const [access, setAccess] = React.useState(() => HatchRuntime.hasAllFilesAccess());
  const [state, setState] = React.useState<State>(() => {
    const crash = HatchLauncher?.homeCrashState();
    return crash?.safe ? { kind: 'safe', reason: 'crashes', error: crash.lastError } : { kind: 'loading' };
  });
  const [menu, setMenu] = React.useState(false);
  const fix = useUpdateFix(HOME);
  usePlaces();
  useMorning();
  useHomeVisible();
  const current = React.useRef<State>(state);
  current.current = state;
  const log = React.useMemo(() => makeAppConsole(HOME), []);

  const goSafe = React.useCallback((reason: SafeReason, error: string | null) => setState({ kind: 'safe', reason, error }), []);

  const [versions] = React.useState(() => {
    const code = new AppCode(HOME);
    const showHeld = () => v.now();
    const v: Versions<LoadedApp> = new Versions<LoadedApp>({
      keeper: code.keeper,
      evaluate: code.evaluate,
      draw: (shown) => setState({ kind: 'ready', shown }),
      report: (r) => engine.reportRender(HOME, r.ok, r.error && errorText(r.error), r.seq, r.held, r.waitedMs),
      failed: (e, stage) => {
        const text = errorText(e);
        if (stage === 'load') log.write('error', ['[hatch] home failed to load:', e]);
        else HatchLauncher?.recordHomeCrash(text);
        goSafe(stage, text);
      },
      busyUntil: () => (engine.isVisible(HOME) ? busyUntil(HOME) : 0),
      onBusy,
      held: (on) => setHeld(HOME, on ? showHeld : null),
      // Same code, rebuilt because a .json changed: just re-read the layout.
      same: () => emit('home:layoutChanged', null),
    });
    return v;
  });

  /** Every error from the home app's code ends up here. */
  const onHomeError = React.useCallback(
    (error: Error) => {
      log.write('error', ['[hatch] home error:', error]);
      const cur = current.current;
      if (versions.error(error)) return; // a new build: tried again, put back, or failed() above
      const text = errorText(error);
      HatchLauncher?.recordHomeCrash(text);
      // After a Hatch update this starts one fix (Getting fixed).
      engine.reportCrash(HOME, text, cur.kind === 'ready' ? cur.shown.app.seq : null);
      goSafe('render', text);
    },
    [goSafe, log, versions]
  );

  const load = React.useCallback(
    async (reason: 'open' | 'new build' | 'start again') => {
      if (!HatchRuntime.hasAllFilesAccess()) {
        setAccess(false);
        goSafe('noAccess', null);
        return;
      }
      setAccess(true);
      const t0 = Date.now();
      try {
        const code = await readBuilt(
          () => HatchRuntime.readBundle(HOME),
          async () => {
            await HatchRuntime.installDefaults();
            HatchRuntime.watchBundle(HOME); // there was no folder to watch until now
          }
        );
        if (current.current.kind === 'safe' && reason !== 'open' && current.current.reason === 'crashes') {
          // Crash-loop safe mode: a new build (Undo, Fix it, Reset) gets a fresh chance.
          HatchLauncher?.clearHomeCrashes();
        }
        await versions.offer({ code }, reason !== 'new build');
        const cur = current.current;
        log.write('info', [`[hatch] home ${reason}: ${Date.now() - t0} ms${cur.kind === 'ready' ? `, build ${cur.shown.app.seq ?? '-'} on screen (eval ${cur.shown.app.evalMs} ms)` : ''}, ${code.length} chars`]);
      } catch (e) {
        const text = errorText(e);
        log.write('error', [`[hatch] home ${reason} failed:`, e]);
        engine.reportRender(HOME, false, text);
        // A broken bundle never replaces a working one (SPEC 6.2).
        if (current.current.kind === 'ready') return;
        goSafe('load', text);
      }
    },
    [goSafe, log, versions]
  );

  // Engine connection and default apps (home may be the first Hatch screen ever shown).
  React.useEffect(() => {
    engine.connect();
    // Started in crash-loop safe mode: hatchd hears about it (after an update: one fix).
    const crashed = current.current;
    if (crashed.kind === 'safe' && crashed.reason === 'crashes') engine.reportCrash(HOME, crashed.error ?? 'Home crashed twice within 30 seconds.');
    // New, changed or restored mini-apps: the home app refreshes its icons.
    watchMiniApps();
    if (HatchRuntime.hasAllFilesAccess()) {
      const engineFiles = HatchRuntime.installEngineFiles().catch(() => {});
      HatchRuntime.installDefaults().then(
        async (installed) => {
          if (installed.includes(HOME)) load('new build');
          // Built-in apps already here follow this APK (hatchd/src/defaults.mjs); a new
          // home bundle reloads through the bundle watcher.
          await engineFiles;
          engine.send({ type: 'updateDefaults' });
        },
        () => {}
      );
    }
    // The owner chose to try a home screen someone sent (SPEC 6.5): hatchd swaps it in as one
    // change with Go back (hatchd also picks it up at its next start if this is missed).
    const homeSub = HatchShare.addListener('onHomeShared', () => engine.send({ type: 'applySharedHome' }));
    return () => {
      homeSub.remove();
    };
  }, [load]);

  React.useEffect(() => {
    if (current.current.kind !== 'safe' || current.current.reason !== 'crashes') load('open');
    HatchRuntime.watchBundle(HOME);
    const subs = [
      HatchRuntime.addListener('onBundleChanged', (e) => e.appId === HOME && load('new build')),
      HatchRuntime.addListener('onReloadRequest', (e) => e.appId === HOME && load('start again')),
    ];
    // Home could not be read last time (no room for it, say): each look at it tries again.
    const shown = HatchLauncher?.addListener('onHomeShown', () => {
      if (current.current.kind === 'safe' && current.current.reason === 'load') load('start again');
    });
    const offs = [
      on('app:reload', (id: string) => id === HOME && load('start again')),
      registerSurface(HOME, onHomeError),
      // A build the file watcher missed comes in too, also the first one ever, over the fallback home.
      engine.onMessage((m) => {
        const cur = current.current;
        if (maybeNewBuild(m, HOME, cur.kind === 'safe' ? cur.reason : null)) load('new build');
      }),
    ];
    // Back to the front after granting files access in Settings.
    const appState = AppState.addEventListener('change', (s) => {
      if (s === 'active' && current.current.kind === 'safe' && current.current.reason === 'noAccess' && HatchRuntime.hasAllFilesAccess()) {
        HatchRuntime.installDefaults().finally(() => load('start again'));
      }
    });
    return () => {
      HatchRuntime.unwatchBundle(HOME);
      subs.forEach((s) => s.remove());
      offs.forEach((off) => off());
      appState.remove();
      shown?.remove();
      versions.end();
      releaseApp(HOME);
    };
  }, [load, onHomeError, versions]);

  // Back never leaves home: it closes the topmost thing (the menu, the sheet, then home's own).
  React.useEffect(() => {
    const back = () => {
      if (menu) setMenu(false);
      else if (backPage()) return true;
      else if (sheetHeight() !== 'rest') go('rest');
      else emit('home:back', null);
      return true;
    };
    const sub = BackHandler.addEventListener('hardwareBackPress', back);
    const native = HatchLauncher?.addListener('onHomeBack', back);
    return () => {
      sub.remove();
      native?.remove();
    };
  }, [menu]);

  const safeActions = useSafeActions(() => load('start again'));
  const layer = React.useRef<HomeLayer>(null);
  const { fontScale } = useWindowDimensions();
  // A home from before the sheet lets its dock end where the field begins: it gets some air.
  const room = FIELD.gap + fieldHeight(useHatchUi().bar.size, fontScale) + (usePlain() ? PLAIN_AIR : 0);
  // Home as a picture, for the glass that passes over it (glass/). A plain view on older shells.
  const Layer = getHomeLayer();

  // The fix landed (or home went back to before the update): load it again, even if no new bundle arrives.
  const fixState = fix?.state;
  React.useEffect(() => {
    if ((fixState === 'fixed' || fixState === 'reverted') && current.current.kind === 'safe' && current.current.reason !== 'noAccess') load('start again');
  }, [fixState, load]);

  let body: React.ReactNode = null;
  if (state.kind === 'ready') {
    const { app, epoch, swap } = state.shown;
    const C = app.Component;
    body = (
      <HomeErrorBoundary key={epoch} onError={onHomeError}>
        <KeepPlace keeper={versions.keeper} version={swap}>
          <C />
        </KeepPlace>
      </HomeErrorBoundary>
    );
  } else if (state.kind === 'safe' && state.reason !== 'noAccess' && showsFixing(fix)) {
    // Home broke after a Hatch update: the compiled Getting fixed screen (SPEC 3.3).
    body = <GettingFixed item={fix} target="home" name="Home" onShippedHome={() => load('start again')} />;
  } else if (state.kind === 'safe') {
    body = <SafeHome reason={state.reason} error={state.error} actions={safeActions} hasAccess={access} />;
  }

  return (
    <GestureHandlerRootView style={styles.fill}>
      <SafeAreaProvider>
        <LiveTheme>
          <View
            style={styles.fill}
            onTouchStart={() => noteBusy(HOME, 'touch', true)}
            onTouchEnd={(e) => noteBusy(HOME, 'touch', e.nativeEvent.touches.length > 0)}
            onTouchCancel={() => noteBusy(HOME, 'touch')}
          >
            <HatchAppProvider appId={HOME}>
              <HatchBarProvider hidden={false} room={room}>
                <SheetArea>
                  {Layer ? <Layer ref={layer} onQuiet={homeQuiet} style={styles.fill}>{body}</Layer> : body}
                  {/* What was asked for in the first run, and Hatch's own questions (onboarding/HomeCards.tsx).
                      A full-screen, touch-through overlay of its own, never in home's layout (build 222). */}
                  {state.kind === 'ready' ? <HomeCards /> : null}
                </SheetArea>
              </HatchBarProvider>
            </HatchAppProvider>
          </View>
          {/* Home out of focus behind a menu or a folder; nothing at any other time. */}
          {access && state.kind === 'ready' ? <OverBlur /> : null}
          {/* The glass under the bar (ui.json bar.material): over the icons, under the bar's words. */}
          {access && state.kind === 'ready' ? <GlassStage layer={layer} /> : null}
          {/* Every app and every answer, on the glass (SPEC 3.5); its field is the bar below. */}
          {access && state.kind === 'ready' ? (
            <HatchAppProvider appId={HOME}>
              <OnSheet><HomeSheet /></OnSheet>
            </HatchAppProvider>
          ) : null}
          {/* Host-rendered, outside the home app's tree (SPEC 4.0). */}
          {access ? (
            // A silent 3 s hold on the bar opens the rescue (owner decision 4, SPEC 3.3);
            // the in-home menu only if this shell has no rescue screen.
            <OnSheet>
              <HatchBar appId={null} onHomeOptions={() => rescue.openRescue() || setMenu(true)} />
            </OnSheet>
          ) : null}
          {/* The menu, the open folder and the lifted icon, over the sheet and the bar too. */}
          {access && state.kind === 'ready' ? (
            <HatchAppProvider appId={HOME}>
              <OnSheet><HomeOver /></OnSheet>
            </HatchAppProvider>
          ) : null}
          <SafeMenu open={menu} onClose={() => setMenu(false)} actions={safeActions} />
          {/* The Hatch bubble over Android apps: its turns, Undo and look (bubble/BubbleBridge.tsx). */}
          <BubbleBridge />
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
