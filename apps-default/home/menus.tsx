// What the menu of a held thing says. It grows from the icon, and moving the finger on drags instead (index.tsx);
// Hatch draws it (kit HomeMenu). The first rows are the ones people use; "More" has the rest.
//   Android app: its shortcuts, App info, Change it, Remove. More: Hide, Uninstall, its copy.
//   App made here: Change it, Send to a friend, See its past, Remove. More: file, links, permissions, off home.
//   Folder: Change the name, Take it apart. Widget: Resize, its settings, Remove.
import React from 'react';
import hatch, { type Shortcut } from 'hatch';
import { Dialog, HomeMenu, groups, type LauncherItem, type OverRow, type Point } from '@hatch/kit';
import type { CopyTarget } from './appCopyIntent';

const L = hatch.launcher;
type Rect = { x: number; y: number; width: number; height: number };

const T = {
  appInfo: 'App info', // home.menu.appInfo
  uninstall: 'Uninstall', // home.menu.uninstall
  hide: 'Hide', // home.menu.hide
  changeIt: 'Change it', // home.menu.changeIt
  cantChange: (name: string) => `Hatch can't change ${name}`, // copy.refused.title
  redoCopy: 'Update your copy', // home.menu.redoCopy
  backToOriginal: 'Back to the original', // home.menu.backToOriginal
  send: 'Send to a friend', // home.menu.send
  past: 'See its past', // home.menu.past
  permissions: 'Permissions', // home.menu.permissions
  from: (s: string) => `From ${s}`, // home.menu.from
  noUpdates: 'No longer updated', // home.menu.noUpdates
  deleteTitle: (n: string) => `Delete ${n}?`, // home.delete.title
  deleteBody: "It's removed from this phone.", // home.delete.body
  deleteYes: 'Delete', // home.delete.yes
  deleteNo: 'Keep', // home.delete.no
  close: 'Close', // safe.menu.close
  put: 'Put on home screen', // home.menu.put
  remove: 'Remove', // home.menu.remove
  offHome: 'Take off home screen', // home.menu.offHome
  moveOut: 'Move out of the folder', // home.menu.moveOut
  name: 'Change the name', // home.menu.changeName
  apart: 'Take it apart', // home.menu.apart
  more: 'More', // home.menu.more
  resize: 'Resize', // home.menu.resize
  widgetSettings: 'Widget settings', // home.menu.widgetSettings
  shareFile: 'Share as file', // home.menu.shareFile
  sharedLinks: 'Shared links', // home.menu.sharedLinks
  stopUpdates: 'Stop updates', // home.menu.stopUpdates
  shareTitle: (n: string) => `Share ${n}`, // link.share.title
  shareBody: 'They get their own copy, with nothing of yours in it. When you change the app, theirs changes too.', // share.copy.body
  shareSend: 'Send a link', // group.invite.share
  shareGroup: 'Add someone to mine', // share.group
};

/** `at`: the middle of the icon the menu grows from. */
export type MenuTarget = { key: string; rect: Rect; at: Point } & (
  | { kind: 'item'; item: LauncherItem; onHome: boolean; inFolder?: string; from?: string | null; noUpdates?: boolean }
  | { kind: 'widget'; widgetId: number }
  | { kind: 'folder'; id: string; name: string }
);

const safe = <V,>(fn: () => V, fallback: V): V => {
  try {
    return fn();
  } catch {
    return fallback;
  }
};
/** With Hatch's engine running a removed app can be brought back; without it, it is gone for good and that is asked first. */
const canComeBack = () => safe(() => L.engine.info().phase === 'ready', false);

export function ItemMenu(props: {
  target: MenuTarget | null;
  /** Away; what was held goes back to its place. */
  onClose: () => void;
  onHide: (key: string, label: string) => void;
  onPutOnHome: (item: LauncherItem) => void;
  /** Off home, still on the phone. */
  onOffHome: (key: string, label: string) => void;
  onMoveOut: (key: string) => void;
  onRename: (id: string, name: string) => void;
  onTakeApart: (id: string) => void;
  onResizeWidget: (id: number) => void;
  onRemoveWidget: (id: number) => void;
  /** An app made here goes; `back`: it can be brought back. */
  onRemoveApp: (id: string, name: string, back: boolean) => void;
  canEditCopy: (key: string) => boolean;
  onEditCopy: (target: CopyTarget) => void;
  /** For an app copy's row: the original it stands in for, and whether that was updated since. */
  copyOf: (key: string) => { original: string; originalUpdated: boolean } | null;
  onRedoCopy: (original: string, name: string, user?: number) => void;
  onRevertCopy: (original: string, name: string, user?: number) => void;
}) {
  const { target, onClose } = props;
  const [shortcuts, setShortcuts] = React.useState<Shortcut[]>([]);
  const [confirmDelete, setConfirmDelete] = React.useState<{ id: string; name: string } | null>(null);
  const [more, setMore] = React.useState(false);

  // Share says first what they get. For an app with groups, the other thing people mean is one tap away.
  const [sharing, setSharing] = React.useState<{ id: string; name: string; groups: boolean } | null>(null);
  const share = (id: string, name: string) => {
    setSharing({ id, name, groups: false });
    groups(id).list().then((g) => g.some((x) => !x.removed) && setSharing((s) => s && { ...s, groups: true }), () => {});
  };

  const item = target?.kind === 'item' ? target.item : null;
  const held = target?.key;
  React.useEffect(() => setMore(false), [held]);
  React.useEffect(() => {
    setShortcuts([]);
    if (!item || item.type !== 'app') return;
    let live = true;
    L.apps.shortcuts(item.package, { user: item.user, size: 24 }).then(
      (s) => live && setShortcuts(s.slice(0, 3)),
      () => {}
    );
    return () => {
      live = false;
    };
  }, [held]); // eslint-disable-line react-hooks/exhaustive-deps

  // Whether Hatch may change this Android app, asked as the menu opens: a refused app says so
  // with the reason, before anyone types.
  const [refusal, setRefusal] = React.useState<string | null>(null);
  React.useEffect(() => {
    setRefusal(null);
    if (!item || item.type !== 'app' || !L.appCopies.refusal || !props.canEditCopy(item.key)) return;
    let live = true;
    L.appCopies.refusal(props.copyOf(item.key)?.original ?? item.package).then(
      (why) => live && setRefusal(why ?? null),
      () => {}
    );
    return () => {
      live = false;
    };
  }, [held]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = (fn?: () => void) => () => {
    onClose();
    fn?.();
  };
  const rows: OverRow[] = [];
  const rest: OverRow[] = [];
  if (target?.kind === 'item' && item) {
    const { rect, key, onHome, inFolder } = target;
    if (!onHome) rows.push({ icon: 'plus-circle', label: T.put, onPress: close(() => props.onPutOnHome(item)) });
    if (item.type === 'mini') {
      const { id, label } = item;
      rows.push({ icon: 'pencil', label: T.changeIt, onPress: close(() => L.miniApps.changeIt(id)) });
      rows.push({ icon: 'send', label: T.send, onPress: close(() => share(id, label)) });
      rows.push({ icon: 'history', label: T.past, onPress: close(() => L.miniApps.showHistory(id, label)) });
      if (target.from) rest.push({ icon: 'account', label: T.from(target.from), off: true, onPress: () => {} });
      // Its sender stopped sharing it (or the group moved on): it keeps working as it is.
      if (target.noUpdates) rest.push({ icon: 'update', label: T.noUpdates, off: true, onPress: () => {} });
      rest.push({ icon: 'file', label: T.shareFile, onPress: close(() => void hatch.share.shareFile(id).catch(() => {})) });
      if (safe(() => hatch.share.links(id).length > 0, false)) rest.push({ icon: 'link-variant', label: T.sharedLinks, onPress: close(() => void hatch.share.manageLinks(id).catch(() => 'none')) });
      if (safe(() => hatch.share.follows(id), false)) rest.push({ icon: 'update', label: T.stopUpdates, onPress: close(() => void hatch.share.stopUpdates(id).catch(() => {})) });
      rest.push({ icon: 'shield-check', label: T.permissions, onPress: close(() => void L.miniApps.permissions(id).catch(() => false)) });
    } else {
      for (const s of shortcuts) rows.push({ icon: 'arrow-top-right', image: s.icon, label: s.shortLabel ?? s.longLabel ?? '', onPress: close(() => L.apps.launchShortcut(s.package, s.id, { user: s.user, rect })) });
      rows.push({ icon: 'information', label: T.appInfo, onPress: close(() => L.apps.info(item.package, { activity: item.type === 'app' ? item.activity : undefined, user: item.user, rect })) });
    }
    if (item.type === 'app') {
      // One "Change it", as for apps made here: the original and its copy alike.
      const copy = props.copyOf(item.key);
      if (copy || props.canEditCopy(item.key)) {
        if (refusal) rest.push({ icon: 'pencil', label: T.cantChange(item.label), detail: refusal, off: true, onPress: () => {} });
        else rows.push({ icon: 'pencil', label: T.changeIt, onPress: close(() => props.onEditCopy({ pkg: copy?.original ?? item.package, name: item.label, user: item.user })) });
      }
      if (copy?.originalUpdated) rest.push({ icon: 'update', label: T.redoCopy, onPress: close(() => props.onRedoCopy(copy.original, item.label, item.user)) });
      if (copy) rest.push({ icon: 'backup-restore', label: T.backToOriginal, onPress: close(() => props.onRevertCopy(copy.original, item.label, item.user)) });
      rest.push({ icon: 'eye-off', label: T.hide, onPress: close(() => props.onHide(item.key, item.label)) });
    }
    if (inFolder) rest.push({ icon: 'folder', label: T.moveOut, onPress: close(() => props.onMoveOut(key)) });
    const uninstall: OverRow | null = item.type === 'app' ? { icon: 'minus-circle', label: T.uninstall, remove: true, onPress: close(() => L.apps.uninstall(item.package, item.user)) } : null;
    if (item.type === 'mini') {
      const { id, label } = item;
      if (onHome) rest.push({ icon: 'home', label: T.offHome, onPress: close(() => props.onOffHome(key, label)) });
      rows.push({ icon: 'minus-circle', label: T.remove, remove: true, onPress: close(() => (canComeBack() ? props.onRemoveApp(id, label, true) : setConfirmDelete({ id, name: label }))) });
    } else if (onHome) {
      rows.push({ icon: 'minus-circle', label: T.remove, remove: true, onPress: close(() => props.onOffHome(key, item.label)) });
      if (uninstall) rest.push(uninstall);
    } else if (uninstall) rows.push(uninstall);
  } else if (target?.kind === 'widget') {
    const info = L.widgets.info(target.widgetId);
    if (!info || info.resizeHorizontal || info.resizeVertical) rows.push({ icon: 'resize', label: T.resize, onPress: close(() => props.onResizeWidget(target.widgetId)) });
    if (info?.reconfigurable) rows.push({ icon: 'cog', label: T.widgetSettings, onPress: close(() => L.widgets.reconfigure(target.widgetId)) });
    rows.push({ icon: 'minus-circle', label: T.remove, remove: true, onPress: close(() => props.onRemoveWidget(target.widgetId)) });
  } else if (target?.kind === 'folder') {
    rows.push({ icon: 'form-textbox', label: T.name, onPress: close(() => props.onRename(target.id, target.name)) });
    rows.push({ icon: 'minus-circle', label: T.apart, remove: true, onPress: close(() => props.onTakeApart(target.id)) });
  }
  if (rest.length) rows.push({ icon: 'dots-horizontal', label: T.more, onPress: () => setMore(true) });

  const title = target?.kind === 'item' ? target.item.label : target?.kind === 'folder' ? target.name : '';
  return (
    <>
      {target ? <HomeMenu x={target.at.x} y={target.at.y} title={title} rows={more ? rest : rows} onClose={onClose} /> : null}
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
            if (confirmDelete) props.onRemoveApp(confirmDelete.id, confirmDelete.name, false);
            setConfirmDelete(null);
          },
        }}
        cancel={{ label: T.deleteNo, onPress: () => setConfirmDelete(null) }}
        onDismiss={() => setConfirmDelete(null)}
      />
    </>
  );
}
