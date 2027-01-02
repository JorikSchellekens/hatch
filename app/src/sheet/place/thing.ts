// What the place knows about a thing: its icon and name, its past, what it is doing. Read once more when hatchd
// says that something changed; what was read last time stands there at once.
import React from 'react';
import type { LauncherItem } from '@hatch/kit';
import HatchRuntime from '../../../../modules/hatch-runtime';
import * as engine from '../../engine/client';
import { shallowEqual } from '../../engine/select';
import { useEngineSlice } from '../../engine/useEngine';
import { on as onBus } from '../../runtime/bus';
import { readHatchFile } from '../../runtime/hatchFiles';
import { watchMiniApps } from '../../runtime/launcher';
import { useHomeApps } from '../apps';
import { doingOf, ofTurn, type Doing } from './doing';
import { lifeOf } from './life';

type Mini = Extract<LauncherItem, { type: 'mini' }>;

/** The thing as home shows it, or, inside an app or before home knows it, as the phone has it. */
export function useThing(appId: string | null, name: string): Mini | null {
  const home = useHomeApps()?.items.find((i): i is Mini => i.type === 'mini' && i.id === appId);
  const [own, setOwn] = React.useState<Mini | null>(null);
  const known = !!home;
  React.useEffect(() => {
    if (!appId || known) return;
    let gone = false;
    const read = () =>
      HatchRuntime.listApps().then((apps) => {
        const a = apps.find((x) => x.id === appId);
        if (gone || !a) return;
        let m: { name?: unknown; color?: unknown } = {};
        try {
          m = JSON.parse(a.manifest ?? '{}');
        } catch {}
        setOwn({ type: 'mini', key: `mini:${appId}`, id: appId, label: typeof m.name === 'string' ? m.name : name, color: typeof m.color === 'string' ? m.color : null, ready: a.hasBundle, iconStamp: a.iconStamp });
      }, () => {});
    void read();
    watchMiniApps();
    const off = onBus('home:miniAppsChanged', (id: string | null) => (id === appId || id === null) && void read());
    return () => {
      gone = true;
      off();
    };
  }, [appId, name, known]);
  return home ?? (own?.id === appId ? own : null);
}

type Past = { items: engine.HistoryItem[]; waiting: engine.WaitingUpdate | null };
const pasts = new Map<string, Past>();
const TELLS = ['done', 'error', 'restored', 'summary', 'appCreated', 'defaultRetried'];

/** Its history, newest first. Null until it was read for the first time. */
export function usePast(appId: string | null, name: string) {
  const [, again] = React.useReducer((n: number) => n + 1, 0);
  const [trying, setTrying] = React.useState(false);
  React.useEffect(() => {
    if (!appId) return;
    let gone = false;
    const read = () =>
      engine.historyFull(appId).then((r) => {
        if (!r || gone) return;
        pasts.set(appId, r);
        again();
      });
    void read();
    const off = engine.onMessage((m) => {
      if (!TELLS.includes(m.type) || !(m.appId === appId || (Array.isArray(m.apps) && m.apps.includes(appId)))) return;
      if (m.type === 'defaultRetried') setTrying(false);
      setTimeout(read, 100);
    });
    return () => {
      gone = true;
      off();
    };
  }, [appId]);
  const past = appId ? pasts.get(appId) ?? null : null;
  const life = React.useMemo(() => (past && appId ? lifeOf(past.items, [appId, name]) : null), [past, appId, name]);
  return {
    life,
    waiting: past?.waiting ?? null,
    trying,
    retry: () => {
      if (!appId) return;
      setTrying(true);
      engine.retryDefault(appId);
    },
  };
}

/** What it is doing. A new thing has only its turn at first; its id comes with that. */
export function useDoing(appId: string | null, requestId?: string): { doing: Doing; turn: engine.Turn | null } {
  const s = useEngineSlice(
    (st) => ({ turns: st.turns, status: st.appStatus, fix: appId ? engine.updateFixOf(appId, st) : null }),
    [appId],
    shallowEqual
  );
  const turn = (requestId && s.turns.find((t) => t.requestId === requestId)) || null;
  return { doing: appId ? doingOf({ appId, ...s }) : turn ? ofTurn(turn) : { is: 'still' }, turn };
}

/**
 * An old icon in colours of its own: how this phone shows it. Null for every other icon. The drawing itself never
 * changes (hatchd glyph.mjs), so both ways are always there.
 */
export function useIconLook(appId: string | null, stamp: string | undefined): { look: 'lens' | 'own'; turnTo(look: 'lens' | 'own'): void } | null {
  const [asked, setAsked] = React.useState<'lens' | 'own' | null>(null);
  const kept = React.useMemo(() => {
    void stamp;
    if (!appId) return null;
    try {
      const now = JSON.parse(readHatchFile('HatchPlace', appId, 'glyph.json') ?? 'null') as { src?: string; mode?: string; ok?: boolean } | null;
      const looks = JSON.parse(readHatchFile('HatchPlace', appId, 'icon-look.json') ?? 'null') as Record<string, 'lens' | 'own'> | null;
      return now?.ok && now.mode === 'full' && now.src ? looks?.[now.src] ?? null : null;
    } catch {
      return null;
    }
  }, [appId, stamp, asked]);
  if (!appId || !kept) return null;
  return {
    look: asked ?? kept,
    turnTo: (look) => {
      setAsked(look);
      void engine.iconLook(appId, look).then(() => setAsked(null));
    },
  };
}
