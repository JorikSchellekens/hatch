// Long-press menus (DESIGN 7): an M3 menu (level 3, radius md) next to the
// icon, app shortcuts on top and actions below.
//   Android app: Shortcuts, App info, Uninstall, Hide.
//   Mini-app: Change it, Send to nearby phone, Share as file, History, Delete.
// Plus the empty-space menu: Widgets, Wallpaper, Home settings.
import React from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import hatch, { type Shortcut } from 'hatch';
import { Button, Dialog, Divider, Icon, Text, useHaptics, useTheme, type LauncherItem, type Point } from '@hatch/kit';

const L = hatch.launcher;
type Rect = { x: number; y: number; width: number; height: number };

const T = {
  shortcuts: 'Shortcuts', // home.menu.shortcuts
  appInfo: 'App info', // home.menu.appInfo
  uninstall: 'Uninstall', // home.menu.uninstall
  hide: 'Hide', // home.menu.hide
  changeIt: 'Change it', // home.menu.changeIt
  send: 'Send to nearby phone', // home.menu.send
  history: 'History', // home.menu.history
  delete: 'Delete', // home.menu.delete
  from: (s: string) => `From ${s}`, // home.menu.from
  deleteTitle: (n: string) => `Delete ${n}?`, // home.delete.title
  deleteBody: "It's removed from this phone.", // home.delete.body
  deleteYes: 'Delete', // home.delete.yes
  deleteNo: 'Keep', // home.delete.no
  historyTitle: 'What you asked for', // history.title
  historyEmpty: 'No changes yet. Everything you ask for shows up here, and you can go back to any of it.', // history.empty
  goBack: 'Go back to here', // sheet.goBack
  close: 'Close', // safe.menu.close
  widgets: 'Widgets', // home.edit.widgets
  wallpaper: 'Wallpaper', // home.edit.wallpaper
  settings: 'Home settings', // home.edit.settings
  addToHome: 'Add to home screen', // PLACEHOLDER
  remove: 'Remove', // PLACEHOLDER
  moveOut: 'Move to home screen', // PLACEHOLDER
  resize: 'Resize', // PLACEHOLDER
  widgetSettings: 'Widget settings', // PLACEHOLDER
  shareFile: 'Share as file', // home.menu.shareFile
};

export type MenuTarget =
  | { kind: 'item'; item: LauncherItem; key: string; rect: Rect; onHome: boolean; inFolder?: string; from?: string | null }
  | { kind: 'widget'; widgetId: number; key: string; rect: Rect }
  | { kind: 'folder'; key: string; name: string; rect: Rect };

type Row = { icon: string; label: string; onPress: () => void; disabled?: boolean; image?: string | null };

/** The floating menu card, kept on screen next to `rect`. */
function MenuCard({ rect, onClose, children }: { rect: Rect | null; onClose: () => void; children: React.ReactNode }) {
  const t = useTheme();
  const { width, height } = useWindowDimensions();
  const [size, setSize] = React.useState({ w: 260, h: 0 });
  if (!rect) return null;
  const left = Math.max(t.space.sm, Math.min(width - size.w - t.space.sm, rect.x + rect.width / 2 - size.w / 2));
  const below = rect.y + rect.height + t.space.xs;
  const top = below + size.h > height - 96 ? Math.max(t.space.xl, rect.y - size.h - t.space.xs) : below;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={T.close} />
      <View
        onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        style={{
          position: 'absolute',
          left,
          top,
          width: 260,
          maxHeight: height * 0.7,
          borderRadius: t.radius.md,
          backgroundColor: t.colors.surfaceContainer,
          paddingVertical: t.space.sm,
          elevation: 6,
          opacity: size.h ? 1 : 0,
        }}
      >
        <ScrollView>{children}</ScrollView>
      </View>
    </Modal>
  );
}

function MenuRow({ row }: { row: Row }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={row.onPress}
      disabled={row.disabled}
      accessibilityRole="menuitem"
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: t.space.md,
        minHeight: 48,
        paddingHorizontal: t.space.lg,
        backgroundColor: pressed ? t.colors.surfaceContainerHighest : 'transparent',
        opacity: row.disabled ? 0.5 : 1,
      })}
    >
      {row.image ? <Image source={{ uri: row.image }} style={{ width: 24, height: 24 }} /> : <Icon name={row.icon} size={22} color="onSurfaceVariant" />}
      <Text style={{ flexShrink: 1 }} numberOfLines={2}>
        {row.label}
      </Text>
    </Pressable>
  );
}

export function ItemMenu(props: {
  target: MenuTarget | null;
  onClose: () => void;
  onHide: (key: string, label: string) => void;
  onAddToHome: (item: LauncherItem) => void;
  onRemoveFromHome: (key: string) => void;
  onMoveOutOfFolder: (folderId: string, key: string) => void;
  onResizeWidget: (id: number) => void;
  onRemoveWidget: (id: number) => void;
  onDeleted: (id: string) => void;
  onToast: (msg: string) => void;
}) {
  const { target, onClose } = props;
  const h = useHaptics();
  const [shortcuts, setShortcuts] = React.useState<Shortcut[]>([]);
  const [confirmDelete, setConfirmDelete] = React.useState<{ id: string; name: string } | null>(null);
  const [history, setHistory] = React.useState<{ id: string; name: string } | null>(null);

  const item = target?.kind === 'item' ? target.item : null;
  React.useEffect(() => {
    setShortcuts([]);
    if (!item || item.type !== 'app') return;
    let live = true;
    L.apps.shortcuts(item.package, { user: item.user, size: 24 }).then(
      (s) => live && setShortcuts(s.slice(0, 5)),
      () => {}
    );
    return () => {
      live = false;
    };
  }, [item?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = (fn?: () => void) => () => {
    onClose();
    fn?.();
  };

  const rows: Row[] = [];
  const top: Row[] = [];
  if (target?.kind === 'item' && item) {
    if (item.type === 'app') {
      for (const s of shortcuts)
        top.push({
          icon: 'arrow-top-right',
          image: s.icon,
          label: s.shortLabel ?? s.longLabel ?? '',
          onPress: close(() => L.apps.launchShortcut(s.package, s.id, { user: s.user, rect: target.rect })),
        });
      rows.push({ icon: 'information-outline', label: T.appInfo, onPress: close(() => L.apps.info(item.package, { activity: item.activity, user: item.user, rect: target.rect })) });
      rows.push({ icon: 'delete-outline', label: T.uninstall, onPress: close(() => L.apps.uninstall(item.package, item.user)) });
      rows.push({ icon: 'eye-off-outline', label: T.hide, onPress: close(() => props.onHide(item.key, item.label)) });
    } else if (item.type === 'mini') {
      // Received from another phone: who sent it (no action).
      if (target.from) top.push({ icon: 'account-arrow-left-outline', label: T.from(target.from), onPress: () => {}, disabled: true });
      rows.push({ icon: 'creation', label: T.changeIt, onPress: close(() => L.miniApps.changeIt(item.id)) });
      // Hatch's own send sheet shows looking, sending, sent and failed (COPY "send.*").
      rows.push({ icon: 'cellphone-wireless', label: T.send, onPress: close(() => void hatch.share.sendNearby(item.id).catch(() => 'failed')) });
      rows.push({ icon: 'share-variant-outline', label: T.shareFile, onPress: close(() => void hatch.share.shareFile(item.id).catch(() => {})) });
      rows.push({ icon: 'history', label: T.history, onPress: close(() => setHistory({ id: item.id, name: item.label })) });
      rows.push({ icon: 'delete-outline', label: T.delete, onPress: close(() => setConfirmDelete({ id: item.id, name: item.label })) });
    } else {
      rows.push({ icon: 'information-outline', label: T.appInfo, onPress: close(() => L.apps.info(item.package, { user: item.user })) });
    }
    if (target.inFolder) rows.push({ icon: 'folder-move-outline', label: T.moveOut, onPress: close(() => props.onMoveOutOfFolder(target.inFolder!, target.key)) });
    else if (target.onHome) rows.push({ icon: 'close', label: T.remove, onPress: close(() => props.onRemoveFromHome(target.key)) });
    else rows.push({ icon: 'plus', label: T.addToHome, onPress: close(() => props.onAddToHome(item)) });
  } else if (target?.kind === 'widget') {
    const info = L.widgets.info(target.widgetId);
    if (!info || info.resizeHorizontal || info.resizeVertical) rows.push({ icon: 'resize', label: T.resize, onPress: close(() => props.onResizeWidget(target.widgetId)) });
    if (info?.reconfigurable) rows.push({ icon: 'cog-outline', label: T.widgetSettings, onPress: close(() => L.widgets.reconfigure(target.widgetId)) });
    rows.push({ icon: 'close', label: T.remove, onPress: close(() => props.onRemoveWidget(target.widgetId)) });
  } else if (target?.kind === 'folder') {
    rows.push({ icon: 'close', label: T.remove, onPress: close(() => props.onRemoveFromHome(target.key)) });
  }

  return (
    <>
      <MenuCard rect={target ? target.rect : null} onClose={onClose}>
        {top.map((r, i) => (
          <MenuRow key={`s${i}`} row={r} />
        ))}
        {top.length ? <Divider style={{ marginVertical: 4 }} /> : null}
        {rows.map((r, i) => (
          <MenuRow key={`a${i}`} row={r} />
        ))}
      </MenuCard>
      <Dialog
        visible={!!confirmDelete}
        title={confirmDelete ? T.deleteTitle(confirmDelete.name) : ''}
        body={T.deleteBody}
        confirm={{
          label: T.deleteYes,
          onPress: () => {
            const d = confirmDelete;
            setConfirmDelete(null);
            if (!d) return;
            L.miniApps.delete(d.id).then(
              () => {
                h.done();
                props.onDeleted(d.id);
              },
              () => h.error()
            );
          },
        }}
        cancel={{ label: T.deleteNo, onPress: () => setConfirmDelete(null) }}
        onDismiss={() => setConfirmDelete(null)}
      />
      <HistorySheet app={history} onClose={() => setHistory(null)} />
    </>
  );
}

/** What was asked of a mini-app, newest first, with "Go back to here". */
function HistorySheet({ app, onClose }: { app: { id: string; name: string } | null; onClose: () => void }) {
  const t = useTheme();
  const [items, setItems] = React.useState<{ commit: string; time: number; message: string }[] | null>(null);
  React.useEffect(() => {
    setItems(null);
    if (!app) return;
    let live = true;
    L.miniApps.history(app.id).then((x) => live && setItems(x));
    return () => {
      live = false;
    };
  }, [app?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!app) return null;
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.scrim, opacity: 0.32 }]} onPress={onClose} accessibilityLabel={T.close} />
      <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '75%', backgroundColor: t.colors.surfaceContainerHigh, borderTopLeftRadius: t.radius.lg, borderTopRightRadius: t.radius.lg, padding: t.space.lg, paddingBottom: t.space.xxl }}>
        <Text variant="title" style={{ marginBottom: t.space.xs }}>
          {T.historyTitle}
        </Text>
        <Text color="onSurfaceVariant" style={{ marginBottom: t.space.md }}>
          {app.name}
        </Text>
        <ScrollView>
          {items && items.length === 0 ? <Text color="onSurfaceVariant">{T.historyEmpty}</Text> : null}
          {(items ?? []).map((it, i) => (
            <View key={it.commit} style={{ paddingVertical: t.space.sm, gap: t.space.xs }}>
              <Text numberOfLines={3}>{it.message}</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text variant="small" color="onSurfaceVariant">
                  {new Date(it.time).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                </Text>
                {i > 0 ? (
                  <Button
                    title={T.goBack}
                    variant="text"
                    onPress={() => {
                      L.miniApps.restore(app.id, it.commit);
                      onClose();
                    }}
                  />
                ) : null}
              </View>
            </View>
          ))}
        </ScrollView>
        <Button title={T.close} variant="text" onPress={onClose} style={{ alignSelf: 'flex-end', marginTop: t.space.sm }} />
      </View>
    </Modal>
  );
}

/** Long-press on empty space: Widgets, Wallpaper, Home settings. */
export function EditMenu({ at, open, onClose, onWidgets, onWallpaper, onSettings }: { at: Point | null; open: boolean; onClose: () => void; onWidgets: () => void; onWallpaper: () => void; onSettings: () => void }) {
  if (!open || !at) return null;
  return (
    <MenuCard rect={{ x: at.x - 1, y: at.y - 1, width: 2, height: 2 }} onClose={onClose}>
      <MenuRow row={{ icon: 'widgets-outline', label: T.widgets, onPress: onWidgets }} />
      <MenuRow row={{ icon: 'palette-outline', label: T.wallpaper, onPress: onWallpaper }} />
      <MenuRow row={{ icon: 'cog-outline', label: T.settings, onPress: onSettings }} />
    </MenuCard>
  );
}
