// Getting fixed (owner 2026-12-07, SPEC 3.3): the screen shown instead of a
// home screen or mini-app that a Hatch update broke, while Claude fixes it
// (hatchd/src/afterUpdate.mjs). Compiled into the APK like SafeHome and the
// rescue, with a fixed look: ThemeProvider `fixed` (kit default tokens and
// Hatch's seed), and it reads nothing from apps/home, ui.json or theme.json,
// so no edit to home can restyle or break it.
//
// Fixing: a title, one line, the fix turn's live status line. Home adds
// Rescue, "Use the shipped home for now" and a plain list of apps (Open an
// app), so the phone stays usable; a mini-app adds Close. When the fix lands
// the host reloads the app by itself (its bundle changed).
// Failed, signed out or out of usage: says so plainly, with Try again, Go back
// to before the update (when that version exists and still builds) and Rescue.
import React from 'react';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Text, ThemeProvider, launchItem, useHatchBarInset, useInstalledApps, useTheme, type LauncherItem } from '@hatch/kit';
import * as engine from '../engine/client';
import type { UpdateFixItem } from '../engine/client';
import * as rescue from '../rescue/actions';
import { useMiniApps } from '../home/SafeHome';
import { S } from '../strings';
import ScreenStatusBar from '../ui/ScreenStatusBar';

/** States that show this screen instead of the broken app. */
export const FIXING_STATES = new Set<UpdateFixItem['state']>(['checking', 'fixing', 'failed', 'needs']);

/** True when the host should show Getting fixed for this item. */
export function showsFixing(item: UpdateFixItem | null): item is UpdateFixItem {
  return !!item && FIXING_STATES.has(item.state);
}

type Props = {
  item: UpdateFixItem;
  /** home: the home screen (Open an app, Use the shipped home); app: a mini-app (Close). */
  target: 'home' | 'app';
  name: string;
  /** App: close its window. */
  onClose?: () => void;
  /** Home: the rescue's reset is done; load home again. */
  onShippedHome?: () => void;
};

export default function GettingFixed(props: Props) {
  return (
    <ThemeProvider fixed>
      <Screen {...props} />
    </ThemeProvider>
  );
}

function timeOf(ms: number | null) {
  if (!ms) return null;
  const d = new Date(ms);
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function Screen({ item, target, name, onClose, onShippedHome }: Props) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const bottom = useHatchBarInset();
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  const home = target === 'home';
  // At Claude's limit a new try cannot work yet: going back is what helps now.
  const wait = item.why === 'limit' && item.canGoBack;
  const working = item.state === 'checking' || item.state === 'fixing';

  let title: string;
  let body: string;
  if (working) {
    title = home ? S.fixingHomeTitle : S.fixingAppTitle(name);
    body = home ? S.fixingHomeBody : S.fixingAppBody(name);
  } else {
    title = home ? S.fixingHomeStuckTitle : S.fixingAppStuckTitle(name);
    body =
      item.why === 'login'
        ? S.fixingSignInBody
        : item.why === 'limit'
          ? S.fixingLimitBody(timeOf(item.resetsAt))
          : item.why === 'interrupted'
            ? S.fixingInterruptedBody
            : S.fixingFailedBody;
  }

  const tryAgain = () => {
    setNote(null);
    engine.retryUpdateFix(item.appId);
  };
  const goBack = async () => {
    setBusy(true);
    setNote(null);
    const ok = await engine.undoUpdate(item.appId);
    setBusy(false);
    if (!ok) setNote(S.fixingGoBackFailed);
  };
  const shippedHome = async () => {
    setBusy(true);
    setNote(null);
    // The fix would hold home's queue: stop it first, then the reset runs at once.
    if (item.state === 'fixing' && item.requestId) engine.cancel(item.requestId);
    const r = await rescue.resetHome().catch(() => null);
    setBusy(false);
    if (r?.ok) onShippedHome?.();
    else setNote(S.fixingGoBackFailed);
  };

  const header = (
    <View style={{ gap: t.space.lg, paddingBottom: t.space.lg }}>
      <View style={{ gap: t.space.sm }}>
        <Text variant="headline" accessibilityRole="header">
          {title}
        </Text>
        <Text color="onSurfaceVariant">{body}</Text>
      </View>
      {working ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md, padding: t.space.lg, borderRadius: t.radius.md, backgroundColor: t.colors.surfaceContainerHigh }}>
          <ActivityIndicator color={t.colors.primary} />
          <Text style={{ flex: 1 }} numberOfLines={2} accessibilityLiveRegion="polite">
            {item.status || S.fixingStatusStart}
          </Text>
        </View>
      ) : null}
      {note ? (
        <Text color="error" accessibilityLiveRegion="polite">
          {note}
        </Text>
      ) : null}
      <View style={{ gap: t.space.sm }}>
        {!working && item.why === 'login' ? <Button title={S.fixingSignIn} variant="filled" disabled={busy} onPress={() => engine.startLogin()} style={{ alignSelf: 'stretch' }} /> : null}
        {!working && wait ? <Button title={S.fixingGoBack} variant="filled" disabled={busy} onPress={goBack} style={{ alignSelf: 'stretch' }} /> : null}
        {!working ? <Button title={S.fixingTryAgain} variant={item.why === 'login' || wait ? 'tonal' : 'filled'} disabled={busy} onPress={tryAgain} style={{ alignSelf: 'stretch' }} /> : null}
        {!working && !wait && item.canGoBack ? <Button title={S.fixingGoBack} variant="tonal" disabled={busy} onPress={goBack} style={{ alignSelf: 'stretch' }} /> : null}
        {home ? <Button title={S.fixingShippedHome} variant="tonal" disabled={busy} onPress={shippedHome} style={{ alignSelf: 'stretch' }} /> : null}
        <Button title={S.fixingRescue} variant="text" onPress={() => rescue.openRescue()} style={{ alignSelf: 'stretch' }} />
        {!home && onClose ? <Button title={S.fixingClose} variant="text" onPress={onClose} style={{ alignSelf: 'stretch' }} /> : null}
      </View>
      {home ? (
        <Text variant="title" style={{ marginTop: t.space.md }}>
          {S.fixingOpenApp}
        </Text>
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.surface }}>
      <ScreenStatusBar />
      {home ? (
        <AppList header={header} top={insets.top + t.space.xl} bottom={bottom + t.space.xl} />
      ) : (
        <View style={{ flex: 1, justifyContent: 'center', paddingHorizontal: t.space.xl, paddingTop: insets.top, paddingBottom: bottom }}>{header}</View>
      )}
    </View>
  );
}

/** Every Android app and mini-app, A to Z, as plain rows: the phone stays usable while home is fixed. */
function AppList({ header, top, bottom }: { header: React.ReactElement; top: number; bottom: number }) {
  const t = useTheme();
  const android = useInstalledApps();
  const minis = useMiniApps(true);
  const items = React.useMemo(() => {
    const a: LauncherItem[] = (android ?? []).map((x) => ({ type: 'app', key: x.key, package: x.package, activity: x.activity, user: x.user, label: x.label, suspended: x.suspended, work: x.work }));
    return [...minis, ...a].sort((x, y) => x.label.localeCompare(y.label, undefined, { sensitivity: 'base' }));
  }, [android, minis]);
  return (
    <FlatList
      data={items}
      keyExtractor={(x) => x.key}
      ListHeaderComponent={header}
      contentContainerStyle={{ paddingTop: top, paddingBottom: bottom, paddingHorizontal: t.space.xl }}
      renderItem={({ item }) => (
        <Pressable
          onPress={() => launchItem(item)}
          accessibilityRole="button"
          style={({ pressed }) => ({ minHeight: 48, justifyContent: 'center', paddingVertical: t.space.md, paddingHorizontal: t.space.sm, marginHorizontal: -t.space.sm, borderRadius: t.radius.sm, backgroundColor: pressed ? t.colors.surfaceContainerHigh : 'transparent' })}
        >
          <Text>{item.label}</Text>
        </Pressable>
      )}
    />
  );
}
