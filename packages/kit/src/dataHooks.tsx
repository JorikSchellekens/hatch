// React side of the data layer (SPEC 6.6): useData, useList, useRecord,
// useTotals, useGroups, useGroup, useOpenTarget, InviteQr.
import React from 'react';
import Svg, { Path, Rect } from 'react-native-svg';
import { useAppId } from './app';
import {
  data,
  groups as groupsOf,
  groupStatus,
  onGroupEvent,
  watchList,
  watchRecord,
  watchTotals,
  type DataRecord,
  type Db,
  type GroupInfo,
  type Groups,
  type ListState,
  type PageOpts,
  type Totals,
  type TotalsOpts,
} from './records';
import { onOpen, openTargetOf, type OpenTarget } from './openTarget';

/** Where a hook reads: the personal scope (default), a group, or another app's personal records. */
export type ScopeOpts = {
  /** A group id. Present but null (no group picked yet): the hook stays empty. */
  group?: string | null;
  /** Another app's personal records (the owner is asked once). */
  app?: string;
};

const scopeOf = (o?: ScopeOpts) => (o?.app ? { app: o.app } : o?.group ?? null);
const waiting = (o?: ScopeOpts) => !!o && 'group' in o && !o.group;

/** The data of this app: the personal scope, or a group (`useData(groupId)`), or `{app}` for another app's. */
export function useData(scope?: string | { app: string } | null): Db {
  const appId = useAppId();
  const key = typeof scope === 'object' && scope ? 'app:' + scope.app : scope ?? '';
  return React.useMemo(() => data(appId, scope), [appId, key]);
}

const EMPTY: ListState<any> = { items: [], ready: false, error: null, hasMore: false };

/**
 * A live, cached page of a collection: newest first by default, `limit` at a
 * time (50). loadMore() adds the next page. Writes from this phone show at
 * once; writes from other devices arrive by themselves.
 */
export function useList<T = Record<string, unknown>>(collection: string, opts?: PageOpts & ScopeOpts): ListState<T> & { loadMore(): Promise<void>; refresh(): Promise<void> } {
  const appId = useAppId();
  const skip = waiting(opts);
  const scope = scopeOf(opts);
  const sk = typeof scope === 'object' && scope ? 'app:' + scope.app : scope ?? '';
  const w = React.useMemo(
    () => (skip ? null : watchList(appId, scope, collection, { order: opts?.order, limit: opts?.limit, prefix: opts?.prefix })),
    [appId, sk, skip, collection, opts?.order, opts?.limit, opts?.prefix]
  );
  const state = React.useSyncExternalStore(
    React.useCallback((fn: () => void) => (w ? w.subscribe(fn) : () => {}), [w]),
    () => (w ? w.state() : EMPTY)
  );
  return { ...(state as ListState<T>), loadMore: () => w?.more() ?? Promise.resolve(), refresh: () => w?.reload() ?? Promise.resolve() };
}

/** One record, live. `record` is null while loading and when there is none (`ready` tells which). */
export function useRecord<T = Record<string, unknown>>(collection: string, id: string | null, opts?: ScopeOpts): { record: DataRecord<T> | null; ready: boolean } {
  const appId = useAppId();
  const skip = waiting(opts) || !id;
  const scope = scopeOf(opts);
  const sk = typeof scope === 'object' && scope ? 'app:' + scope.app : scope ?? '';
  const w = React.useMemo(() => (skip ? null : watchRecord(appId, scope, collection, id!)), [appId, sk, skip, collection, id]);
  const [, bump] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => (w ? w.subscribe(bump) : undefined), [w]);
  return { record: (w?.current() as DataRecord<T> | null) ?? null, ready: !!w && w.loaded() };
}

/**
 * Count and sums of a collection's number fields: one stored total kept by the
 * engine, or a time window (`since`, e.g. the start of today). Never a scan.
 */
export function useTotals(collection: string, opts?: TotalsOpts & ScopeOpts): Totals & { ready: boolean } {
  const appId = useAppId();
  const skip = waiting(opts);
  const scope = scopeOf(opts);
  const sk = typeof scope === 'object' && scope ? 'app:' + scope.app : scope ?? '';
  const since = opts?.since instanceof Date ? opts.since.getTime() : opts?.since;
  const until = opts?.until instanceof Date ? opts.until.getTime() : opts?.until;
  const where = opts?.where ? JSON.stringify(opts.where) : '';
  const w = React.useMemo(
    () => (skip ? null : watchTotals(appId, scope, collection, { since, until, where: opts?.where })),
    [appId, sk, skip, collection, since, until, where]
  );
  const [, bump] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => (w ? w.subscribe(bump) : undefined), [w]);
  const v = w?.state().value;
  return { count: v?.count ?? 0, sum: v?.sum ?? {}, capped: v?.capped ?? false, ready: !!v };
}

/** This app's groups, live (one app can have many: a chat per circle of friends), those the person was taken out of last. Plus the group calls. */
export function useGroups(): Groups & { groups: GroupInfo[]; ready: boolean; error: string | null } {
  const appId = useAppId();
  const api = React.useMemo(() => groupsOf(appId), [appId]);
  const [state, setState] = React.useState<{ groups: GroupInfo[]; ready: boolean; error: string | null }>({ groups: [], ready: false, error: null });
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => onGroupEvent((e) => (e.type === 'members' || e.type === 'joined' || e.type === 'moved' || e.type === 'status' ? setTick((t) => t + 1) : undefined)), []);
  React.useEffect(() => {
    let live = true;
    api.list().then(
      (groups) => live && setState({ groups: [...groups.filter((g) => !g.removed), ...groups.filter((g) => g.removed)], ready: true, error: null }),
      (e) => live && setState((s) => ({ ...s, ready: true, error: String(e?.message ?? e) }))
    );
    return () => {
      live = false;
    };
  }, [api, tick]);
  const wrap = <A extends unknown[], R>(f: (...a: A) => Promise<R>) => async (...a: A) => {
    const r = await f(...a);
    setTick((t) => t + 1);
    return r;
  };
  return { ...api, create: wrap(api.create), join: wrap(api.join), leave: wrap(api.leave), rename: wrap(api.rename), remove: wrap(api.remove), setRole: wrap(api.setRole), ...state };
}

/** One group, live: members, who is online, and a status line ("3 of 5 here now"). */
export function useGroup(groupId: string | null): { info: GroupInfo | null; status: string } {
  const appId = useAppId();
  const api = React.useMemo(() => groupsOf(appId), [appId]);
  const [info, setInfo] = React.useState<GroupInfo | null>(null);
  const [now, setNow] = React.useState(() => Date.now());
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => onGroupEvent((e) => (e.group === groupId ? setTick((t) => t + 1) : undefined)), [groupId]);
  React.useEffect(() => {
    if (!groupId) return setInfo(null);
    let live = true;
    api.info(groupId).then((i) => live && setInfo(i), () => live && setInfo(null));
    return () => {
      live = false;
    };
  }, [api, groupId, tick]);
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  return { info, status: groupStatus(info, now) };
}

/**
 * What Hatch opened this app for: an invite that was joined ({group}), a
 * notification tap ({group?, collection, id}) or something shared to it
 * ({share}). A new object each time; null when opened from the home screen.
 */
export function useOpenTarget(): OpenTarget | null {
  const appId = useAppId();
  const [t, setT] = React.useState<OpenTarget | null>(() => openTargetOf(appId));
  React.useEffect(() => onOpen(appId, setT), [appId]);
  return t;
}

/** An invite link drawn as a QR code (from groups.invite()). */
export function InviteQr({ qr, size = 220, color = '#000', background = '#fff' }: { qr: { path: string; size: number }; size?: number; color?: string; background?: string }) {
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${qr.size} ${qr.size}`}>
      <Rect x={0} y={0} width={qr.size} height={qr.size} fill={background} />
      <Path d={qr.path} fill={color} />
    </Svg>
  );
}
