// Swapshop: a little shop you keep with friends, where each of you has a plank
// and puts up the Hatch apps you made. Tap one on a friend's plank to get it.
// One group per shop (SPEC 6.6). Records: `shelf`, id `${owner}_${app}`,
// {app, name, color, icon, link, owner, stamp} (logic.ts). Sharing itself is
// Hatch's (share.ts): share.link to put up, device.openUrl to get.
import React from 'react';
import { View, useWindowDimensions } from 'react-native';
import hatch, { type GroupInfo } from 'hatch';
import {
  AppBar,
  Button,
  GroupStart,
  InviteButton,
  Press,
  Screen,
  Text,
  ThemeProvider,
  Toast,
  groupStatus,
  useBack,
  useData,
  useGroup,
  useGroups,
  useHaptics,
  useList,
  useOpenTarget,
  useTheme,
} from '@hatch/kit';
import { AppFace, Awning, Busy, Check, EdgeLabel, Ghost, GetTag, Plank, Standing } from './art';
import { COLLECTION, freshCount, recordId, gotFrom, planks, plural, rows, shelvable, shopLine, staleFields, type LocalApp, type Member, type ShelvedRecord } from './logic';
import { getApp, logProblem, putUp, refresh, takeDown, upProblem } from './share';

/** The app's own colour: the same hex as app.json `color`, the only hex in the app. */
const COLOR = '#D4573B';
const COLS = 4;

export default function Swapshop() {
  return (
    <ThemeProvider seed={COLOR}>
      <Shops />
    </ThemeProvider>
  );
}

// ---- This phone's apps -------------------------------------------------------

/** miniApps.list(), kept fresh: on Hatch's change event, and every few seconds while `watch` is on. */
function useLocalApps(watch: boolean): { apps: LocalApp[] | null; reload: () => void } {
  const [apps, setApps] = React.useState<LocalApp[] | null>(null);
  const reload = React.useCallback(() => {
    hatch.launcher.miniApps
      .list()
      .then((xs) => setApps(xs.map((a) => ({ id: a.id, name: a.name, color: a.color, ready: a.ready, origin: a.origin, iconStamp: a.iconStamp, shareId: a.shareId ?? null }))))
      .catch(() => setApps((a) => a ?? []));
  }, []);
  React.useEffect(() => {
    reload();
    return hatch.launcher.on('miniAppsChanged', reload);
  }, [reload]);
  React.useEffect(() => {
    if (!watch) return;
    // After Get: the app arrives through Hatch's own dialog, outside this app. Timers pause off screen.
    const t = setInterval(reload, 4000);
    return () => clearInterval(t);
  }, [watch, reload]);
  return { apps, reload };
}

// ---- Shops (one group each) ---------------------------------------------------

function Shops() {
  const g = useGroups();
  const target = useOpenTarget();
  const [picked, setPicked] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (target?.group) setPicked(target.group);
  }, [target]);
  const open = g.groups.find((x) => x.id === picked) ?? (g.groups.length === 1 && picked === null ? g.groups[0] : null);
  if (open) return <Shop key={open.id} group={open} back={() => setPicked('')} />;
  return (
    <>
      <AppBar title="Swapshop" />
      <Screen>
        {!g.ready ? null : !g.groups.length ? <FirstRun onStarted={(x) => setPicked(x.id)} /> : <ShopList groups={g.groups} onPick={setPicked} />}
      </Screen>
    </>
  );
}

function FirstRun({ onStarted }: { onStarted: (g: GroupInfo) => void }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.lg }}>
      <Awning />
      <View style={{ gap: t.space.sm, paddingTop: t.space.sm }}>
        <Text variant="display">Swap apps with friends</Text>
        <Text color="onSurfaceVariant">Open a shop, add friends with a QR code, and each of you puts up the apps you made. Tap one on a friend's plank to get it.</Text>
      </View>
      <Plank cols={COLS} cells={[<Ghost key="a" />, <Ghost key="b" height={44} />, <Ghost key="c" />]} labels={[<EdgeLabel key="a" quiet>Yours</EdgeLabel>, <EdgeLabel key="b" quiet>Sam's</EdgeLabel>, <EdgeLabel key="c" quiet>Alex's</EdgeLabel>]} />
      <View style={{ marginHorizontal: -t.space.lg }}>
        <GroupStart placeholder="Our flat" onStarted={onStarted} />
      </View>
    </View>
  );
}

function ShopList({ groups, onPick }: { groups: GroupInfo[]; onPick: (id: string) => void }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.lg, paddingTop: t.space.sm }}>
      {groups.map((x) => (
        <Press key={x.id} onPress={() => onPick(x.id)} accessibilityLabel={`Open ${x.name}`} style={{ borderRadius: t.radius.md, overflow: 'hidden', backgroundColor: t.colors.surfaceContainerLow }}>
          <Awning stripes={11} height={12} bleed={false} />
          <View style={{ padding: t.space.lg, paddingTop: t.space.sm, gap: t.space.xs }}>
            <Text variant="title">{x.name}</Text>
            <Text variant="label" color="onSurfaceVariant">
              {shopLine(x.members, groupStatus(x))}
            </Text>
          </View>
        </Press>
      ))}
      <Text variant="label" color="onSurfaceVariant" style={{ marginTop: t.space.md }}>
        Open another shop
      </Text>
      <View style={{ marginHorizontal: -t.space.lg, marginTop: -t.space.lg }}>
        <GroupStart placeholder="Climbing crew" onStarted={(x) => onPick(x.id)} />
      </View>
    </View>
  );
}

// ---- One shop -----------------------------------------------------------------

function Shop({ group, back }: { group: GroupInfo; back: () => void }) {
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

  // Keep your own records true to your apps: a renamed app, a new icon, a deleted app comes down.
  const synced = React.useRef('');
  React.useEffect(() => {
    if (!ready || !apps) return;
    const key = JSON.stringify([apps.map((a) => [a.id, a.name, a.color, a.iconStamp]), p.mine.map((r) => [r.app, r.name, r.color, r.stamp])]);
    if (key === synced.current) return;
    synced.current = key;
    for (const r of p.mine) {
      const a = apps.find((x) => x.id === r.app && x.origin === 'local');
      if (!a) void takeDown(db, info.me, r.app).catch((e) => logProblem('take down', r.app, e));
      else void refresh(db, info.me, r, a, staleFields(r, a)).catch((e) => logProblem('refresh', r.app, e));
    }
  }, [ready, apps, p.mine]);

  // Stop watching for a got app a few minutes after the last Get.
  React.useEffect(() => {
    if (!waiting) return;
    const t = setTimeout(() => setWaiting(false), 180_000);
    return () => clearTimeout(t);
  }, [waiting]);

  if (choosing) return <Chooser group={info} mine={p.mine} apps={apps} onDone={() => setChoosing(false)} />;
  return (
    <ShopFront
      info={info}
      status={g.status}
      ready={ready}
      p={p}
      apps={apps ?? []}
      back={back}
      onChoose={() => setChoosing(true)}
      onGet={(r) => {
        setWaiting(true);
        void Promise.resolve(getApp(r.link)).catch((e) => logProblem('get', r.app, e)).finally(reload);
      }}
    />
  );
}

/** Which ids were there when the screen first had data: anything newer moves in, the rest is at rest. */
function useSeen(ids: string[], ready: boolean): (id: string) => boolean {
  const seen = React.useRef<Set<string> | null>(null);
  if (ready && !seen.current) seen.current = new Set(ids);
  return (id) => !seen.current || seen.current.has(id);
}

function ShopFront({
  info,
  status,
  ready,
  p,
  apps,
  back,
  onChoose,
  onGet,
}: {
  info: GroupInfo;
  status: string;
  ready: boolean;
  p: ReturnType<typeof planks>;
  apps: LocalApp[];
  back: () => void;
  onChoose: () => void;
  onGet: (r: ShelvedRecord) => void;
}) {
  const t = useTheme();
  useBack(back);
  const fresh = freshCount(p.friends);
  const friends = info.members.filter((m) => m.id !== info.me).length;
  const shelved = p.friends.reduce((n, x) => n + x.items.length, 0);
  const itemsSeen = useSeen([...p.friends.flatMap((x) => x.items), ...p.mine].map((r) => r.id), ready);
  const gotSeen = useSeen(apps.filter((a) => a.shareId).map((a) => a.shareId!), ready);

  return (
    <>
      <AppBar title={info.name} onBack={back} />
      <Screen footer={<Button title={p.mine.length ? 'Change what you put up' : 'Put your apps up'} icon="storefront-outline" variant={p.mine.length ? 'tonal' : 'filled'} onPress={onChoose} />}>
        <Awning />
        <View style={{ gap: t.space.xs, paddingTop: t.space.lg }}>
          {!ready ? (
            <Text variant="label" color="onSurfaceVariant"> </Text>
          ) : friends === 0 ? (
            <>
              <Text variant="label" color="onSurfaceVariant">
                Just you so far
              </Text>
              <Text variant="display">Bring a friend in</Text>
            </>
          ) : shelved === 0 ? (
            <>
              <Text variant="label" color="onSurfaceVariant">
                On your friends' planks
              </Text>
              <Text variant="display">Nothing up yet</Text>
            </>
          ) : fresh > 0 ? (
            <>
              <Text variant="label" color="onSurfaceVariant">
                New to you
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: t.space.sm }}>
                <Text variant="hero" color="primary" style={{ fontVariant: ['tabular-nums'] }}>
                  {String(fresh)}
                </Text>
                <Text variant="title" color="onSurfaceVariant" style={{ flexShrink: 1 }}>
                  {fresh === 1 ? 'app to try' : 'apps to try'}
                </Text>
              </View>
            </>
          ) : (
            <>
              <Text variant="label" color="onSurfaceVariant">
                On your friends' planks
              </Text>
              <Text variant="display">You have them all</Text>
            </>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: t.space.sm, marginTop: t.space.xs }}>
            <Text color="onSurfaceVariant" style={{ flexGrow: 1, flexShrink: 1, minWidth: 160 }}>
              {friends === 0 ? 'They scan a QR code with Hatch and they are in.' : `${shopLine(info.members.map((m) => ({ ...m, me: m.id === info.me })), status)}.`}
            </Text>
            <InviteButton groupId={info.id} variant={friends === 0 ? 'tonal' : 'text'} title="Add a friend" />
          </View>
        </View>

        <View style={{ gap: t.space.xl, marginTop: t.space.xl }}>
          {friends === 0 && ready ? (
            <Shelf title="Your friends' planks" line="Their plank goes up here, with the apps they made.">
              <Plank cols={COLS} cells={[<Ghost key="a" />, <Ghost key="b" height={44} />, <Ghost key="c" />]} labels={[]} />
            </Shelf>
          ) : null}

          {p.friends.map((x) => (
            <Shelf key={x.member.id} title={x.member.name} line={x.fresh ? `${plural(x.items.length, 'app', 'apps')}, ${x.fresh} new to you` : plural(x.items.length, 'app', 'apps')}>
              {rows(x.items, COLS).map((row, i) => (
                <Plank
                  key={i}
                  cols={COLS}
                  cells={row.map((r) => {
                    const got = gotFrom(r.link, apps);
                    return (
                      <Press
                        key={r.id}
                        onPress={() => (got ? hatch.app.openApp(got.id) : onGet(r))}
                        accessibilityLabel={got ? `Open ${r.name}, you have it` : `Get ${r.name} from ${x.member.name}`}
                      >
                        <Standing fresh={!itemsSeen(r.id)} badge={got ? <Check pop={!gotSeen(got.shareId!)} /> : <GetTag />}>
                          <AppFace uri={r.icon} name={r.name} color={r.color} />
                        </Standing>
                      </Press>
                    );
                  })}
                  labels={row.map((r) => (
                    <EdgeLabel key={r.id}>{r.name}</EdgeLabel>
                  ))}
                />
              ))}
            </Shelf>
          ))}

          {ready ? (
            <Shelf title="Your plank" line={p.mine.length ? `${plural(p.mine.length, 'app', 'apps')} up. Friends can get ${p.mine.length === 1 ? 'it' : 'them'}.` : 'Nothing up yet. Pick the apps you want friends to see.'}>
              {p.mine.length ? (
                rows(p.mine, COLS).map((row, i) => (
                  <Plank
                    key={i}
                    cols={COLS}
                    cells={row.map((r) => (
                      <Press key={r.id} onPress={() => hatch.app.openApp(r.app)} accessibilityLabel={`Open ${r.name}`}>
                        <Standing fresh={!itemsSeen(r.id)}>
                          <AppFace uri={hatch.launcher.miniApps.icon(r.app, 168) ?? r.icon} name={r.name} color={r.color} />
                        </Standing>
                      </Press>
                    ))}
                    labels={row.map((r) => (
                      <EdgeLabel key={r.id}>{r.name}</EdgeLabel>
                    ))}
                  />
                ))
              ) : (
                <Press onPress={onChoose} haptic="tap" accessibilityLabel="Put your apps up">
                  <Plank cols={COLS} cells={[<Ghost key="a" />, <Ghost key="b" />, <Ghost key="c" />]} labels={[]} />
                </Press>
              )}
            </Shelf>
          ) : null}
        </View>
      </Screen>
    </>
  );
}

/** A person's name over their plank (or planks), with one quiet line. */
function Shelf({ title, line, children }: { title: string; line: string; children: React.ReactNode }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.xs }}>
      <Text variant="title">{title}</Text>
      <Text variant="label" color="onSurfaceVariant">
        {line}
      </Text>
      <View style={{ gap: t.space.lg, marginTop: t.space.xs }}>{children}</View>
    </View>
  );
}

// ---- Choosing what goes up ------------------------------------------------------

function Chooser({ group, mine, apps, onDone }: { group: GroupInfo; mine: ShelvedRecord[]; apps: LocalApp[] | null; onDone: () => void }) {
  const t = useTheme();
  const h = useHaptics();
  const db = useData(group.id);
  const { width } = useWindowDimensions();
  useBack(onDone);
  const [busy, setBusy] = React.useState<Record<string, true>>({});
  const [problem, setProblem] = React.useState<string | null>(null);
  const own = shelvable(apps ?? []);
  const up = new Set(mine.map((r) => r.app));
  const seen = useSeen(mine.map((r) => r.id), apps != null);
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

  // What stands on the plank: what is up, then what is going up now.
  const going = own.filter((a) => busy[a.id] && !up.has(a.id));
  const standing = [...mine.map((r) => ({ key: r.id, id: r.app, name: r.name, color: r.color, icon: face(r.app) ?? r.icon, busy: !!busy[r.app], fresh: !seen(r.id) })), ...going.map((a) => ({ key: `going_${a.id}`, id: a.id, name: a.name, color: a.color, icon: face(a.id), busy: true, fresh: false }))];
  const cell = Math.floor((width - 2 * t.space.lg) / COLS);

  return (
    <>
      <AppBar title="Your plank" onBack={onDone} />
      <Screen footer={<Button title="Done" onPress={onDone} />}>
        <View style={{ gap: t.space.xs, paddingTop: t.space.sm }}>
          <Text variant="label" color="onSurfaceVariant">
            Up in {group.name}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: t.space.sm }}>
            <Text variant="hero" color="primary" style={{ fontVariant: ['tabular-nums'] }}>
              {String(mine.length)}
            </Text>
            <Text variant="title" color="onSurfaceVariant" style={{ flexShrink: 1 }}>
              {mine.length === 1 ? 'app' : 'apps'}
            </Text>
          </View>
          <Text color="onSurfaceVariant">Tap an app to put it up or take it down. Friends who got it keep their copy.</Text>
        </View>

        <View style={{ gap: t.space.lg, marginTop: t.space.xl }}>
          {standing.length ? (
            rows(standing, COLS).map((row, i) => (
              <Plank
                key={i}
                cols={COLS}
                cells={row.map((s) => (
                  <Standing key={s.key} fresh={s.fresh} busy={s.busy} badge={s.busy ? <Busy /> : undefined}>
                    <AppFace uri={s.icon} name={s.name} color={s.color} dim={s.busy} />
                  </Standing>
                ))}
                labels={row.map((s) => (
                  <EdgeLabel key={s.key} quiet={s.busy}>
                    {s.busy && !up.has(s.id) ? 'Going up' : s.name}
                  </EdgeLabel>
                ))}
              />
            ))
          ) : (
            <Plank cols={COLS} cells={[<Ghost key="a" />, <Ghost key="b" />, <Ghost key="c" />]} labels={[]} />
          )}
        </View>

        <Text variant="label" color="onSurfaceVariant" style={{ marginTop: t.space.xl, marginBottom: t.space.sm }}>
          Your apps
        </Text>
        {apps == null ? null : !own.length ? (
          <Text color="onSurfaceVariant">No apps of yours yet. Ask Hatch for one, and it shows up here.</Text>
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -t.space.xs }}>
            {own.map((a) => {
              const on = up.has(a.id);
              return (
                <Press
                  key={a.id}
                  haptic={false}
                  onPress={() => void toggle(a)}
                  accessibilityLabel={on ? `Take ${a.name} down` : `Put ${a.name} up`}
                  style={{ width: cell, alignItems: 'center', paddingVertical: t.space.sm, gap: t.space.xs }}
                >
                  <View>
                    <AppFace uri={face(a.id)} name={a.name} color={a.color} dim={!!busy[a.id]} />
                    {on ? (
                      <View style={{ position: 'absolute', top: -6, right: -8 }}>
                        <Check pop={!seen(recordId(group.me, a.id))} />
                      </View>
                    ) : null}
                  </View>
                  <Text variant="label" color={on ? 'primary' : 'onSurface'} style={{ textAlign: 'center', paddingHorizontal: 2 }}>
                    {a.name}
                  </Text>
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
