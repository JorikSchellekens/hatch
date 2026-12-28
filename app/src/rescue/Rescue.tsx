// The rescue screen (SPEC 3.3, the protected core): the way out when home goes
// wrong (blank, bar hidden or invisible, crash loop, wrong layout). Compiled
// into the APK and run in the app's shared React instance (RescueActivity), so
// nothing Claude can change reaches it: it reads nothing from apps/home,
// ui.json or theme.json, and always looks the same (ThemeProvider fixed: the
// kit's default tokens and Hatch's own seed). Reached from the Quick Settings
// tile "Hatch rescue", the silent 3 s hold on the home bar, and Rescue in safe
// mode. Each option says what it keeps; no confirm dialogs, Undo covers them.
import React from 'react';
import { AppState, BackHandler, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Text, ThemeProvider, useTheme } from '@hatch/kit';
import HatchLauncher from '../../../modules/hatch-launcher';
import HatchUpdate from '../../../modules/hatch-engine/update';
import { S } from '../strings';
import * as rescue from './actions';
import { updateRow, type UpdateStatus } from './update';
import { openSetup } from '../onboarding/open';
import { O } from '../onboarding/strings';
import ScreenStatusBar from '../ui/ScreenStatusBar';

type Status = { text: string; error?: boolean; undoLook?: string | null } | null;

function close() {
  try {
    if (HatchLauncher?.closeRescue) return HatchLauncher.closeRescue();
  } catch {}
  BackHandler.exitApp();
}

/** One way out: what it does and what it keeps, in one thing to tap. */
function Option({ title, line, onPress, disabled, main }: { title: string; line: string; onPress: () => void; disabled?: boolean; main?: boolean }) {
  const t = useTheme();
  const on = main && !disabled;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      android_ripple={{ color: t.colors.surfaceContainerHighest }}
      style={{ borderRadius: t.radius.md, overflow: 'hidden', padding: t.space.lg, gap: 2, backgroundColor: on ? t.colors.primaryContainer : t.colors.surfaceContainerHigh }}
    >
      <Text variant="title" style={{ color: on ? t.colors.onPrimaryContainer : disabled ? t.colors.onSurfaceVariant : t.colors.onSurface }}>
        {title}
      </Text>
      <Text style={{ color: on ? t.colors.onPrimaryContainer : t.colors.onSurfaceVariant }}>{line}</Text>
    </Pressable>
  );
}

function readUpdate(): UpdateStatus | null {
  try {
    return HatchUpdate?.status() ?? null;
  } catch {
    return null;
  }
}

/** Hatch's version and its self-update (SPEC 10): one quiet row, Update now when there is one. */
function VersionRow({ status }: { status: UpdateStatus }) {
  const t = useTheme();
  const row = updateRow(status);
  const press = () => {
    try {
      if (row.action === 'update') HatchUpdate?.installNow();
      else if (row.action === 'check') HatchUpdate?.checkNow();
      else if (row.action === 'allow') HatchUpdate?.openAllowSettings();
    } catch {}
  };
  return (
    <View style={{ gap: 2, padding: t.space.lg }}>
      <Text variant="title">{row.title}</Text>
      <Text color="onSurfaceVariant" accessibilityLiveRegion="polite">
        {row.line}
      </Text>
      {row.actionLabel ? <Button title={row.actionLabel} variant="text" onPress={press} style={{ alignSelf: 'flex-start', marginLeft: -12 }} /> : null}
    </View>
  );
}

function RescueScreen() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [last, setLast] = React.useState<rescue.LastChange | null | 'looking' | 'unknown'>('looking');
  const [busy, setBusy] = React.useState(false);
  const [status, setStatus] = React.useState<Status>(null);
  const [tile, setTile] = React.useState<boolean>(() => HatchLauncher?.rescueTileAdded?.() ?? true);
  const [tileHint, setTileHint] = React.useState(false);
  const [update, setUpdate] = React.useState<UpdateStatus | null>(readUpdate);

  const refresh = React.useCallback(() => {
    rescue.lastHomeChange().then(setLast, () => setLast('unknown'));
    setTile(HatchLauncher?.rescueTileAdded?.() ?? true);
    setUpdate(readUpdate());
  }, []);

  React.useEffect(() => {
    refresh();
    // The activity is reused (singleTask): back in front means read things again.
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    const upd = HatchUpdate?.addListener('onStatus', setUpdate);
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => {
      sub.remove();
      back.remove();
      upd?.remove();
    };
  }, [refresh]);

  const run = React.useCallback(
    async (doing: string, job: () => Promise<Status>) => {
      setBusy(true);
      setStatus({ text: doing });
      try {
        setStatus(await job());
      } catch {
        setStatus({ text: S.rescueFailed, error: true });
      }
      setBusy(false);
      refresh();
    },
    [refresh]
  );

  const change = typeof last === 'object' ? last : null;
  const noUndo = last === 'unknown';
  const undo = () =>
    change &&
    run(S.rescueUndoing, async () => {
      const r = await rescue.undoHome(change.target);
      return r.ok ? { text: S.rescueUndone } : { text: S.rescueFailed, error: true };
    });
  const resetHome = () =>
    run(S.rescueResettingHome, async () => {
      const r = await rescue.resetHome();
      if (!r.ok) return { text: S.rescueFailed, error: true };
      return { text: r.native ? S.rescueHomeResetOffline : S.rescueHomeReset };
    });
  const resetLook = () =>
    run(S.rescueResettingLook, async () => {
      const r = await rescue.resetLook();
      if (!r.ok) return { text: S.rescueFailed, error: true };
      return { text: r.native ? S.rescueLookResetOffline : S.rescueLookReset, undoLook: r.undoable ? r.commit : null };
    });
  const undoLook = (commit: string) =>
    run(S.rescueUndoing, async () => {
      const r = await rescue.undoLook(commit);
      return r.ok ? null : { text: S.rescueFailed, error: true };
    });
  const addTile = async () => {
    const ok = (await HatchLauncher?.addRescueTile?.().catch(() => false)) ?? false;
    setTile(ok || (HatchLauncher?.rescueTileAdded?.() ?? false));
    if (!ok) setTileHint(true);
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.surface }}>
      <ScreenStatusBar />
      <ScrollView
        contentContainerStyle={{
          paddingTop: insets.top + t.space.xxl,
          paddingBottom: insets.bottom + t.space.xl,
          paddingHorizontal: t.space.xl,
          gap: t.space.sm,
        }}
      >
        <View style={{ gap: t.space.sm, paddingBottom: t.space.lg }}>
          <Text variant="headline" accessibilityRole="header">{S.rescueTitle}</Text>
          <Text color="onSurfaceVariant">{S.rescueBody}</Text>
        </View>

        {status ? (
          <View style={{ gap: t.space.sm, padding: t.space.lg, borderRadius: t.radius.md, backgroundColor: t.colors.surfaceContainerHigh }}>
            <Text color={status.error ? 'error' : 'onSurface'} accessibilityLiveRegion="polite">
              {status.text}
            </Text>
            {status.undoLook ? <Button title={S.rescueUndoLook} variant="text" disabled={busy} onPress={() => undoLook(status.undoLook!)} style={{ alignSelf: 'flex-start' }} /> : null}
          </View>
        ) : null}

        <Option title={S.rescueUndo} line={change ? S.rescueUndoKeeps(change.message) : last === 'looking' ? S.rescueUndoLooking : noUndo ? S.rescueUndoUnknown : S.rescueUndoNone} disabled={busy || !change} onPress={undo} main />
        <Option title={S.rescueResetHome} line={noUndo ? S.rescueResetHomeNoUndo : S.rescueResetHomeKeeps} disabled={busy} onPress={resetHome} />
        <Option title={S.rescueResetLook} line={noUndo ? S.rescueResetLookNoUndo : S.rescueResetLookKeeps} disabled={busy} onPress={resetLook} />
        <Option title={S.rescueAndroidHome} line={S.rescueAndroidHomeKeeps} disabled={busy} onPress={() => rescue.openAndroidHome()} />
        {!tile ? <Option title={S.rescueAddTile} line={tileHint ? S.rescueAddTileHint : S.rescueAddTileKeeps} onPress={addTile} /> : null}

        <Option
          title={O.setupTitle}
          line={O.setupLine}
          disabled={busy}
          onPress={() => {
            if (openSetup()) close();
          }}
        />

        {update ? <VersionRow status={update} /> : null}

        <Button title={S.rescueClose} variant="text" onPress={close} style={{ alignSelf: 'center' }} />
      </ScrollView>
    </View>
  );
}

/** "HatchRescue": RescueActivity's surface. */
export default function Rescue() {
  return (
    <SafeAreaProvider>
      <ThemeProvider fixed>
        <RescueScreen />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
