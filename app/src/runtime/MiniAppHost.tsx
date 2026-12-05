// Root component of every mini-app surface ("HatchMiniApp"). Each
// MiniAppActivity mounts one of these with initialProps {appId}; they all live
// in the same React instance.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Button, HatchAppProvider, Text, ThemeProvider, useTheme } from '@hatch/kit';
import HatchRuntime from '../../../modules/hatch-runtime';
import { evaluateBundle, makeAppConsole, type LoadedApp } from './loader';
import { on } from './bus';
import { registerSurface } from './errors';
import { releaseApp } from './resources';
import { S } from '../strings';
import HatchBar from '../bar/HatchBar';
import * as engine from '../engine/client';

// One value per JS runtime: identical ids in two apps' logs mean they share one instance.
const RUNTIME_ID = Math.random().toString(36).slice(2, 10);

type State =
  | { kind: 'loading' }
  | { kind: 'ready'; app: LoadedApp; generation: number }
  | { kind: 'error'; error: Error };

class AppErrorBoundary extends React.Component<
  { appId: string; name: string; onRetry: () => void; children: React.ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    makeAppConsole(this.props.appId).write('error', ['Render error:', error]);
    // hatchd waits for this after a turn and auto-fixes once (SPEC 4.3).
    engine.reportRender(this.props.appId, false, String(error?.stack || error).slice(0, 2000));
  }
  render() {
    if (this.state.error) {
      return (
        <CrashScreen
          appId={this.props.appId}
          name={this.props.name}
          onRetry={() => {
            this.setState({ error: null });
            this.props.onRetry();
          }}
        />
      );
    }
    return this.props.children;
  }
}

function CrashScreen({ appId, name, onRetry }: { appId: string; name: string; onRetry: () => void }) {
  const t = useTheme();
  return (
    <View style={[styles.center, { backgroundColor: t.colors.surface, padding: t.space.xl, gap: t.space.md }]}>
      <Text variant="headline" style={styles.textCenter}>{S.crashTitle(name)}</Text>
      <Text color="onSurfaceVariant" style={styles.textCenter}>{S.crashBody}</Text>
      <View style={{ flexDirection: 'row', gap: t.space.sm, marginTop: t.space.lg }}>
        <Button title={S.retry} variant="filled" onPress={onRetry} />
        <Button title={S.crashClose} variant="tonal" onPress={() => HatchRuntime.closeApp(appId)} />
      </View>
    </View>
  );
}

/** Reports a successful first render of each loaded generation to hatchd. */
function RenderedOk({ appId }: { appId: string }) {
  React.useEffect(() => {
    const id = setTimeout(() => engine.reportRender(appId, true), 300);
    return () => clearTimeout(id);
  }, [appId]);
  return null;
}

function Blank() {
  const t = useTheme();
  return <View style={[styles.fill, { backgroundColor: t.colors.surface }]} />;
}

export default function MiniAppHost({ appId }: { appId: string }) {
  const [state, setState] = React.useState<State>({ kind: 'loading' });
  const [name, setName] = React.useState(appId);
  const generation = React.useRef(0);
  const current = React.useRef<State>(state);
  current.current = state;

  const load = React.useCallback(
    async (reason: 'open' | 'reload') => {
      const t0 = Date.now();
      try {
        const apps = await HatchRuntime.listApps();
        const entry = apps.find((a) => a.id === appId);
        if (entry?.manifest) {
          try {
            setName(JSON.parse(entry.manifest).name ?? appId);
          } catch {}
        }
        const code = await HatchRuntime.readBundle(appId);
        const app = evaluateBundle(appId, code);
        generation.current += 1;
        setState({ kind: 'ready', app, generation: generation.current });
        makeAppConsole(appId).write('info', [
          `[hatch] ${reason} (runtime ${RUNTIME_ID}): read+eval ${Date.now() - t0} ms (eval ${app.evalMs} ms, ${code.length} chars)`,
        ]);
      } catch (e) {
        const error = e instanceof Error ? e : new Error(String(e));
        makeAppConsole(appId).write('error', [`[hatch] ${reason} failed:`, error]);
        engine.reportRender(appId, false, String(error.stack || error).slice(0, 2000));
        // A broken bundle never replaces a working one (SPEC 6.2).
        if (reason === 'reload' && current.current.kind === 'ready') return;
        setState({ kind: 'error', error });
      }
    },
    [appId]
  );

  React.useEffect(() => {
    engine.appOpened(appId);
    return () => engine.appClosed(appId);
  }, [appId]);

  React.useEffect(() => {
    load('open');
    HatchRuntime.watchBundle(appId);
    const subs = [
      HatchRuntime.addListener('onBundleChanged', (e) => e.appId === appId && load('reload')),
      HatchRuntime.addListener('onReloadRequest', (e) => e.appId === appId && load('reload')),
    ];
    const offReload = on('app:reload', (id: string) => id === appId && load('reload'));
    const offCrash = registerSurface(appId, (error) => setState({ kind: 'error', error }));
    return () => {
      releaseApp(appId); // close the app's sockets and BLE connections
      HatchRuntime.unwatchBundle(appId);
      subs.forEach((s) => s.remove());
      offReload();
      offCrash();
    };
  }, [appId, load]);

  let body: React.ReactNode;
  if (state.kind === 'loading') body = <Blank />;
  else if (state.kind === 'error') body = <CrashScreen appId={appId} name={name} onRetry={() => load('reload')} />;
  else {
    const C = state.app.Component;
    body = (
      <AppErrorBoundary key={state.generation} appId={appId} name={name} onRetry={() => load('reload')}>
        <C />
        <RenderedOk appId={appId} />
      </AppErrorBoundary>
    );
  }

  return (
    <GestureHandlerRootView style={styles.fill}>
      <SafeAreaProvider>
        <ThemeProvider>
          <HatchAppProvider appId={appId}>
            <View style={styles.fill}>{body}</View>
          </HatchAppProvider>
          {/* Host-rendered, outside the mini-app's tree (SPEC 4.0). */}
          <HatchBar appId={appId} />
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
