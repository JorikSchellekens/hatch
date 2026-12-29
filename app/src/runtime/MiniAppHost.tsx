// Root component of every mini-app surface ("HatchMiniApp"). Each
// MiniAppActivity mounts one of these with initialProps {appId, origin, bar?, open?}.
// Local apps all live in the shared React instance. An app from someone else
// (origin "received") runs in its own instance (SPEC 6.4, 13) with no Hatch
// bar and no engine: it never gets the hatchd token.
//
// Errors (SPEC 3.3, 6.2, 6.4):
//   - A new build comes in under the screen that is there, at a calm moment
//     (versions.ts). If it fails within SETTLE_MS (render, effect, timer or
//     handler) it starts once from the beginning; if it fails again it is
//     reported to hatchd (auto-fix), and the last good build comes back with what
//     the person had: a broken bundle never replaces a working one.
//   - Any later error shows the friendly crash screen with Undo and Fix it.
//   - Getting fixed (SPEC 3.3): every error that shows the crash screen is
//     told to hatchd; within a day of a Hatch update it starts one fix
//     (afterUpdate.mjs), and while it runs (or if it could not fix it) the
//     compiled Getting fixed screen shows instead, with the live status.
import { requireOptionalNativeModule } from 'expo';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureHandlerRootView, GestureDetector, useLongPressGesture } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Button, HatchAppProvider, HatchBarProvider, Text, ThemeProvider, useTheme } from '@hatch/kit';
import HatchRuntime from '../../../modules/hatch-runtime';
import { AppCode, BLOCKED_FOR_RECEIVED, GATED_MODULES, gatedRequires, makeAppConsole, type LoadedApp } from './loader';
import { Versions, type Shown } from './versions';
import { setHeld } from './heldVersions';
import { KeepPlace } from '../../../packages/kit/src/keep';
import { busyUntil, forgetTyped, noteBusy, onBusy } from '../../../packages/kit/src/busy';
import { HatchGrants } from '../../../modules/hatch-runtime/sharing';
import { emit, on } from './bus';
import KeyboardRoom from './KeyboardRoom';
import { registerSurface } from './errors';
import { releaseApp } from './resources';
import { S } from '../strings';
import HatchBar from '../bar/HatchBar';
import Reveal, { beforeSwap } from '../bar/Reveal';
import { catchUpSnap, registerSnapView } from '../bar/snaps';
import * as engine from '../engine/client';
import { markScratch } from '../../../packages/kit/src/app';
import { setOpenTarget } from '../../../packages/kit/src/openTarget';
import { reportEvent, reportReady, SELFTEST_DENIED, selfTestId } from './selfTest';
import * as usage from './usage';
import { trackAppVisible } from './appVisibility';
import { useStatusIcons } from '../ui/statusIcons';
import OnScreenProvider from './OnScreenProvider';
import { memoryShort, noteHidden } from './putAway';
import { useUpdateFix } from '../engine/useEngine';
import GettingFixed, { showsFixing } from '../fixing/GettingFixed';
import { appRules } from '../../../packages/kit/src/rules';

/**
 * Shared apps (SPEC 6.5, 6.10): after a change, the new version is served on the
 * app's link and in the groups this phone made, so everyone who has it gets it.
 * Native does nothing for apps that were never shared and have no group.
 */
function publishToGroups(appId: string) {
  const bare = requireOptionalNativeModule('HatchBare') as { available(): boolean; groupPublish(id: string): Promise<void> } | null;
  try {
    if (!bare?.available()) return;
    bare.groupPublish(appId).catch(() => {});
  } catch {}
}

// One value per JS runtime: identical ids in two apps' logs mean they share one instance.
const RUNTIME_ID = Math.random().toString(36).slice(2, 10);

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; shown: Shown<LoadedApp> }
  /** Hidden, and its screen given back (putAway.ts). */
  | { kind: 'away' }
  | { kind: 'error'; error: Error };

class AppErrorBoundary extends React.Component<
  { onError: (e: Error) => void; children: React.ReactNode },
  { error: Error | null }
> {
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

/** Render results go to hatchd for auto-fix (SPEC 4.3); received apps never talk to the engine. */
function reportRender(received: boolean, appId: string, ok: boolean, error?: string, seq?: number | null, held?: boolean, waitedMs?: number) {
  if (!received) engine.reportRender(appId, ok, error, seq, held, waitedMs);
}

function errorText(e: Error) {
  return String(e?.stack || e).slice(0, 2000);
}

function CrashScreen({ appId, name, error, onRetry, received }: { appId: string; name: string; error: Error; onRetry: () => void; received: boolean }) {
  const t = useTheme();
  const [undoTo, setUndoTo] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    if (received) return;
    let live = true;
    // "Undo last change" = the app as it was one change ago (History's second row).
    engine.history(appId).then((items) => {
      if (live && items && items.length >= 2) setUndoTo(items[1].commit);
    });
    return () => {
      live = false;
    };
  }, [appId, received]);
  return (
    <View style={[styles.center, { backgroundColor: t.colors.surface, padding: t.space.xl, gap: t.space.md }]}>
      <Text variant="headline" style={styles.textCenter}>{S.crashTitle(name)}</Text>
      <Text color="onSurfaceVariant" style={styles.textCenter}>{received ? S.crashBodyReceived : undoTo ? S.crashBody : S.crashBodyNoUndo}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: t.space.sm, marginTop: t.space.lg }}>
        {undoTo ? (
          <Button
            title={S.crashUndo}
            variant="filled"
            disabled={busy}
            onPress={() => {
              setBusy(true);
              engine.restoreTo(appId, undoTo);
            }}
          />
        ) : null}
        {received ? null : <Button
          title={S.crashFix}
          variant={undoTo ? 'tonal' : 'filled'}
          disabled={busy}
          onPress={() => {
            setBusy(true);
            engine.fixApp(appId, errorText(error));
          }}
        />}
        <Button title={S.retry} variant={received ? 'filled' : 'text'} onPress={onRetry} />
        <Button title={S.crashClose} variant="text" onPress={() => HatchRuntime.closeApp(appId)} />
      </View>
    </View>
  );
}

/** Rendered after the app's root: its effect runs once the whole first render is committed. */
function FirstPaint({ onDone }: { onDone: () => void }) {
  React.useEffect(() => {
    onDone();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

/** Under the theme, so it follows light and dark. */
function StatusIcons({ appId }: { appId: string }) {
  useStatusIcons(appId, useTheme().dark);
  return null;
}

// Once per React instance: every local app's window is in this one.
HatchRuntime.addListener('onMemoryShort', (e) => {
  const ids = memoryShort(e.all);
  if (ids.length) console.log(`[hatch] short of memory: put away ${ids.join(', ')}`);
});

function Blank() {
  const t = useTheme();
  return <View style={[styles.fill, { backgroundColor: t.colors.surface }]} />;
}

type Manifest = { name?: string; bar?: string };

/** The open target native passed as JSON (an invite joined, a notification tap, a share): SPEC 6.6. */
function takeOpen(appId: string, json: string | undefined | null) {
  if (!json) return;
  try {
    const t = JSON.parse(json);
    if (t && typeof t === 'object') setOpenTarget(appId, t);
  } catch {}
}

export default function MiniAppHost({ appId: realId, origin, bar, open, selfTest: selfTestProp }: { appId: string; origin?: 'local' | 'received'; bar?: string; open?: string; selfTest?: string }) {
  // A self-test (SPEC 4.4, native SelfTest.kt) runs the app under its own id
  // with scratch data, side effects off, no bar and no engine traffic.
  const selfTest = selfTestProp === '1' && origin !== 'received';
  const appId = selfTest ? selfTestId(realId) : realId;
  const received = origin === 'received' || selfTest;
  const [state, setState] = React.useState<State>({ kind: 'loading' });
  // "Change it" (home menu): the bar opens for typing once the app is on screen.
  const barAsked = React.useRef(bar === 'typing' && !received);
  React.useEffect(() => {
    if (!barAsked.current || state.kind === 'loading') return;
    barAsked.current = false;
    // After the bar has mounted and subscribed; harmless if the surface is gone by then.
    setTimeout(() => emit('bar:open', appId), 300);
  }, [state.kind, appId]);
  React.useEffect(() => {
    if (received) return;
    const sub = HatchRuntime.addListener('onBarRequest', (e) => e.appId === appId && emit('bar:open', appId));
    return () => sub.remove();
  }, [appId, received]);
  // Opened for something (SPEC 6.6): at launch, and again when already open.
  const opened = React.useRef(false);
  if (!opened.current) {
    opened.current = true;
    if (!selfTest) takeOpen(appId, open);
  }
  React.useEffect(() => {
    if (selfTest) return;
    const sub = HatchRuntime.addListener('onOpenTarget', (e) => e.appId === appId && takeOpen(appId, e.json));
    return () => sub.remove();
  }, [appId, selfTest]);
  const [manifest, setManifest] = React.useState<Manifest>({});
  /** It may go on while hidden (app.json background), or that is not known yet. */
  const goesOn = React.useRef(true);
  // Getting fixed after a Hatch update (never for an app from someone else or a test run).
  const fix = useUpdateFix(received ? null : appId);
  // The app's own view (not the bar), for the timeline's pictures.
  const appView = React.useRef<React.ComponentRef<typeof View>>(null);
  React.useEffect(() => {
    if (selfTest) return;
    registerSnapView(appId, appView);
    return () => registerSnapView(appId, null);
  }, [appId, selfTest]);
  const name = manifest.name ?? appId;
  const tracker = React.useMemo(() => (received ? undefined : usage.makeTracker(appId)), [appId, received]);
  const current = React.useRef<State>(state);
  current.current = state;
  // First render time per version, for "What Hatch learns" (SPEC 4.4).
  const shownAt = React.useRef(0);
  /** The app's window is in front: only then is there someone to wait for. */
  const seen = React.useRef(true);
  const [versions] = React.useState(() => {
    const code = new AppCode(appId, { dryRun: selfTest, track: received ? undefined : tracker });
    const showHeld = () => v.now();
    const v: Versions<LoadedApp> = new Versions<LoadedApp>({
      keeper: code.keeper,
      evaluate: code.evaluate,
      draw: (shown) => {
        shownAt.current = Date.now();
        setState({ kind: 'ready', shown });
      },
      report: (r) => reportRender(received, appId, r.ok, r.error && errorText(r.error), r.seq, r.held, r.waitedMs),
      settled: () => {
        if (selfTest) reportReady(appId, true);
        else if (!received) catchUpSnap(appId);
      },
      failed: (error, stage) => {
        if (stage === 'load') makeAppConsole(appId).write('error', ['[hatch] load failed:', error]);
        if (selfTest) reportReady(appId, false, error);
        setState({ kind: 'error', error });
      },
      before: (rebuilt) => (selfTest ? Promise.resolve() : beforeSwap(appId, rebuilt)),
      busyUntil: () => (seen.current ? busyUntil(appId) : 0),
      onBusy,
      held: (on) => !received && setHeld(appId, on ? showHeld : null),
    });
    return v;
  });

  /** Every error from this app's code ends up here. */
  const onAppError = React.useCallback(
    (error: Error) => {
      makeAppConsole(appId).write('error', ['[hatch] error:', error]);
      if (!received) usage.recorder(appId)?.error(String(error?.message ?? error));
      const cur = current.current;
      if (versions.error(error)) return; // a new build: tried again, put back, or failed() above
      if (selfTest) reportEvent(appId, error);
      // After a Hatch update this starts one fix (Getting fixed); otherwise hatchd ignores it.
      else if (!received) engine.reportCrash(appId, errorText(error), cur.kind === 'ready' ? cur.shown.app.seq : null);
      setState({ kind: 'error', error });
    },
    [appId, versions, received, selfTest]
  );

  const load = React.useCallback(
    /** `clean`: from the beginning (the app asked, or Try again), not under the screen that is there. */
    async (reason: 'open' | 'new build' | 'start again') => {
      const t0 = Date.now();
      try {
        const apps = await HatchRuntime.listApps();
        const entry = apps.find((a) => a.id === appId);
        if (entry?.manifest) {
          try {
            const m = JSON.parse(entry.manifest);
            goesOn.current = m.background !== false && m.background !== undefined;
            setManifest(m);
          } catch {}
        }
        const code = await HatchRuntime.readBundle(realId);
        // Locked libraries a received app uses: ask before it runs (SPEC 13).
        const denied = new Set<string>(selfTest ? SELFTEST_DENIED : []);
        if (selfTest) markScratch(appId, realId); // fresh copy of the real data on every (re)load
        else if (received) {
          BLOCKED_FOR_RECEIVED.forEach((m) => denied.add(m));
          for (const mod of gatedRequires(code)) {
            if (!(await HatchGrants.check(GATED_MODULES[mod]))) denied.add(mod);
          }
        }
        await versions.offer({ code, denied }, reason !== 'new build');
        const cur = current.current;
        makeAppConsole(appId).write('info', [
          `[hatch] ${reason} (runtime ${RUNTIME_ID}): ${Date.now() - t0} ms${cur.kind === 'ready' ? `, build ${cur.shown.app.seq ?? '-'} on screen (eval ${cur.shown.app.evalMs} ms)` : ''}, ${code.length} chars`,
        ]);
      } catch (e) {
        const error = e instanceof Error ? e : new Error(String(e));
        makeAppConsole(appId).write('error', [`[hatch] ${reason} failed:`, error]);
        reportRender(received, appId, false, errorText(error));
        if (selfTest) reportReady(appId, false, error);
        if (current.current.kind === 'ready') return;
        setState({ kind: 'error', error });
      }
    },
    [appId, realId, versions, received, selfTest]
  );

  // The first screen (the app, a crash or Getting fixed) is committed, so its
  // views are queued for the UI thread: let the window draw (MiniAppActivity
  // holds the first draw so an open never shows a half-built app). Once.
  // Again when it comes back from being put away: the window waits for its screen then too.
  const ready = state.kind !== 'loading' && state.kind !== 'away';
  React.useEffect(() => {
    if (!ready || selfTest) return;
    try {
      HatchRuntime.contentReady?.(realId);
    } catch {}
  }, [ready, realId, selfTest]);

  React.useEffect(() => {
    if (received) return;
    engine.appOpened(appId);
    return () => engine.appClosed(appId);
  }, [appId, received]);

  // Rules (SPEC 6.9): what this app's rules need is asked when it opens (never in the
  // background), with the app on screen, so the ask makes sense. A few seconds in.
  React.useEffect(() => {
    if (selfTest) return;
    const t = setTimeout(() => {
      try {
        void appRules(appId)
          .askPending()
          .catch(() => {});
      } catch {}
    }, 1500);
    return () => clearTimeout(t);
  }, [appId, selfTest]);

  // Sessions for "What Hatch learns" (SPEC 4.4): this app's window in front = a session.
  // Not AppState: home and every local app share one process, so AppState stays
  // "active" when the person goes home (no session ever ended, device test, build 71).
  // The same signal tells hatchd the app is on screen: opening it clears its ready or needs line.
  // Mounted is not on screen: a window started behind another app never resumed (appVisibility.ts).
  React.useEffect(() => {
    if (received) return;
    let back: (() => void) | null = null;
    const stop = trackAppVisible(appId, HatchRuntime, (visible) => {
      seen.current = visible;
      back?.();
      back = null;
      if (visible) versions.wake(); // put away while hidden: the same screen again
      else {
        versions.now(); // nobody is looking: a version that waited comes in
        back = noteHidden({
          appId,
          since: Date.now(),
          calm: () => (current.current.kind === 'ready' && !goesOn.current ? versions.calm : null),
          changing: () => engine.changing(appId),
          putAway: () => {
            if (!versions.rest()) return false;
            setState({ kind: 'away' });
            HatchRuntime.putAway?.(appId);
            return true;
          },
        });
      }
      engine.appVisible(appId, visible);
      if (visible) usage.sessionStart(appId);
      else usage.sessionEnd(appId);
    });
    return () => {
      stop(); // reports "not visible" if it was
      back?.();
      forgetTyped(appId);
    };
  }, [appId, received, versions]);

  React.useEffect(() => {
    load('open');
    if (!selfTest) HatchRuntime.watchBundle(appId);
    const subs = selfTest
      ? [HatchRuntime.addListener('onSelfTest', (e) => e.testId === appId && e.action === 'reset' && load('start again'))]
      : [
          HatchRuntime.addListener('onBundleChanged', (e) => {
            if (e.appId !== appId) return;
            load('new build');
            publishToGroups(appId);
          }),
          HatchRuntime.addListener('onReloadRequest', (e) => e.appId === appId && load('start again')),
        ];
    if (!selfTest) publishToGroups(appId);
    const offReload = on('app:reload', (id: string) => id === appId && load('start again'));
    const offCrash = registerSurface(appId, onAppError);
    return () => {
      versions.end();
      releaseApp(appId); // close the app's sockets and BLE connections
      if (!selfTest) HatchRuntime.unwatchBundle(appId);
      subs.forEach((s) => s.remove());
      offReload();
      offCrash();
    };
  }, [appId, load, onAppError, selfTest, versions]);

  // The fix landed (or the app went back to before the update): load it again.
  const fixState = fix?.state;
  React.useEffect(() => {
    if ((fixState === 'fixed' || fixState === 'reverted') && current.current.kind === 'error') load('start again');
  }, [fixState, load]);

  // Two-finger long-press anywhere in the app opens the bar (SPEC 4.0; the
  // backup when the bar is hidden).
  const twoFinger = useLongPressGesture({
    numberOfPointers: 2,
    minDuration: 500,
    runOnJS: true,
    onActivate: () => emit('bar:open', appId),
  });

  let body: React.ReactNode;
  if (state.kind === 'loading' || state.kind === 'away') body = <Blank />;
  else if (state.kind === 'error' && selfTest) body = <Blank />;
  else if (state.kind === 'error' && showsFixing(fix)) body = <GettingFixed item={fix} target="app" name={name} onClose={() => HatchRuntime.closeApp(appId)} />;
  else if (state.kind === 'error') body = <CrashScreen appId={appId} name={name} error={state.error} onRetry={() => load('start again')} received={received} />;
  else {
    const { app, epoch, swap } = state.shown;
    const C = app.Component;
    body = (
      <AppErrorBoundary key={epoch} onError={onAppError}>
        <KeepPlace keeper={versions.keeper} version={swap}>
          <C />
        </KeepPlace>
        {received ? null : <FirstPaint onDone={() => usage.recorder(appId)?.opened(Date.now() - shownAt.current)} />}
      </AppErrorBoundary>
    );
  }

  const hidden = manifest.bar === 'hidden';
  return (
    <GestureHandlerRootView style={styles.fill}>
      <SafeAreaProvider>
        <ThemeProvider>
          <OnScreenProvider appId={appId} received={received}>
          {selfTest ? null : <StatusIcons appId={realId} />}
          <GestureDetector gesture={twoFinger}>
            <View
              ref={appView}
              collapsable={false}
              style={styles.fill}
              // Sees every touch start without taking it: the resting bar
              // comes back on a touch near it (DESIGN 5.2a).
              // Dead taps (SPEC 4.4): a short touch after which no handler ran.
              onTouchStart={(e) => {
                noteBusy(appId, 'touch', true);
                if (!received) usage.touchStart(appId, e.nativeEvent.pageX, e.nativeEvent.pageY);
              }}
              onTouchEnd={(e) => {
                noteBusy(appId, 'touch', e.nativeEvent.touches.length > 0);
                if (!received) usage.touchEnd(appId, e.nativeEvent.pageX, e.nativeEvent.pageY);
              }}
              onTouchCancel={() => noteBusy(appId, 'touch')}
              onStartShouldSetResponderCapture={(e) => {
                emit('bar:touch', { appId, x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });
                return false;
              }}
            >
              <HatchAppProvider appId={appId}>
                <HatchBarProvider hidden={hidden}>
                  <KeyboardRoom appId={appId}>{body}</KeyboardRoom>
                </HatchBarProvider>
              </HatchAppProvider>
            </View>
          </GestureDetector>
          {/* A new version: the wash and the afterglow (INTERACTION 3.6). */}
          {!received && state.kind === 'ready' ? <Reveal appId={appId} generation={state.shown.swap} /> : null}
          {/* Host-rendered, outside the mini-app's tree (SPEC 4.0). */}
          {received ? null : <HatchBar appId={appId} hidden={hidden} name={name} />}
          </OnScreenProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  textCenter: { textAlign: 'center' },
});
