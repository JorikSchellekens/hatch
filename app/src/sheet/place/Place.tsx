// A thing's place: how it looks now and how it looked before, what is going on, and everything that belongs to it
// (design/next/SYSTEM.md 10). The same page while it is made, when it is ready, and in trouble. On home's sheet or
// over the field inside an app: it does not know which (talk/nav.ts).
import React from 'react';
import { Image, StyleSheet, View, useWindowDimensions, type HostInstance } from 'react-native';
import { Icon, launchItem, useHaptics, useIconUri, type LauncherItem } from '@hatch/kit';
import { HatchGrants, HatchShare } from '../../../../modules/hatch-runtime/sharing';
import * as engine from '../../engine/client';
import { hasSnap, snapUri } from '../../bar/snaps';
import { timeOf } from '../../bar/view';
import { S } from '../../strings';
import { useHomeApps } from '../apps';
import { useSheetInk } from '../ink';
import { definePage } from '../page';
import { First } from '../PageSlot';
import { Buttons, Do, Group, Line, Say, useLarge } from '../parts';
import { useNav } from '../talk/nav';
import { PLACE } from '../tokens';
import { ofTurn, stepsOf, type Again, type Doing } from './doing';
import { dateOf, openAt, whenOf, type Version } from './life';
import { AutosPage, usePeople, useAutos, PeoplePage, SendPage, UsesPage } from './belongs';
import { SaidPage } from './Said';
import { Strip } from './Strip';
import { useDoing, useIconLook, usePast, useThing } from './thing';

export type Place = {
  /** Null for a new thing until hatchd has given it an id: then `requestId` is the turn that makes it. */
  appId: string | null;
  requestId?: string;
  name: string;
  /** The window whose bar says what happens: null on home, the app inside itself. */
  from: string | null;
  /** The version to open at: a change, or last night's. */
  at?: { commit?: string; since?: number };
};

/** Change something in it by saying so. One from somebody else is locked: Android asks first (Unlock.kt). */
export async function changeThing(appId: string, words: string, from: string | null) {
  if (HatchGrants.receivedInfo(appId) !== null && !(await HatchGrants.unlock(appId).catch(() => false))) return;
  engine.change(appId, words, from);
}

function Body({ appId: first, requestId, name: called, from, at }: Place) {
  const nav = useNav();
  const h = useHaptics();
  const { fontScale } = useWindowDimensions();
  // The turn that makes it. The bar lets one that went wrong go after a while; its words stay here, to try again.
  const [asking, setAsking] = React.useState(requestId);
  const running = useDoing(null, asking).turn;
  const last = React.useRef(running);
  if (running) last.current = running;
  const asked = running ?? (last.current?.phase === 'error' || last.current?.phase === 'needs' ? last.current : null);
  const [appId, setAppId] = React.useState(first);
  if (!appId && asked?.appId && asked.appId !== 'home') setAppId(asked.appId);
  // It was only a question, or it was stopped before there was anything: there is no thing here.
  const nothing = !appId && !!asking && (!asked || asked.phase === 'done');
  React.useEffect(() => {
    if (nothing) nav.close();
  }, [nothing]); // eslint-disable-line react-hooks/exhaustive-deps

  const large = useLarge();
  const own = useDoing(appId).doing;
  const doing = appId || !asked ? own : ofTurn(asked);
  const thing = useThing(appId, called);
  const name = thing?.label ?? asked?.name ?? called;
  const { life, waiting, trying, retry } = usePast(appId, name);
  const versions = life?.versions ?? [];
  const [i, setI] = React.useState(0);
  // Where it was asked to open, once its past is known; from then on a new version stands in the middle.
  const newest = versions[0]?.commit ?? null;
  const seen = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!newest || seen.current === newest) return;
    setI(seen.current ? 0 : openAt(versions, at));
    seen.current = newest;
  }, [newest]); // eslint-disable-line react-hooks/exhaustive-deps
  const now = Math.min(i, Math.max(0, versions.length - 1));
  const here = versions[now];
  const busy = doing.is === 'making' || doing.is === 'changing';
  const making = doing.is === 'making';

  const shots = versions.length && !making
    ? versions.map((v) => ({ key: v.commit, uri: appId && v.shot && hasSnap(appId, v.shot) ? snapUri(appId, v.shot) : null, words: `${lineOf(v)}. ${dateOf(v.time, Date.now())}` }))
    : [{ key: 'new', uri: null, words: name }];
  const face = <Face item={thing} name={name} size={PLACE.icon} />;
  const goBack = (v: Version) => {
    if (!appId) return;
    h.tap();
    engine.restoreTo(appId, v.commit, { from, kind: 'goBack', doneText: `${S.placeBackTo(whenOf(v.time, Date.now()))}.` });
  };
  const undo = (v: Version) => {
    if (!appId) return;
    h.tap();
    engine.restoreTo(appId, `${v.commit}^`, { from, kind: 'undo', doneText: S.undone(name) });
  };

  return (
    <>
      <First>
        <Top thing={thing} face={face} name={name} second={stateLine(doing, versions[0], appId)} end={<Main doing={doing} thing={thing} from={from} onAgain={setAsking} />} />
        {doing.is === 'asks' && doing.turn.choose ? (
          <View style={styles.question}>
            <Say accessibilityLiveRegion="polite">{doing.turn.choose.question}</Say>
            <Buttons>
              {doing.turn.choose.options.map((o, n) => <Do key={o.pick} word={o.label} quiet={n > 0} onPress={() => engine.answer(doing.turn, o.pick)} />)}
            </Buttons>
          </View>
        ) : null}
        <Strip shots={shots} at={now} onAt={setI} blank={face} pale={making} />
        {/* As high as the longest it can say, so nothing moves when it says something else. */}
        <View style={[styles.caption, large && styles.under, { minHeight: CAPTION * Math.max(1, fontScale) }]}>
          {making ? (
            <Made doing={doing} asked={asked?.text || here?.asked || null} />
          ) : !appId && asked?.text ? (
            <View style={styles.fill}>
              <Say>{S.placeNotYet}</Say>
              <Say kind="second" soft lines={3}>{S.historyAsked(asked.text)}</Say>
            </View>
          ) : here ? (
            <>
              <View style={large ? null : styles.fill}>
                <Say lines={large ? 4 : 2}>{lineOf(here)}</Say>
                <Say kind="second" soft lines={large ? 4 : 2}>{[dateOf(here.time, Date.now()), here.auto ? here.why ?? S.historyOvernight : here.asked && here.asked !== here.line ? S.historyAsked(here.asked) : null].filter(Boolean).join(' · ')}</Say>
              </View>
              {busy ? null : now > 0 ? (
                <View><Do word={S.sheetGoBack} quiet small onPress={() => goBack(here)} /></View>
              ) : versions.length > 1 ? (
                <View><Do word={S.undo} quiet small onPress={() => undo(here)} /></View>
              ) : null}
            </>
          ) : null}
        </View>
      </First>
      {appId && thing && !making ? <Belongs appId={appId} name={name} thing={thing} from={from} said={life?.said.filter((s) => s.asked).length ?? 0} /> : null}
      {waiting ? (
        <Group>
          <Say kind="second" soft>{S.historyUpdateWaiting}</Say>
          {waiting.reason ? <Say kind="second" soft selectable lines={6}>{S.historyUpdateWhy(waiting.reason)}</Say> : null}
          <Buttons><Do word={trying ? S.historyUpdateTrying : S.historyUpdateTry} quiet onPress={() => !trying && retry()} /></Buttons>
        </Group>
      ) : null}
    </>
  );
}

const lineOf = (v: Version) => (v.how === 'back' ? (v.of ? S.placeBackTo(whenOf(v.of, Date.now())) : S.placeBackOlder) : v.line || S.placeFirst);

function stateLine(doing: Doing, newest: Version | undefined, appId: string | null): string {
  switch (doing.is) {
    case 'making':
      return stepsOf(doing, S.placeStarting).now;
    case 'changing':
      return doing.now ? stepsOf(doing, S.placeStarting).now : S.placeChanging;
    case 'asks':
      return S.placeAsks;
    case 'signin':
      return S.placeSignIn;
    case 'waits': {
      const time = timeOf(doing.until);
      return time ? S.needsLimit(time) : S.needsLimitNoTime;
    }
    case 'snag':
      return S.placeSnag;
  }
  if (!newest) {
    const who = appId ? HatchGrants.receivedInfo(appId)?.from : null;
    return who ? S.placeFrom(who) : ' ';
  }
  const when = whenOf(newest.time, Date.now());
  return newest.how === 'made' ? S.placeMade(when) : newest.how === 'back' ? S.placeWentBack(when) : S.placeChanged(when);
}

function Top({ face, name, second, end }: { thing: LauncherItem | null; face: React.ReactNode; name: string; second: string; end: React.ReactNode }) {
  const large = useLarge();
  return (
    <>
      <View style={styles.top}>
        {face}
        <View style={styles.fill}>
          <View accessible accessibilityRole="header"><Say kind="title" lines={large ? 2 : 1}>{name}</Say></View>
          <View accessibilityLiveRegion="polite"><Say kind="second" soft lines={large ? 3 : 2}>{second}</Say></View>
        </View>
        {large ? null : end}
      </View>
      {large ? <View style={styles.end}>{end}</View> : null}
    </>
  );
}

/** The one thing you can do about it now. */
function Main({ doing, thing, from, onAgain }: { doing: Doing; thing: LauncherItem | null; from: string | null; onAgain(requestId: string): void }) {
  const nav = useNav();
  const spot = React.useRef<HostInstance>(null);
  const again = (a: Again) => {
    const id = thing?.type === 'mini' ? thing.id : null;
    if ('turn' in a) onAgain(engine.retryTurn(a.turn));
    else if ('fix' in a) id && engine.retryUpdateFix(id);
    else {
      if (id) engine.dismissStatus(id);
      if (a.isNew || !id) onAgain(engine.ask(a.words, null, 'new'));
      else engine.change(id, a.words, from);
    }
  };
  let what: { word: string; quiet?: boolean; onPress(): void } | null = null;
  if (doing.is === 'making' || doing.is === 'changing') {
    const { turn, stop } = doing;
    if (turn && stop) what = { word: S.stop, quiet: true, onPress: () => engine.cancel(turn.requestId) };
  } else if (doing.is === 'asks') what = { word: S.stop, quiet: true, onPress: () => engine.cancel(doing.turn.requestId) };
  else if (doing.is === 'signin') what = { word: S.verbSignIn, onPress: () => engine.startLogin() };
  else if (doing.is === 'waits') what = { word: S.placeTryNow, quiet: true, onPress: () => again(doing.again) };
  else if (doing.is === 'snag') {
    const a = doing.again;
    if (a) what = { word: S.barTryAgain, onPress: () => again(a) };
  } else if (from === null && thing?.type === 'mini' && thing.ready !== false)
    what = {
      word: S.verbOpen,
      onPress: () =>
        spot.current?.measureInWindow((x, y, width, height) => {
          launchItem(thing, { x, y, width, height });
          nav.close();
        }),
    };
  return what ? <View ref={spot} collapsable={false}><Do {...what} small /></View> : null;
}

/** While it is made: what was asked for, and what is done so far. Hatch says no more than it knows. */
function Made({ doing, asked }: { doing: Extract<Doing, { is: 'making' | 'changing' }>; asked: string | null }) {
  const { done } = stepsOf(doing, S.placeStarting);
  return (
    <View style={styles.fill}>
      {asked ? <Say lines={2}>{S.historyAsked(asked)}</Say> : null}
      {done.slice(-2).map((s, n) => <Say key={n} kind="second" soft lines={1}>{s}</Say>)}
    </View>
  );
}

/** Its icon as it is, without the marks home puts on it. */
function Face({ item, name, size }: { item: LauncherItem | null; name: string; size: number }) {
  return item ? <Drawn item={item} size={size} /> : <Unknown name={name} size={size} />;
}
function Drawn({ item, size }: { item: LauncherItem; size: number }) {
  const uri = useIconUri(item, { size });
  return uri ? <Image source={{ uri }} fadeDuration={0} style={{ width: size, height: size }} accessible={false} /> : <Unknown name={item.label} size={size} />;
}
function Unknown({ name, size }: { name: string; size: number }) {
  const { quiet, ink } = useSheetInk();
  const letter = name === S.placeNew ? '' : name.trim().slice(0, 1).toUpperCase();
  return (
    <View style={[styles.unknown, { width: size, height: size, borderRadius: size / 2, backgroundColor: quiet }]}>
      {letter ? <Say kind="title">{letter}</Say> : <Icon name="creation" size={size / 2} color={ink as never} />}
    </View>
  );
}

/** Everything that belongs to it, one level deeper, and what takes it away. */
function Belongs({ appId, name, thing, from, said }: { appId: string; name: string; thing: LauncherItem; from: string | null; said: number }) {
  const nav = useNav();
  const h = useHaptics();
  const [failed, setFailed] = React.useState(false);
  const people = usePeople(appId);
  const autos = useAutos(appId);
  const uses = HatchGrants.uses(appId).filter((u) => u.on);
  const mine = HatchGrants.receivedInfo(appId) === null;
  const icon = useIconLook(appId, thing.type === 'mini' ? thing.iconStamp : undefined);
  const home = useHomeApps();
  const [added, setAdded] = React.useState(false);
  const more = { appId, name, from };
  const others = people.flatMap((g) => g.members).filter((m) => !m.me && m.name).map((m) => m.name);
  const [follows, setFollows] = React.useState(() => !mine && HatchShare.follows(appId));
  const remove = async () => {
    h.tap();
    setFailed(false);
    if (await engine.removeWithUndo(appId, name, S.placeRemoved(name), from)) nav.close();
    else setFailed(true);
  };
  return (
    <>
      <Line title={S.placeSaid} value={said ? String(said) : undefined} go onPress={() => nav.deeper(SaidPage, more)} />
      <Line title={S.placePeople} value={people.length ? [...new Set(others)].join(', ') : S.placeOnlyYou} go onPress={() => nav.deeper(PeoplePage, more)} />
      <Line title={S.placeUses} value={uses.length ? uses.map((u) => u.name).join(', ') : S.placeUsesNone} go onPress={() => nav.deeper(UsesPage, more)} />
      <Line title={S.placeAutos} value={autos?.length ? autos[0].name : S.placeAutosNone} go onPress={() => nav.deeper(AutosPage, more)} />
      {mine ? <Line title={S.placeSend} go onPress={() => nav.deeper(SendPage, more)} /> : null}
      {follows ? (
        <Line
          title={S.placeStopUpdates}
          second={S.placeStopUpdatesHow}
          onPress={() => {
            h.tap();
            void HatchShare.stopUpdates(appId).then(() => setFollows(false), () => {});
          }}
        />
      ) : null}
      {home?.onAddToHome && !home.isOnHome?.(thing) && !added ? (
        <Line
          title={S.placeAdd}
          onPress={() => {
            h.done();
            home.onAddToHome!(thing);
            setAdded(true);
          }}
        />
      ) : null}
      {icon ? (
        <Line
          title={icon.look === 'lens' ? S.placeOldIcon : S.placeRoundIcon}
          second={icon.look === 'lens' ? S.placeOldIconHow : S.placeRoundIconHow}
          onPress={() => {
            h.toggle();
            icon.turnTo(icon.look === 'lens' ? 'own' : 'lens');
          }}
        />
      ) : null}
      <Line title={S.placeRemove} second={failed ? S.placeRemoveNot : S.placeRemoveHow} remove onPress={() => void remove()} />
    </>
  );
}

const CAPTION = 86;
const styles = StyleSheet.create({
  fill: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: PLACE.icon, paddingBottom: 6 },
  end: { paddingBottom: 10 },
  under: { flexDirection: 'column', alignItems: 'stretch' },
  question: { marginTop: 6 },
  caption: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 4, paddingBottom: 6 },
  unknown: { alignItems: 'center', justifyContent: 'center' },
});

export default definePage<Place>({
  name: 'place',
  field: ({ appId, from }) => (appId ? { placeholder: S.placeAsk, verb: S.verbChange, say: (words) => void changeThing(appId, words, from) } : { placeholder: S.barPlaceholderHome }),
  Body,
});
