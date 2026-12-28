// Long-press menus (DESIGN 7): an M3 menu (level 3, radius md) next to the
// icon, app shortcuts on top and actions below.
//   Android app: Shortcuts, App info, Uninstall, Hide.
//   Mini-app: Change it, Share (a link), Share as file, History, Delete.
// Plus the empty-space menu: Widgets, Wallpaper, Home settings.
import React from 'react';
import { Animated, Image, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import hatch, { type Shortcut } from 'hatch';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Dialog, Divider, groups, Icon, Text, useHaptics, useTheme, type LauncherItem, type Point } from '@hatch/kit';
import type { CopyTarget } from './appCopyIntent';

const L = hatch.launcher;
type Rect = { x: number; y: number; width: number; height: number };

const T = {
  shortcuts: 'Shortcuts', // home.menu.shortcuts
  appInfo: 'App info', // home.menu.appInfo
  uninstall: 'Uninstall', // home.menu.uninstall
  hide: 'Hide', // home.menu.hide
  changeIt: 'Change it', // home.menu.changeIt
  cantChange: (name: string) => `Hatch can't change ${name}`, // copy.refused.title
  redoCopy: 'Update your copy', // home.menu.redoCopy
  backToOriginal: 'Back to the original', // home.menu.backToOriginal
  history: 'History', // home.menu.history
  permissions: 'Permissions', // home.menu.permissions
  delete: 'Delete', // home.menu.delete
  from: (s: string) => `From ${s}`, // home.menu.from
  noUpdates: 'No longer updated', // home.menu.noUpdates
  deleteTitle: (n: string) => `Delete ${n}?`, // home.delete.title
  deleteBody: "It's removed from this phone.", // home.delete.body
  deleteYes: 'Delete', // home.delete.yes
  deleteNo: 'Keep', // home.delete.no
  close: 'Close', // safe.menu.close
  widgets: 'Widgets', // home.edit.widgets
  wallpaper: 'Wallpaper', // home.edit.wallpaper
  settings: 'Home settings', // home.edit.settings
  addToHome: 'Add to home screen', // PLACEHOLDER
  remove: 'Remove', // PLACEHOLDER
  removeFromHome: 'Remove from Home', // home.menu.removeFromHome
  moveOut: 'Move to home screen', // PLACEHOLDER
  resize: 'Resize', // PLACEHOLDER
  widgetSettings: 'Widget settings', // PLACEHOLDER
  shareFile: 'Share as file', // home.menu.shareFile
  share: 'Share', // home.menu.share
  sharedLinks: 'Shared links', // home.menu.sharedLinks
  stopUpdates: 'Stop updates', // home.menu.stopUpdates
  shareTitle: (n: string) => `Share ${n}`, // link.share.title
  shareBody: 'They get their own copy, with nothing of yours in it. When you change the app, theirs changes too.', // share.copy.body
  shareSend: 'Send a link', // group.invite.share
  shareGroup: 'Add someone to mine', // share.group
};

export type MenuTarget =
  | { kind: 'item'; item: LauncherItem; key: string; rect: Rect; onHome: boolean; inFolder?: string; from?: string | null; noUpdates?: boolean }
  | { kind: 'widget'; widgetId: number; key: string; rect: Rect }
  | { kind: 'folder'; key: string; name: string; rect: Rect };

type Row = { icon: string; label: string; onPress: () => void; disabled?: boolean; image?: string | null; /** A second, quieter line (why a row is off). */ detail?: string };

/** Does the app have a live share link? (Received apps cannot be shared: no.) */
function sharedLinks(appId: string): boolean {
  try {
    return hatch.share.links(appId).length > 0;
  } catch {
    return false;
  }
}

function followsMaker(appId: string): boolean {
  try {
    return hatch.share.follows(appId);
  } catch {
    return false;
  }
}

/** The floating menu card, kept on screen next to `rect`. */
function MenuCard({ rect, onClose, children }: { rect: Rect | null; onClose: () => void; children: React.ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [size, setSize] = React.useState({ w: 260, h: 0 });
  // The menu pops from the icon: scale and fade from the icon's centre (spatialFast spring, native driver).
  const pop = React.useRef(new Animated.Value(0)).current;
  React.useEffect(() => {
    if (!size.h) return;
    pop.setValue(0);
    Animated.spring(pop, { toValue: 1, useNativeDriver: true, stiffness: 800, damping: 51, mass: 1 }).start();
  }, [size.h, rect?.x, rect?.y, pop]);
  if (!rect) return null;
  const left = Math.max(t.space.sm, Math.min(width - size.w - t.space.sm, rect.x + rect.width / 2 - size.w / 2));
  const below = rect.y + rect.height + t.space.xs;
  const top = below + size.h > height - 96 ? Math.max(insets.top + t.space.xs, rect.y - size.h - t.space.xs) : below;
  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={T.close} />
      <Animated.View
        onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        style={{
          transformOrigin: [
            Math.max(0, Math.min(260, rect.x + rect.width / 2 - left)),
            top >= rect.y + rect.height ? 0 : size.h,
            0,
          ],
          transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] }) }],
          position: 'absolute',
          left,
          top,
          width: 260,
          maxHeight: height * 0.7,
          borderRadius: t.radius.md,
          backgroundColor: t.colors.surfaceContainer,
          paddingVertical: t.space.sm,
          elevation: 6,
          opacity: size.h ? pop : 0,
        }}
      >
        <ScrollView>{children}</ScrollView>
      </Animated.View>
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
      <View style={{ flexShrink: 1, paddingVertical: row.detail ? t.space.sm : 0 }}>
        <Text style={{ flexShrink: 1 }} numberOfLines={2}>
          {row.label}
        </Text>
        {row.detail ? (
          <Text variant="small" color="onSurfaceVariant" numberOfLines={3}>
            {row.detail}
          </Text>
        ) : null}
      </View>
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
  canEditCopy: (key: string) => boolean;
  onEditCopy: (target: CopyTarget) => void;
  /** For an app copy's row: the original it stands in for, and whether that was updated since. */
  copyOf: (key: string) => { original: string; originalUpdated: boolean } | null;
  onRedoCopy: (original: string, name: string, user?: number) => void;
  onRevertCopy: (original: string, name: string, user?: number) => void;
}) {
  const { target, onClose } = props;
  const h = useHaptics();
  const [shortcuts, setShortcuts] = React.useState<Shortcut[]>([]);
  const [confirmDelete, setConfirmDelete] = React.useState<{ id: string; name: string } | null>(null);

  // Share says first what they get. For an app with groups, the other thing people mean is one tap away.
  const [sharing, setSharing] = React.useState<{ id: string; name: string; groups: boolean } | null>(null);
  const share = (id: string, name: string) => {
    setSharing({ id, name, groups: false });
    groups(id).list().then((g) => g.some((x) => !x.removed) && setSharing((s) => s && { ...s, groups: true }), () => {});
  };

  const t = useTheme();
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

  // Whether Hatch may change this Android app, asked as the menu opens (gap 8): a refused app
  // shows "Hatch can't change X" with the reason, before anyone types.
  const [refusal, setRefusal] = React.useState<string | null>(null);
  React.useEffect(() => {
    setRefusal(null);
    if (!item || item.type !== 'app' || !L.appCopies.refusal || !props.canEditCopy(item.key)) return;
    let live = true;
    const pkg = props.copyOf(item.key)?.original ?? item.package;
    L.appCopies.refusal(pkg).then(
      (why) => live && setRefusal(why ?? null),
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
  const last: Row[] = [];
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
      // One "Change it", as for Hatch apps (gap 6): the original and its copy alike.
      const copy = props.copyOf(item.key);
      if (copy || props.canEditCopy(item.key)) {
        const pkg = copy?.original ?? item.package;
        if (refusal) rows.push({ icon: 'creation', label: T.cantChange(item.label), detail: refusal, onPress: () => {}, disabled: true });
        else rows.push({ icon: 'creation', label: T.changeIt, onPress: close(() => props.onEditCopy({ pkg, name: item.label, user: item.user })) });
      }
      if (copy) {
        if (copy.originalUpdated) {
          rows.push({ icon: 'update', label: T.redoCopy, onPress: close(() => props.onRedoCopy(copy.original, item.label, item.user)) });
        }
        rows.push({ icon: 'backup-restore', label: T.backToOriginal, onPress: close(() => props.onRevertCopy(copy.original, item.label, item.user)) });
      }
      last.push({ icon: 'delete-outline', label: T.uninstall, onPress: close(() => L.apps.uninstall(item.package, item.user)) });
      rows.push({ icon: 'eye-off-outline', label: T.hide, onPress: close(() => props.onHide(item.key, item.label)) });
    } else if (item.type === 'mini') {
      // Received from another phone: who sent it (no action).
      if (target.from) top.push({ icon: 'account-arrow-left-outline', label: T.from(target.from), onPress: () => {}, disabled: true });
      // Its sender stopped sharing it (or the group moved on): it keeps working as it is.
      if (target.noUpdates) top.push({ icon: 'update', label: T.noUpdates, onPress: () => {}, disabled: true });
      rows.push({ icon: 'creation', label: T.changeIt, onPress: close(() => L.miniApps.changeIt(item.id)) });
      // Share sends a link (SPEC 6.5); Share as file is the fallback (COPY "link.*").
      rows.push({ icon: 'share-variant-outline', label: T.share, onPress: close(() => share(item.id, item.label)) });
      rows.push({ icon: 'file-send-outline', label: T.shareFile, onPress: close(() => void hatch.share.shareFile(item.id).catch(() => {})) });
      // Only while the app has a live link: when it was made, and Stop sharing.
      if (sharedLinks(item.id)) rows.push({ icon: 'link-variant', label: T.sharedLinks, onPress: close(() => void hatch.share.manageLinks(item.id).catch(() => 'none')) });
      if (followsMaker(item.id)) rows.push({ icon: 'update', label: T.stopUpdates, onPress: close(() => void hatch.share.stopUpdates(item.id).catch(() => {})) });
      rows.push({ icon: 'history', label: T.history, onPress: close(() => L.miniApps.showHistory(item.id, item.label)) });
      rows.push({ icon: 'shield-check-outline', label: T.permissions, onPress: close(() => void L.miniApps.permissions(item.id).catch(() => false)) });
      last.push({ icon: 'delete-outline', label: T.delete, onPress: close(() => setConfirmDelete({ id: item.id, name: item.label })) });
    } else {
      rows.push({ icon: 'information-outline', label: T.appInfo, onPress: close(() => L.apps.info(item.package, { user: item.user })) });
    }
    if (target.inFolder) rows.push({ icon: 'folder-move-outline', label: T.moveOut, onPress: close(() => props.onMoveOutOfFolder(target.inFolder!, target.key)) });
    else if (target.onHome) rows.push({ icon: 'close', label: T.removeFromHome, onPress: close(() => props.onRemoveFromHome(target.key)) });
    else rows.push({ icon: 'plus', label: T.addToHome, onPress: close(() => props.onAddToHome(item)) });
    rows.push(...last); // what takes the app off the phone comes last
  } else if (target?.kind === 'widget') {
    const info = L.widgets.info(target.widgetId);
    if (!info || info.resizeHorizontal || info.resizeVertical) rows.push({ icon: 'resize', label: T.resize, onPress: close(() => props.onResizeWidget(target.widgetId)) });
    if (info?.reconfigurable) rows.push({ icon: 'cog-outline', label: T.widgetSettings, onPress: close(() => L.widgets.reconfigure(target.widgetId)) });
    rows.push({ icon: 'close', label: T.remove, onPress: close(() => props.onRemoveWidget(target.widgetId)) });
  } else if (target?.kind === 'folder') {
    rows.push({ icon: 'close', label: T.removeFromHome, onPress: close(() => props.onRemoveFromHome(target.key)) });
  }

  return (
    <>
      <MenuCard rect={target ? target.rect : null} onClose={onClose}>
        {item ? (
          <Text variant="label" color="onSurfaceVariant" numberOfLines={1} accessibilityRole="header" style={{ paddingHorizontal: t.space.lg, paddingVertical: t.space.sm }}>
            {item.label}
          </Text>
        ) : null}
        {top.map((r, i) => (
          <MenuRow key={`s${i}`} row={r} />
        ))}
        {top.length ? <Divider style={{ marginVertical: 4 }} /> : null}
        {rows.map((r, i) => (
          <MenuRow key={`a${i}`} row={r} />
        ))}
      </MenuCard>
      <Dialog
        visible={!!sharing}
        title={sharing ? T.shareTitle(sharing.name) : ''}
        body={T.shareBody}
        confirm={{
          label: T.shareSend,
          onPress: () => {
            if (sharing) void hatch.share.shareLink(sharing.id).catch(() => 'failed');
            setSharing(null);
          },
        }}
        alt={
          sharing?.groups
            ? {
                label: T.shareGroup,
                onPress: () => {
                  L.miniApps.open(sharing.id);
                  setSharing(null);
                },
              }
            : undefined
        }
        cancel={{ label: T.close, onPress: () => setSharing(null) }}
        onDismiss={() => setSharing(null)}
      />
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
    </>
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
