// Swapshop: share apps with friends, no server and no "groups" to manage.
// Automatically opens your single Swapshop; just tap Add friend, browse what
// friends made, and tap Get. Sharing itself is Hatch's (share.link + openUrl).
import React from 'react';
import { Image, View } from 'react-native';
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
  gotFrom,
  peopleLine,
  planks,
  shelvable,
  staleFields,
  type LocalApp,
  type Member,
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

function useLocalApps(watch: boolean): { apps: LocalApp[] | null; reload: () => void } {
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
  React.useEffect(() => {
    if (!watch) return;
    const t = setInterval(reload, 4000);
    return () => clearInterval(t);
  }, [watch, reload]);
  return { apps, reload };
}

// ---- Single-shop root (no group picker) --------------------------------------

function Root() {
  const g = useGroups();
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
            <Text color="onSurfaceVariant">Getting Swapshop ready...</Text>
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
  const [waiting, setWaiting] = React.useState(false);
  const { apps, reload } = useLocalApps(waiting);
  const members: Member[] = info.members.map((m) => ({ id: m.id, name: m.name, me: m.id === info.me }));
  const ready = list.ready && apps != null;
  const p = planks(list.items, members, apps ?? []);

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

  React.useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setWaiting(false), 180_000);
    return () => clearTimeout(timer);
  }, [waiting]);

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
        setWaiting(true);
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
  const haptics = useHaptics();
  const fresh = freshCount(p.friends);
  const friendCount = info.members.filter((m) => m.id !== info.me).length;
  const totalFriendApps = p.friends.reduce((n, x) => n + x.items.length, 0);
  const face = (id: string) => hatch.launcher.miniApps.icon(id, 168);

  return (
    <>
      <AppBar title="Swapshop" />
      <Screen
        footer={
          <Button
            title={p.mine.length ? `Manage your ${p.mine.length} shared ${p.mine.length === 1 ? 'app' : 'apps'}` : 'Share your apps'}
            variant={p.mine.length ? 'tonal' : 'filled'}
            onPress={onChoose}
          />
        }
      >
        {/* Clean editorial hero */}
        <View style={{ gap: 4, paddingTop: t.space.xs }}>
          <Text variant="label" color="onSurfaceVariant">
            {!ready ? ' ' : friendCount === 0 ? 'Friends' : fresh > 0 ? 'New from friends' : 'Up to date'}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: t.space.sm, flexWrap: 'wrap' }}>
            <Text variant="hero" style={{ fontVariant: ['tabular-nums'] }} numberOfLines={1} adjustsFontSizeToFit>
              {!ready ? ' ' : friendCount === 0 ? 'Add a friend' : fresh > 0 ? `${fresh} new` : `${totalFriendApps} apps`}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
            <Text variant="small" color="onSurfaceVariant" style={{ flex: 1 }}>
              {friendCount === 0
                ? 'Share a link or QR code to trade apps directly.'
                : `${peopleLine(info.members.map((m) => ({ id: m.id, name: m.name, me: m.id === info.me })))} · ${status}`}
            </Text>
            <InviteButton groupId={info.id} variant="text" />
          </View>
        </View>

        {/* Friends' apps as clean App Store-style cards */}
        {p.friends.map((f) => (
          <View key={f.member.id} style={{ gap: t.space.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' }}>
              <Text variant="label" color="onSurfaceVariant">
                {f.member.name}
              </Text>
              <Text variant="small" color="onSurfaceVariant">
                {f.items.length} {f.items.length === 1 ? 'app' : 'apps'}
              </Text>
            </View>
            <View
              style={{
                backgroundColor: t.colors.surfaceContainerLow,
                borderRadius: t.radius.md,
                borderWidth: 1,
                borderColor: t.colors.outlineVariant,
                overflow: 'hidden',
              }}
            >
              {f.items.map((r, i) => {
                const got = !!gotFrom(r.link, apps);
                return (
                  <Appear key={r.id} index={i}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: t.space.md,
                        paddingHorizontal: t.space.lg,
                        paddingVertical: 13,
                        borderTopWidth: i === 0 ? 0 : 1,
                        borderTopColor: t.colors.outlineVariant,
                      }}
                    >
                      <AppTile uri={r.icon} name={r.name} color={r.color} />
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text variant="body" style={{ fontWeight: '600' }} numberOfLines={1}>
                          {r.name}
                        </Text>
                        <Text variant="small" color="onSurfaceVariant" numberOfLines={1}>
                          {got ? 'On your phone' : `Made by ${f.member.name}`}
                        </Text>
                      </View>
                      {got ? (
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
                      ) : (
                        <Press
                          onPress={() => {
                            haptics.tap();
                            onGet(r);
                          }}
                          accessibilityLabel={`Get ${r.name}`}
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
                      )}
                    </View>
                  </Appear>
                );
              })}
            </View>
          </View>
        ))}

        {/* Your shared apps summary */}
        {p.mine.length ? (
          <View style={{ gap: t.space.sm }}>
            <Text variant="label" color="onSurfaceVariant">
              Shared by you
            </Text>
            <View
              style={{
                backgroundColor: t.colors.surfaceContainerLow,
                borderRadius: t.radius.md,
                borderWidth: 1,
                borderColor: t.colors.outlineVariant,
                overflow: 'hidden',
              }}
            >
              {p.mine.map((r, i) => (
                <View
                  key={r.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: t.space.md,
                    paddingHorizontal: t.space.lg,
                    paddingVertical: 12,
                    borderTopWidth: i === 0 ? 0 : 1,
                    borderTopColor: t.colors.outlineVariant,
                  }}
                >
                  <AppTile uri={face(r.app) ?? r.icon} name={r.name} color={r.color} />
                  <Text variant="body" style={{ flex: 1, fontWeight: '500' }} numberOfLines={1}>
                    {r.name}
                  </Text>
                  <Text variant="small" color="onSurfaceVariant">
                    Live
                  </Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </Screen>
    </>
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
  const own = shelvable(apps ?? []);
  const up = new Set(mine.map((r) => r.app));
  const face = (id: string) => hatch.launcher.miniApps.icon(id, 168);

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
      <Screen footer={<Button title="Done" onPress={onDone} />}>
        <View style={{ gap: 4, paddingTop: t.space.xs }}>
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

        {apps == null ? null : !own.length ? (
          <Text color="onSurfaceVariant">No apps of yours yet. Ask Hatch for one, and it shows up here.</Text>
        ) : (
          <View
            style={{
              backgroundColor: t.colors.surfaceContainerLow,
              borderRadius: t.radius.md,
              borderWidth: 1,
              borderColor: t.colors.outlineVariant,
              overflow: 'hidden',
            }}
          >
            {own.map((a, i) => {
              const on = up.has(a.id);
              const working = !!busy[a.id];
              return (
                <Press
                  key={a.id}
                  haptic={false}
                  onPress={() => void toggle(a)}
                  accessibilityLabel={on ? `Stop sharing ${a.name}` : `Share ${a.name}`}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: t.space.md,
                    paddingHorizontal: t.space.lg,
                    paddingVertical: 13,
                    borderTopWidth: i === 0 ? 0 : 1,
                    borderTopColor: t.colors.outlineVariant,
                    opacity: working ? 0.55 : 1,
                  }}
                >
                  <AppTile uri={face(a.id)} name={a.name} color={a.color} />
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
                </Press>
              );
            })}
          </View>
        )}
      </Screen>
      {problem ? <Toast message={problem} onDismiss={() => setProblem(null)} /> : null}
    </>
  );
}
