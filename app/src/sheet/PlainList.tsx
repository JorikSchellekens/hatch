// The sheet, its list and the way to ask are Hatch's, over every home (SPEC 3.5). A home from before the sheet, kept
// because its owner changed it, has a drawer of its own and gives no list: then this one stands on the sheet, and the
// old drawer stays closed (kit appSheet.tsx homeSwipe). It follows that home's layout.json: columns, size, hidden apps.
import React from 'react';
import { useWindowDimensions } from 'react-native';
import { AppIcon, HomeMenu, bootCache, launchItem, useInstalledApps, type LauncherItem } from '@hatch/kit';
import { appSheetStore, swipeDown } from '../../../packages/kit/src/appSheet';
import type { OverMenu } from '../../../packages/kit/src/homeOver';
import { emit, on } from '../runtime/bus';
import { createLauncher, type MiniApp } from '../runtime/launcher';
import { S } from '../strings';
import { keptOf, plainItems, type Kept } from './plain';

/** dp between an old home's dock and the field. */
export const PLAIN_AIR = 12;
const SEEN = 'home.plainList';
/** Home's own list comes with its first drawing or soon after. Only after this long is it a home without one. */
const WAIT_MS = 400;

const useFromHome = () => React.useSyncExternalStore(appSheetStore.subscribe, appSheetStore.fromHome);
/** Is this a home that gives no list? As it was last time, until it is known: so home does not move after it is drawn. */
export function usePlain(): boolean {
  const fromHome = useFromHome();
  const [is, setIs] = React.useState(() => bootCache.get<boolean>(SEEN) === true);
  React.useEffect(() => {
    const say = (v: boolean) => {
      setIs(v);
      if ((bootCache.get<boolean>(SEEN) === true) !== v) bootCache.set(SEEN, v);
    };
    if (fromHome) return say(false);
    const id = setTimeout(() => say(true), WAIT_MS);
    return () => clearTimeout(id);
  }, [fromHome]);
  return is && !fromHome;
}

export default function PlainList() {
  const plain = usePlain();
  React.useLayoutEffect(() => {
    appSheetStore.fill(true);
    return () => appSheetStore.fill(false);
  }, []);
  return plain ? <List /> : null;
}

function List() {
  const [L] = React.useState(createLauncher);
  const apps = useInstalledApps();
  const [minis, setMinis] = React.useState<MiniApp[]>([]);
  const [kept, setKept] = React.useState<Kept | null>(null);
  const [menu, setMenu] = React.useState<Omit<OverMenu, 'onClose'> | null>(null);
  const two = useWindowDimensions().fontScale > 1.15;
  const close = React.useCallback(() => setMenu(null), []);
  React.useEffect(() => {
    const made = () => void L.miniApps.list().then(setMinis, () => {});
    const look = () => void L.layout.read().then((k) => setKept(keptOf(k)), () => setKept(keptOf(null)));
    made();
    look();
    const offs = [on('home:miniAppsChanged', made), on('home:layoutChanged', look)];
    return () => offs.forEach((off) => off());
  }, [L]);
  const items = React.useMemo(() => plainItems(apps ?? [], minis, kept?.hidden ?? []), [apps, minis, kept?.hidden]);
  React.useEffect(() => {
    if (!apps || !kept) return;
    const { size, columns, dock } = kept;
    const hold = (i: LauncherItem, r: { x: number; y: number; width: number }) => {
      if (i.type === 'mini') return void emit('place:open', { appId: i.id, name: i.label });
      if (i.type !== 'app') return;
      const rows = [
        { icon: 'information', label: S.plainInfo, onPress: () => (close(), L.apps.info(i.package, { activity: i.activity, user: i.user })) },
        { icon: 'delete-outline', label: S.plainUninstall, remove: true, onPress: () => (close(), L.apps.uninstall(i.package, i.user)) },
      ];
      setMenu({ x: r.x + r.width / 2, y: r.y + size / 2, title: i.label, rows });
    };
    appSheetStore.setPlain({
      items,
      columns,
      iconSize: size,
      renderItem: (i, state) => <AppIcon item={i} look={{ size }} badge={i.type === 'mini' ? false : undefined} pressed={state.pressed} labelLines={two ? 2 : 1} holdsFirstFrame={false} />,
      handlers: { onPress: (i, rect) => void launchItem(i, rect), onLongPress: hold },
      suggested: dock,
      onSwipeDown: swipeDown,
    });
  }, [items, two, apps, kept, L, close]);
  React.useEffect(() => () => appSheetStore.setPlain(null), []);
  return menu ? <HomeMenu {...menu} onClose={close} /> : null;
}
