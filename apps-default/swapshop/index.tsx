// Swapshop: share apps with friends, no server and no "groups" to manage.
// Automatically opens your single Swapshop; just tap Add friend, browse what
// friends made, and tap Get. Sharing itself is Hatch's (share.link + openUrl).
import React from 'react';
import { Image, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import hatch, { type GroupInfo } from 'hatch';
import {
  AppBar,
  Appear,
  Button,
  InviteButton,
  Press,
  Screen,
  Text,
  ThemeProvider,
  Toast,
  useBack,
  useData,
  useGroup,
  useGroups,
  useHaptics,
  useList,
  useOpenTarget,
  useTheme,
} from '@hatch/kit';
import {
  COLLECTION,
  freshCount,
  peopleLine,
  planks,
  shelvable,
  shopRows,
  staleFields,
  type LocalApp,
  type Member,
  type Row,
  type ShelvedRecord,
} from './logic';
import { getApp, logProblem, putUp, refresh, takeDown, upProblem } from './share';

/** Electric coral accent, matching app.json `color`. */
const COLOR = '#FF5436';

export default function Swapshop() {
  return (
    <ThemeProvider seed={COLOR}>
      <Root />
    </ThemeProvider>
  );
}

// ---- This phone's apps -------------------------------------------------------

function useLocalApps(): { apps: LocalApp[] | null; reload: () => void } {
  const [apps, setApps] = React.useState<LocalApp[] | null>(null);
  const reload = React.useCallback(() => {
    hatch.launcher.miniApps
      .list()
      .then((xs) =>
        setApps(
          xs.map((a) => ({
            id: a.id,
            name: a.name,
            color: a.color,
            ready: a.ready,
            origin: a.origin,
            iconStamp: a.iconStamp,
            shareId: a.shareId ?? null,
          }))
        )
      )
      .catch(() => setApps((a) => a ?? []));
  }, []);
  React.useEffect(() => {
    reload();
    return hatch.launcher.on('miniAppsChanged', reload);
  }, [reload]);
  return { apps, reload };
}

/** Icon files by app and stamp: asked once, not for every row of every draw. One still being made is asked again. */
const faces = new Map<string, string>();
function face(id: string, stamp: string | null | undefined): string | null {
  const key = `${id} ${stamp ?? ''}`;
  const uri = faces.get(key) ?? hatch.launcher.miniApps.icon(id, 144);
  if (uri) faces.set(key, uri);
  return uri;
}

// ---- Single-shop root (no group picker) --------------------------------------

function Root() {
  const all = useGroups();
  // Taken out of a friend's shop: your own again, not theirs with nothing you can do in it.
  const g = { ...all, groups: all.groups.filter((x) => !x.removed) };
  const target = useOpenTarget();
  const [created, setCreated] = React.useState<GroupInfo | null>(null);
  const creating = React.useRef(false);

  // Auto-create the user's single Swapshop transparently on first open.
  React.useEffect(() => {
    if (!g.ready || g.groups.length > 0 || creating.current) return;
    creating.current = true;
    void g
      .create({ name: 'Swapshop' })
      .then((info) => setCreated(info))
      .catch(() => {
        creating.current = false;
      });
  }, [g.ready, g.groups.length]);

  const active =
    (target?.group ? g.groups.find((x) => x.id === target.group) : null) ??
    g.groups[0] ??
    created;

  if (!active) {
    return (
      <>
        <AppBar title="Swapshop" />
        <Screen>
          <View style={{ paddingTop: 24 }}>
            <Text color="onSurfaceVariant">Getting Swapshop ready…</Text>
          </View>
        </Screen>
      </>
    );
  }
  return <Shop key={active.id} group={active} />;
}

// ---- Main Swapshop view ------------------------------------------------------

function Shop({ group }: { group: GroupInfo }) {
  const [choosing, setChoosing] = React.useState(false);
  const g = useGroup(group.id);
  const info = g.info ?? group;
  const db = useData(group.id);
  const list = useList<ShelvedRecord>(COLLECTION, { group: group.id, order: 'oldest', limit: 500 });
  const { apps, reload } = useLocalApps();
  const members: Member[] = info.members.map((m) => ({ id: m.id, name: m.name, me: m.id === info.me }));
  const ready = list.ready && apps != null;
  const p = React.useMemo(() => planks(list.items, members, apps ?? []), [list.items, info.members, info.me, apps]);

  // Keep shared records in sync with local renames, icon updates, and deletions.
  const synced = React.useRef('');
  React.useEffect(() => {
    if (!ready || !apps) return;
    const key = JSON.stringify([
      apps.map((a) => [a.id, a.name, a.color, a.iconStamp]),
      p.mine.map((r) => [r.app, r.name, r.color, r.stamp]),
    ]);
    if (key === synced.current) return;
    synced.current = key;
    for (const r of p.mine) {
      const a = apps.find((x) => x.id === r.app && x.origin === 'local');
      if (!a) void takeDown(db, info.me, r.app).catch((e) => logProblem('take down', r.app, e));
      else void refresh(db, info.me, r, a, staleFields(r, a)).catch((e) => logProblem('refresh', r.app, e));
    }
  }, [ready, apps, p.mine]);

  if (choosing) {
    return <Chooser group={info} mine={p.mine} apps={apps} onDone={() => setChoosing(false)} />;
  }

  return (
    <ShopFront
      info={info}
      status={g.status}
      ready={ready}
      p={p}
      apps={apps ?? []}
      onChoose={() => setChoosing(true)}
      onGet={(r) => {
        void Promise.resolve(getApp(r.link))
          .catch((e) => logProblem('get', r.app, e))
          .finally(reload);
      }}
    />
  );
}

function ShopFront({
  info,
  status,
  ready,
  p,
  apps,
  onChoose,
  onGet,
}: {
  info: GroupInfo;
  status: string;
  ready: boolean;
  p: ReturnType<typeof planks>;
  apps: LocalApp[];
  onChoose: () => void;
  onGet: (r: ShelvedRecord) => void;
}) {
  const t = useTheme();
  const fresh = freshCount(p.friends);
  const friendCount = info.members.filter((m) => m.id !== info.me).length;
  const totalFriendApps = p.friends.reduce((n, x) => n + x.items.length, 0);
  const rows = React.useMemo(() => shopRows(p, apps), [p, apps]);
  const stamps = React.useMemo(() => new Map(apps.map((a) => [a.id, a.iconStamp])), [apps]);

  return (
    <>
      <AppBar title="Swapshop" />
      <Screen
        scroll={false}
        padded={false}
        footer={
          <Button
            title={p.mine.length ? `Manage your ${p.mine.length} shared ${p.mine.length === 1 ? 'app' : 'apps'}` : 'Share your apps'}
            variant={p.mine.length || !friendCount ? 'tonal' : 'filled'}
            onPress={onChoose}
          />
        }
      >
        <FlashList
          data={rows}
          keyExtractor={(row) => row.key}
          getItemType={(row) => row.kind}
          renderItem={({ item, index }) => <ShopRow row={item} index={index} stamps={stamps} onGet={onGet} />}
          contentContainerStyle={{ paddingHorizontal: t.space.lg }}
          ListHeaderComponent={
              <View style={{ gap: 4, paddingTop: t.space.xs }}>
                <Text variant="label" color="onSurfaceVariant">
                  {!ready ? ' ' : friendCount === 0 ? 'Friends' : fresh > 0 ? 'New from friends' : 'Up to date'}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: t.space.sm, flexWrap: 'wrap' }}>
                  <Text variant="hero" style={{ fontVariant: ['tabular-nums'] }} numberOfLines={1} adjustsFontSizeToFit>
                    {!ready ? ' ' : friendCount === 0 ? 'Add a friend' : fresh > 0 ? `${fresh} new` : `${totalFriendApps} apps`}
                  </Text>
                </View>
                <View style={friendCount === 0 ? { gap: t.space.lg, alignItems: 'flex-start' } : { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
                  <Text variant={friendCount === 0 ? 'body' : 'small'} color="onSurfaceVariant" style={friendCount === 0 ? null : { flex: 1 }}>
                    {friendCount === 0
                      ? 'Send them a link or show them a QR code. Then you each see what the other made.'
                      : `${peopleLine(info.members.map((m) => ({ id: m.id, name: m.name, me: m.id === info.me })))} · ${status}`}
                  </Text>
                  <InviteButton groupId={info.id} variant={friendCount === 0 ? 'filled' : 'text'} />
                </View>
              </View>
          }
        />
      </Screen>
    </>
  );
}

/** Only what the person sees as the shop opens comes in with a movement; rows scrolled to are just there. */
const OPENING_ROWS = 12;

function ShopRow({ row, index, stamps, onGet }: { row: Row; index: number; stamps: Map<string, string | null>; onGet: (r: ShelvedRecord) => void }) {
  const t = useTheme();
  if (row.kind === 'head') {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: t.space.md, marginBottom: t.space.sm }}>
        <Text variant="label" color="onSurfaceVariant">
          {row.title}
        </Text>
        {row.count == null ? null : (
          <Text variant="small" color="onSurfaceVariant">
            {row.count} {row.count === 1 ? 'app' : 'apps'}
          </Text>
        )}
      </View>
    );
  }
  const { r } = row;
  if (row.kind === 'mine') {
    return (
      <CardRow first={row.first} last={row.last} pad={12}>
        <AppTile uri={face(r.app, stamps.get(r.app)) ?? r.icon} name={r.name} color={r.color} />
        <Text variant="body" style={{ flex: 1, fontWeight: '500' }} numberOfLines={1}>
          {r.name}
        </Text>
        <Text variant="small" color="onSurfaceVariant">
          Shared
        </Text>
      </CardRow>
    );
  }
  const card = (
    <CardRow first={row.first} last={row.last} pad={13}>
      <AppTile uri={r.icon} name={r.name} color={r.color} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="body" style={{ fontWeight: '600' }} numberOfLines={1}>
          {r.name}
        </Text>
        <Text variant="small" color="onSurfaceVariant" numberOfLines={1}>
          {row.got ? 'On your phone' : `Made by ${row.by}`}
        </Text>
      </View>
      {row.got ? <Got /> : <Get name={r.name} onPress={() => onGet(r)} />}
    </CardRow>
  );
  return index < OPENING_ROWS ? <Appear index={index}>{card}</Appear> : card;
}

/** One row of a card that is drawn row by row: together they are one outlined card. */
function CardRow({ first, last, pad, children }: { first: boolean; last: boolean; pad: number; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: t.space.md,
        paddingHorizontal: t.space.lg,
        paddingVertical: pad,
        backgroundColor: t.colors.surfaceContainerLow,
        borderColor: t.colors.outlineVariant,
        borderWidth: 1,
        borderBottomWidth: last ? 1 : 0,
        borderTopLeftRadius: first ? t.radius.md : 0,
        borderTopRightRadius: first ? t.radius.md : 0,
        borderBottomLeftRadius: last ? t.radius.md : 0,
        borderBottomRightRadius: last ? t.radius.md : 0,
      }}
    >
      {children}
    </View>
  );
}

function Got() {
  const t = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 11,
        paddingVertical: 6,
        borderRadius: 999,
        backgroundColor: t.colors.surfaceContainerHigh,
      }}
    >
      <MaterialCommunityIcons name="check" size={14} color={t.colors.onSurfaceVariant} />
      <Text variant="small" color="onSurfaceVariant">
        Got
      </Text>
    </View>
  );
}

function Get({ name, onPress }: { name: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Press
      onPress={() => {
        onPress();
      }}
      accessibilityLabel={`Get ${name}`}
      hitSlop={8}
      style={{
        paddingHorizontal: 16,
        paddingVertical: 7,
        borderRadius: 999,
        backgroundColor: t.colors.primary,
      }}
    >
      <Text variant="label" style={{ color: t.colors.onPrimary }}>
        Get
      </Text>
    </Press>
  );
}

function AppTile({ uri, name, color }: { uri: string | null; name: string; color: string | null }) {
  const t = useTheme();
  if (uri) {
    return (
      <Image
        source={{ uri }}
        style={{
          width: 44,
          height: 44,
          borderRadius: 12,
          backgroundColor: t.colors.surfaceContainerHigh,
        }}
      />
    );
  }
  return (
    <View
      style={{
        width: 44,
        height: 44,
        borderRadius: 12,
        backgroundColor: color || t.colors.surfaceContainerHigh,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text variant="title" style={{ color: '#FFFFFF' }}>
        {(name.trim()[0] ?? '?').toUpperCase()}
      </Text>
    </View>
  );
}

// ---- Choosing which apps you share -------------------------------------------

function Chooser({
  group,
  mine,
  apps,
  onDone,
}: {
  group: GroupInfo;
  mine: ShelvedRecord[];
  apps: LocalApp[] | null;
  onDone: () => void;
}) {
  const t = useTheme();
  const h = useHaptics();
  const db = useData(group.id);
  useBack(onDone);
  const [busy, setBusy] = React.useState<Record<string, true>>({});
  const [problem, setProblem] = React.useState<string | null>(null);
  const own = React.useMemo(() => shelvable(apps ?? []), [apps]);
  const up = new Set(mine.map((r) => r.app));
  const toggle = async (a: LocalApp) => {
    if (busy[a.id]) return;
    setBusy((b) => ({ ...b, [a.id]: true }));
    try {
      if (up.has(a.id)) {
        await takeDown(db, group.me, a.id);
        h.toggle();
      } else {
        await putUp(db, group.me, a);
        h.done();
      }
    } catch (e) {
      logProblem(up.has(a.id) ? 'take down' : 'put up', a.id, e);
      h.error();
      setProblem(upProblem(e, a.name));
    } finally {
      setBusy(({ [a.id]: _, ...rest }) => rest);
    }
  };

  return (
    <>
      <AppBar title="Share your apps" onBack={onDone} />
      <Screen scroll={false} padded={false} footer={<Button title="Done" onPress={onDone} />}>
        <FlashList
          data={own}
          keyExtractor={(a) => a.id}
          extraData={[busy, mine]}
          contentContainerStyle={{ paddingHorizontal: t.space.lg }}
          ListHeaderComponent={
            <View style={{ gap: 4, paddingTop: t.space.xs, paddingBottom: t.space.md }}>
              <Text variant="label" color="onSurfaceVariant">
                Visible to your friends
              </Text>
              <Text variant="hero" style={{ fontVariant: ['tabular-nums'] }}>
                {mine.length} {mine.length === 1 ? 'app' : 'apps'}
              </Text>
              <Text variant="small" color="onSurfaceVariant">
                Tap any app to share or hide it. Friends who already got it keep their copy.
              </Text>
            </View>
          }
          ListEmptyComponent={apps == null ? null : <Text color="onSurfaceVariant">No apps of yours yet. Ask Hatch for one, and it shows up here.</Text>}
          renderItem={({ item: a, index: i }) => {
            const on = up.has(a.id);
            return (
              <Press haptic={false} onPress={() => void toggle(a)} accessibilityLabel={on ? `Stop sharing ${a.name}` : `Share ${a.name}`}>
                <CardRow first={i === 0} last={i === own.length - 1} pad={13}>
                  <View collapsable={false} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: t.space.md, opacity: busy[a.id] ? 0.55 : 1 }}>
                    <AppTile uri={face(a.id, a.iconStamp)} name={a.name} color={a.color} />
                    <Text variant="body" style={{ flex: 1, fontWeight: '500' }} numberOfLines={1}>
                      {a.name}
                    </Text>
                    <View
                      style={{
                        width: 26,
                        height: 26,
                        borderRadius: 13,
                        borderWidth: on ? 0 : 2,
                        borderColor: t.colors.outline,
                        backgroundColor: on ? t.colors.primary : 'transparent',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {on ? <MaterialCommunityIcons name="check" size={16} color={t.colors.onPrimary} /> : null}
                    </View>
                  </View>
                </CardRow>
              </Press>
            );
          }}
        />
      </Screen>
      {problem ? <Toast message={problem} onDismiss={() => setProblem(null)} /> : null}
    </>
  );
}
