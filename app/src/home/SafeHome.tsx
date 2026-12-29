// The fallback home (SPEC 3.3): compiled into the APK, so it cannot be edited
// and cannot break. A plain A-Z grid of every Android app and mini-app over
// the wallpaper, plus the safe-mode banner (DESIGN 6): filled "Undo last
// change", tonal "Fix it", text "Reset home" and "Rescue" (the rescue screen,
// SPEC 3.3). Nothing here reads layout.json.
import React from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AppIcon,
  Button,
  Card,
  Dialog,
  Text,
  launchItem,
  tokens,
  useHatchBarInset,
  useInstalledApps,
  useTheme,
  type LauncherItem,
} from '@hatch/kit';
import { Modal } from '../../../packages/kit/src/modal';
import HatchRuntime from '../../../modules/hatch-runtime';
import { S } from '../strings';
import type { SafeActions } from './HomeHost';

export type SafeReason = 'load' | 'render' | 'crashes' | 'noAccess';

export function useMiniApps(enabled: boolean): LauncherItem[] {
  const [items, setItems] = React.useState<LauncherItem[]>([]);
  React.useEffect(() => {
    if (!enabled) return;
    let live = true;
    HatchRuntime.listApps().then(
      (apps) => {
        if (!live) return;
        setItems(
          apps
            .filter((a) => a.id !== 'home' && a.hasBundle)
            .map((a) => {
              let m: { name?: string; color?: string } = {};
              try {
                m = a.manifest ? JSON.parse(a.manifest) : {};
              } catch {}
              return { type: 'mini', key: `mini:${a.id}`, id: a.id, label: m.name ?? a.id, color: m.color ?? null } as LauncherItem;
            })
        );
      },
      () => {}
    );
    return () => {
      live = false;
    };
  }, [enabled]);
  return items;
}

export default function SafeHome({ reason, error, actions, hasAccess }: { reason: SafeReason; error: string | null; actions: SafeActions; hasAccess: boolean }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const bottom = useHatchBarInset();
  const apps = useInstalledApps();
  const minis = useMiniApps(hasAccess);
  const [confirmReset, setConfirmReset] = React.useState(false);

  const items = React.useMemo(() => {
    const android: LauncherItem[] = (apps ?? []).map((a) => ({ type: 'app', key: a.key, package: a.package, activity: a.activity, user: a.user, label: a.label, suspended: a.suspended, work: a.work }));
    return [...minis, ...android].sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
  }, [apps, minis]);

  const header =
    reason === 'noAccess' ? (
      <Card style={{ marginHorizontal: t.space.lg, marginBottom: t.space.lg }}>
        <Text variant="title">{S.filesTitle}</Text>
        <Text color="onSurfaceVariant">{S.filesBody}</Text>
        <Button title={S.filesButton} onPress={() => HatchRuntime.requestAllFilesAccess()} style={{ alignSelf: 'flex-start', marginTop: t.space.sm }} />
      </Card>
    ) : (
      <Card style={{ marginHorizontal: t.space.lg, marginBottom: t.space.lg }}>
        <Text variant="title">{S.safeTitle}</Text>
        <Text color="onSurfaceVariant">{S.safeBody}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm, marginTop: t.space.md }}>
          {actions.undoTo ? <Button title={S.safeUndo} variant="filled" disabled={actions.busy} onPress={actions.undo} /> : null}
          <Button title={S.safeFix} variant={actions.undoTo ? 'tonal' : 'filled'} disabled={actions.busy} onPress={() => actions.fix(error)} />
        </View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm, marginLeft: -t.space.md }}>
          <Button title={S.safeReset} variant="text" disabled={actions.busy} onPress={() => setConfirmReset(true)} />
          <Button title={S.safeRescue} variant="text" onPress={actions.rescue} />
        </View>
      </Card>
    );

  return (
    <View style={[styles.fill, { paddingTop: insets.top + t.space.lg }]}>
      <FlatList
        data={items}
        keyExtractor={(x) => x.key}
        numColumns={tokens.home.columns}
        ListHeaderComponent={header}
        renderItem={({ item }) => (
          <View style={{ flex: 1 / tokens.home.columns, alignItems: 'center', paddingVertical: t.space.sm }}>
            <AppIcon item={item} onPress={(rect) => launchItem(item, rect)} />
          </View>
        )}
        contentContainerStyle={{ paddingBottom: bottom + t.space.xl }}
      />
      <Dialog
        visible={confirmReset}
        title={S.safeResetTitle}
        body={S.safeResetBody}
        confirm={{
          label: S.safeResetYes,
          onPress: () => {
            setConfirmReset(false);
            actions.reset();
          },
        }}
        cancel={{ label: S.safeResetNo, onPress: () => setConfirmReset(false) }}
        onDismiss={() => setConfirmReset(false)}
      />
    </View>
  );
}

/** The manual escape (hold the Hatch bar 3 s): the same three choices, over any home screen. */
export function SafeMenu({ open, onClose, actions }: { open: boolean; onClose: () => void; actions: SafeActions }) {
  const t = useTheme();
  const [confirmReset, setConfirmReset] = React.useState(false);
  return (
    <>
      <Modal visible={open} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
        <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.scrim, opacity: 0.32 }]} onPress={onClose} accessibilityLabel={S.safeMenuClose} />
        <View style={styles.center} pointerEvents="box-none">
          <View style={{ width: '86%', maxWidth: 400, borderRadius: t.radius.lg, backgroundColor: t.colors.surfaceContainerHigh, padding: t.space.xl, gap: t.space.md }}>
            <Text variant="title">{S.safeMenuTitle}</Text>
            {actions.undoTo ? (
              <Button
                title={S.safeUndo}
                variant="filled"
                disabled={actions.busy}
                onPress={() => {
                  onClose();
                  actions.undo();
                }}
              />
            ) : null}
            <Button
              title={S.safeFix}
              variant={actions.undoTo ? 'tonal' : 'filled'}
              disabled={actions.busy}
              onPress={() => {
                onClose();
                actions.fix(null);
              }}
            />
            <Button title={S.safeReset} variant="tonal" disabled={actions.busy} onPress={() => setConfirmReset(true)} />
            <Button
              title={S.safeRescue}
              variant="text"
              onPress={() => {
                onClose();
                actions.rescue();
              }}
            />
            <Button title={S.safeMenuClose} variant="text" onPress={onClose} />
          </View>
        </View>
      </Modal>
      <Dialog
        visible={confirmReset}
        title={S.safeResetTitle}
        body={S.safeResetBody}
        confirm={{
          label: S.safeResetYes,
          onPress: () => {
            setConfirmReset(false);
            onClose();
            actions.reset();
          },
        }}
        cancel={{ label: S.safeResetNo, onPress: () => setConfirmReset(false) }}
        onDismiss={() => setConfirmReset(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
