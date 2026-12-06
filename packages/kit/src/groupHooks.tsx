// React side of groups (SPEC 6.10): useGroup, useGroupList, InviteQr, groupStatus.
import React from 'react';
import { Share, View } from 'react-native';
import { Dialog as PaperDialog, Portal, TextInput } from 'react-native-paper';
import Svg, { Path, Rect } from 'react-native-svg';
import { Button, Text } from './components';
import { EmptyState } from './extra';
import { useTheme } from './theme';
import { useAppId } from './shared';
import { appGroups, groupStatus, type Group, type GroupInfo, type GroupRecord, type HatchGroups } from './groups';
export { groupStatus };

const cache = new Map<string, HatchGroups>();
function groupsFor(appId: string): HatchGroups {
  let g = cache.get(appId);
  if (!g) cache.set(appId, (g = appGroups(appId)));
  return g;
}

export type UseGroup = {
  /** False until the first load finished. */
  ready: boolean;
  /** This app's group, or null before one is made or joined. */
  group: Group | null;
  /** Its name, members, who is online, last sync. Updates live. */
  info: GroupInfo | null;
  /** Makes the group (you are the first member). */
  create(name: string): Promise<Group>;
  /** A short line for the top of the screen: "3 of 5 here now", "Up to date just now". */
  status: string;
  /** Set when groups are missing (old Hatch) or the last call failed. */
  error: string | null;
};

/**
 * The app's group. Most group apps have one group (the trip, the house, the
 * friends); this hook returns it. Pass an id to pick one of several.
 */
export function useGroup(id?: string): UseGroup {
  const appId = useAppId();
  const groups = groupsFor(appId);
  const [state, setState] = React.useState<{ ready: boolean; info: GroupInfo | null; error: string | null }>({ ready: false, info: null, error: null });
  const [tick, setTick] = React.useState(0);
  const [now, setNow] = React.useState(() => Date.now());

  React.useEffect(() => groups.subscribe(() => setTick((t) => t + 1)), [groups]);

  React.useEffect(() => {
    let live = true;
    (async () => {
      try {
        let info: GroupInfo | null = null;
        if (id) info = await groups.open(id).info();
        else info = (await groups.list()).find((g) => !g.removed) ?? null;
        if (live) setState({ ready: true, info, error: null });
      } catch (e: any) {
        if (live) setState((s) => ({ ...s, ready: true, error: String(e?.message ?? e) }));
      }
    })();
    return () => {
      live = false;
    };
  }, [groups, id, tick]);

  const gid = state.info?.id ?? null;
  const group = React.useMemo(() => (gid ? groups.open(gid) : null), [groups, gid]);

  React.useEffect(() => {
    if (!group) return;
    return group.subscribe((e) => {
      if (e.type === 'members' || e.type === 'status') {
        group.info().then((info) => setState((s) => ({ ...s, info })), () => {});
      }
    });
  }, [group]);

  // Keeps "Up to date 2 min ago" honest.
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const create = React.useCallback(
    async (name: string) => {
      const g = await groups.create(name);
      const info = await g.info();
      setState({ ready: true, info, error: null });
      return g;
    },
    [groups]
  );

  return { ready: state.ready, group, info: state.info, create, status: groupStatus(state.info, now), error: state.error };
}

export type UseGroupList<T> = {
  items: GroupRecord<T>[];
  ready: boolean;
  add(value: T, opts?: { id?: string; at?: number | Date }): Promise<GroupRecord<T>>;
  set(id: string, value: T): Promise<void>;
  update(id: string, patch: Partial<{ [K in keyof T]: T[K] | null }>): Promise<boolean>;
  remove(id: string): Promise<boolean>;
};

/**
 * A live list of one collection in a group, oldest first. Writes show at once
 * (on this phone) and reach the others when they are online.
 */
export function useGroupList<T = Record<string, unknown>>(group: Group | null, name: string): UseGroupList<T> {
  const [items, setItems] = React.useState<GroupRecord<T>[]>([]);
  const [ready, setReady] = React.useState(false);
  const col = React.useMemo(() => group?.collection<T>(name) ?? null, [group, name]);

  const load = React.useCallback(() => {
    if (!col) return;
    col.list().then(
      (rows) => {
        setItems(rows);
        setReady(true);
      },
      () => setReady(true)
    );
  }, [col]);

  React.useEffect(() => {
    setItems([]);
    setReady(false);
    if (!col) return;
    load();
    return col.subscribe(load);
  }, [col, load]);

  const missing = () => Promise.reject(new Error('There is no group yet'));
  return {
    items,
    ready,
    add: (v, o) => (col ? col.add(v, o).then((r) => (load(), r)) : missing()),
    set: (id, v) => (col ? col.set(id, v).then(load) : missing()),
    update: (id, p) => (col ? col.update(id, p).then((r) => (load(), r)) : missing()),
    remove: (id) => (col ? col.remove(id).then((r) => (load(), r)) : missing()),
  };
}

/** An invite link drawn as a QR code (from group.invite()). */
export function InviteQr({ qr, size = 220, color = '#000', background = '#fff' }: { qr: { path: string; size: number }; size?: number; color?: string; background?: string }) {
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${qr.size} ${qr.size}`}>
      <Rect x={0} y={0} width={qr.size} height={qr.size} fill={background} />
      <Path d={qr.path} fill={color} />
    </Svg>
  );
}

/**
 * "Add someone": a button that makes an invite link and shows it as a QR code,
 * with Send the link (share sheet). Strings: design/COPY.md group.invite.*.
 */
export function InviteButton({ group, variant = 'tonal', title = 'Add someone' }: { group: Group | null; variant?: 'filled' | 'tonal' | 'text'; title?: string }) {
  const t = useTheme();
  const [open, setOpen] = React.useState(false);
  const [inv, setInv] = React.useState<{ link: string; qr: { path: string; size: number }; name: string } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const start = async () => {
    if (!group) return;
    setOpen(true);
    setInv(null);
    setError(null);
    try {
      const [i, info] = await Promise.all([group.invite(), group.info()]);
      setInv({ link: i.link, qr: i.qr, name: info.name });
    } catch {
      setError("That didn't work. Try again in a moment.");
    }
  };
  return (
    <>
      <Button title={title} icon="account-plus" variant={variant} onPress={start} disabled={!group} />
      <Portal>
        <PaperDialog visible={open} onDismiss={() => setOpen(false)} style={{ borderRadius: t.radius.lg, backgroundColor: t.colors.surfaceContainerHigh }}>
          <PaperDialog.Title>{inv ? `Add someone to ${inv.name}` : 'Add someone'}</PaperDialog.Title>
          <PaperDialog.Content style={{ alignItems: 'center', gap: t.space.md }}>
            {inv ? (
              <>
                <Text color="onSurfaceVariant">Send them this link. They need Hatch. The link works for 7 days.</Text>
                <View style={{ padding: t.space.sm, backgroundColor: '#fff', borderRadius: t.radius.md }}>
                  <InviteQr qr={inv.qr} size={200} />
                </View>
              </>
            ) : (
              <Text color="onSurfaceVariant">{error ?? 'Getting a link ready…'}</Text>
            )}
          </PaperDialog.Content>
          <PaperDialog.Actions>
            <Button title="Close" variant="text" onPress={() => setOpen(false)} />
            {inv ? <Button title="Send the link" onPress={() => void Share.share({ message: `Join ${inv.name} on Hatch: ${inv.link}` }).catch(() => {})} /> : null}
          </PaperDialog.Actions>
        </PaperDialog>
      </Portal>
    </>
  );
}

/**
 * The first screen of a group app before there is a group: a name field and
 * Start. `onStart` gets the name; useGroup().create does the rest.
 */
export function GroupStart({ title, body, placeholder, onStart }: { title: string; body?: string; placeholder?: string; onStart: (name: string) => void | Promise<unknown> }) {
  const t = useTheme();
  const [name, setName] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  return (
    <View style={{ padding: t.space.lg, gap: t.space.md }}>
      <EmptyState icon="account-group" title={title} body={body} />
      <TextInput mode="outlined" label="Name" placeholder={placeholder} value={name} onChangeText={setName} />
      <Button
        title="Start"
        disabled={!name.trim() || busy}
        onPress={async () => {
          setBusy(true);
          try {
            await onStart(name.trim());
          } finally {
            setBusy(false);
          }
        }}
      />
    </View>
  );
}
