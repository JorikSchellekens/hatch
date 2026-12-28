// MainActivity (the Hatch icon). First run: say what you want (onboarding/FirstRun.tsx).
// Hatch's own screens somebody asked for: What Hatch may do, Sign in with Claude. Engine setup
// on the Termux path. Otherwise it hands over to the home screen (HomeActivity), so
// there is one landing page, whether or not Hatch is the default home app
// (owner, 2026-12-06: "why are there two?"). The A1 grid below is only a
// fallback for builds without showHome or when the hand-over fails.
import React from 'react';
import * as Application from 'expo-application';
import { Alert, AppState, FlatList, Image, PixelRatio, Pressable, StyleSheet, View } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Card, Text, tokens, toneOf, useHatchBarInset, useTheme } from '@hatch/kit';
import HatchRuntime from '../../modules/hatch-runtime';
import HatchLauncher from '../../modules/hatch-launcher';
import { S } from './strings';
import HatchBar from './bar/HatchBar';
import EngineSetup, { useEngineStage } from './engine/EngineSetup';
import * as engine from './engine/client';
import { HatchGrants, HatchShare } from '../../modules/hatch-runtime/sharing';
import FirstRun from './onboarding/FirstRun';
import HomeCards from './onboarding/HomeCards';
import SetupScreen from './onboarding/SetupScreen';
import { isFirstRun, ownAppCount } from './onboarding/flow';
import { isOnboarded, requestSetup, setOnboarded, setupRequested } from './onboarding/store';

type Tile = { id: string; name: string; color: string; ready: boolean; icon: string | null };

/** The generated icon (same as Recents, DESIGN 8), or null to draw a letter. */
function iconUri(id: string): string | null {
  try {
    return HatchRuntime.appIcon(id, Math.round(PixelRatio.getPixelSizeForLayoutSize(tokens.home.iconSize)));
  } catch {
    return null;
  }
}

/**
 * The A1 grid's long-press menu: Share (a link) and Share as file (SPEC 6.5),
 * and Permissions (what the app may use; SPEC 13). Strings: home.menu.share,
 * home.menu.shareFile, home.menu.permissions. Permissions is
 * here too because home's own menu only updates after "Reset home".
 */
function shareMenu(tile: Tile) {
  const permissions = { text: 'Permissions', onPress: () => void HatchGrants.manage(tile.id).catch(() => false) };
  if (!tile.ready) {
    Alert.alert(tile.name, undefined, [permissions], { cancelable: true });
    return;
  }
  Alert.alert(tile.name, undefined, [
    { text: 'Share', onPress: () => void HatchShare.shareLink(tile.id).catch(() => 'failed') },
    { text: 'Share as file', onPress: () => void HatchShare.shareFile(tile.id).catch(() => {}) },
    permissions,
  ], { cancelable: true });
}

/** A backup was just put back (SPEC 13): this person knows Hatch, and their home is there. */
function cameBack(): boolean {
  try {
    return requireOptionalNativeModule<{ status(): { restored: string | null } }>('HatchBackup')?.status().restored === 'done';
  } catch {
    return false;
  }
}

/** The owner's own apps (not the shipped ones); null when Hatch cannot read its folder yet. */
async function countOwnApps(): Promise<number | null> {
  try {
    if (!HatchRuntime.hasAllFilesAccess()) return null;
    const apps = await HatchRuntime.listApps();
    return ownAppCount(apps.map((a) => a.id));
  } catch {
    return null;
  }
}

async function loadTiles(): Promise<Tile[]> {
  await HatchRuntime.installDefaults();
  const apps = await HatchRuntime.listApps();
  // `home` is the home screen itself (HOME activity), not an app to open here.
  return apps.filter((a) => a.id !== 'home').map((a) => {
    let m: { name?: string; color?: string } = {};
    try {
      m = a.manifest ? JSON.parse(a.manifest) : {};
    } catch {}
    return { id: a.id, name: m.name ?? a.id, color: m.color ?? tokens.seed, ready: a.hasBundle, icon: iconUri(a.id) };
  });
}

function AppTile({ tile }: { tile: Tile }) {
  const t = useTheme();
  const bg = toneOf(tile.color, t.dark ? tokens.icon.darkBgTone : tokens.icon.lightBgTone);
  const fg = toneOf(tile.color, t.dark ? tokens.icon.darkFgTone : tokens.icon.lightFgTone);
  const size = tokens.home.iconSize;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tile.name}
      onPress={() => HatchRuntime.openApp(tile.id, tile.name, tile.color)}
      onLongPress={() => shareMenu(tile)}
      style={({ pressed }) => [styles.tile, { transform: [{ scale: pressed ? 0.96 : 1 }], opacity: tile.ready ? 1 : 0.5 }]}
    >
      {tile.icon ? (
        <Image source={{ uri: tile.icon }} style={{ width: size, height: size }} />
      ) : (
        <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: fg, fontSize: size * tokens.icon.letterScale * 1.4, fontWeight: tokens.icon.letterWeight }}>
            {tile.name.trim().charAt(0).toUpperCase()}
          </Text>
        </View>
      )}
      <Text variant="small" numberOfLines={1} style={{ marginTop: tokens.home.labelGap, textAlign: 'center' }}>
        {tile.name}
      </Text>
    </Pressable>
  );
}

export default function Grid() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [access, setAccess] = React.useState(HatchRuntime.hasAllFilesAccess());
  const [tiles, setTiles] = React.useState<Tile[] | null>(null);
  const barInset = useHatchBarInset();
  const { stage } = useEngineStage();
  const [setupOpen, setSetupOpen] = React.useState(false);
  const [setupSkipped, setSetupSkipped] = React.useState(false);
  // First run or not (onboarding/flow.ts isFirstRun); null: the apps are being counted.
  const [first, setFirst] = React.useState<boolean | null>(() => {
    if (!isOnboarded() && cameBack()) setOnboarded();
    return isOnboarded() ? false : null;
  });
  React.useEffect(() => {
    if (first !== null) return;
    let live = true;
    void countOwnApps().then((ownApps) => {
      if (!live) return;
      const run = isFirstRun({ onboarded: isOnboarded(), ownApps });
      // Apps of their own but no flag: Hatch was here before. Straight home.
      if (!run) setOnboarded();
      setFirst(run);
    });
    return () => {
      live = false;
    };
  }, [first]);
  // "What Hatch may do", asked for in another window (onboarding/open.ts), and its Sign in. The request is
  // used up once it is on screen: leaving with Home does not bring it back next time.
  const [open, setOpen] = React.useState<'setup' | 'signin' | null>(() => (setupRequested() ? 'setup' : null));
  React.useEffect(() => {
    if (open === 'setup') requestSetup(false);
  }, [open]);
  React.useEffect(() => {
    const sub = AppState.addEventListener('change', (a) => {
      if (a === 'active' && setupRequested()) setOpen('setup');
    });
    return () => sub.remove();
  }, []);
  // A link that opened Hatch before it was set up: it opens over home.
  const link = React.useRef<string | null>(null);
  const goHome = React.useCallback(() => {
    setOpen(null);
    setFirst(false);
    setSetupSkipped(true);
    setHandOver(HatchLauncher?.showHome ? 'trying' : 'failed');
  }, []);

  const refresh = React.useCallback(async () => {
    const ok = HatchRuntime.hasAllFilesAccess();
    setAccess(ok);
    if (ok) setTiles(await loadTiles());
  }, []);

  React.useEffect(() => {
    refresh();
    HatchRuntime.installEngineFiles().catch(() => {});
    engine.connect();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    // An app arrived from a link or a .hatch file.
    const received = HatchShare.addListener('onAppsChanged', () => refresh());
    // New apps, changed names or icons, undo: redraw the grid.
    const off = engine.onMessage((m) => {
      if (m.type === 'appCreated' || m.type === 'appReady' || m.type === 'done' || m.type === 'restored' || m.type === 'appRemoved' || (m.type === 'error' && m.removed)) refresh();
    });
    return () => {
      sub.remove();
      received.remove();
      off();
    };
  }, [refresh]);

  // Engine not set up yet: show setup first (once per launch; the bar offers it again).
  const needsSetup = access && stage !== 'ready' && stage !== 'starting' && !setupSkipped;
  const setupShown = access && (setupOpen || (needsSetup && (stage === 'getTermux' || stage === 'swap' || stage === 'paste' || stage === 'permission' || stage === 'v2failed')));
  const signInShown = access && needsSetup && stage === 'signIn';
  // One landing page: the home screen. 'trying' draws a plain surface, never a second app list.
  const [handOver, setHandOver] = React.useState<'trying' | 'failed'>(() => (HatchLauncher?.showHome ? 'trying' : 'failed'));
  const wantHome = first === false && !open && access && !setupShown && !signInShown && handOver === 'trying';
  React.useEffect(() => {
    if (!wantHome) return;
    let live = true;
    (HatchLauncher?.showHome?.() ?? Promise.resolve(false)).then(
      (ok) => {
        if (link.current) HatchRuntime.startIntent({ action: 'android.intent.action.VIEW', data: link.current, package: Application.applicationId ?? 'dev.hatch' });
        link.current = null;
        if (live && !ok) setHandOver('failed');
      },
      () => live && setHandOver('failed')
    );
    return () => {
      live = false;
    };
  }, [wantHome]);
  // Deciding (only on a phone without the onboarded flag): a plain surface for a moment.
  if (first === null) return <View style={[styles.fill, { backgroundColor: t.colors.surface }]} />;
  // First run (SPEC 5). It asks for files access itself.
  if (first)
    return (
      <FirstRun
        onFinish={(to) => {
          link.current = to;
          goHome();
          refresh();
        }}
      />
    );
  if (open === 'setup') return <SetupScreen onClose={goHome} onSignIn={() => setOpen('signin')} />;
  if (open === 'signin' || signInShown) return <FirstRun signInOnly onFinish={goHome} />;
  // v2 downloading or preparing (v2working) is not shown here: the bar says the engine is waking.
  if (setupShown) {
    return (
      <EngineSetup
        onDone={() => {
          setSetupOpen(false);
          setSetupSkipped(true);
        }}
        onSkip={() => {
          setSetupOpen(false);
          setSetupSkipped(true);
        }}
      />
    );
  }

  if (wantHome) return <View style={[styles.fill, { backgroundColor: t.colors.surface }]} />;

  return (
    <View style={[styles.fill, { backgroundColor: t.colors.surface, paddingTop: insets.top + t.space.xl }]}>
      <View style={{ paddingHorizontal: t.space.lg, gap: t.space.xs, marginBottom: t.space.xl }}>
        <Text variant="headline">{S.homeTitle}</Text>
        <Text color="onSurfaceVariant">{S.homeBody}</Text>
      </View>
      {!access ? (
        <Card style={{ marginHorizontal: t.space.lg }}>
          <Text variant="title">{S.filesTitle}</Text>
          <Text color="onSurfaceVariant">{S.filesBody}</Text>
          <Button title={S.filesButton} onPress={() => HatchRuntime.requestAllFilesAccess()} style={{ alignSelf: 'flex-start', marginTop: t.space.sm }} />
        </Card>
      ) : (
        <FlatList
          data={tiles ?? []}
          keyExtractor={(x) => x.id}
          numColumns={tokens.home.columns}
          renderItem={({ item }) => <AppTile tile={item} />}
          contentContainerStyle={{ paddingHorizontal: t.space.sm, paddingBottom: barInset + t.space.xl, rowGap: t.space.lg }}
          ListEmptyComponent={tiles ? <Text color="onSurfaceVariant" style={{ padding: t.space.lg }}>{S.emptyApps}</Text> : undefined}
        />
      )}
      <HomeCards />
      {access ? <HatchBar appId={null} onOpenSetup={() => setSetupOpen(true)} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  tile: { flex: 1 / tokens.home.columns, alignItems: 'center', paddingHorizontal: tokens.home.cellPaddingX },
});
