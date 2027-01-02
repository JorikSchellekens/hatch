// A talk: what you said on the right, what Claude said in plain words under it, and under a change what can be done
// with it. A question that goes on goes on right here.
import React from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Icon, useHaptics } from '@hatch/kit';
import * as engine from '../../engine/client';
import { useEngineSlice } from '../../engine/useEngine';
import { emit } from '../../runtime/bus';
import { S } from '../../strings';
import { failLine } from '../../bar/conversations';
import { pictureUri } from '../../bar/picture';
import { clock } from '../../bar/conversation/clock';
import { useSheetInk } from '../ink';
import { SPRINGS, spring } from '../motion';
import { definePage } from '../page';
import { Buttons, Do, Say } from '../parts';
import { useNav } from './nav';
import { Answers } from './Question';
import { RichAnswer } from './RichAnswer';
import { Stack } from './Stack';
import { Talk } from './conversation';
import talks from './Talks'; // each opens the other, neither while it loads

const cap = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1);
/** An answer that just came stands until it is in what is read. */
const answeredIn = (appId: string) => (s: engine.EngineState) => s.turns.find((x) => x.appId === appId && x.phase === 'done' && !!x.answer) ?? null;
const runningIn = (appId: string) => (s: engine.EngineState) => s.turns.find((x) => x.appId === appId && (x.phase === 'working' || x.phase === 'choosing')) ?? null;

function Body({ talk, named }: { talk: Talk; named?: boolean }) {
  React.useSyncExternalStore(talk.subscribe, talk.now);
  React.useEffect(talk.follow, [talk]);
  const { appId, name } = talk.of;
  const live = useEngineSlice(runningIn(appId), [appId], Object.is);
  const answered = useEngineSlice(answeredIn(appId), [appId], Object.is);
  const items = talk.items ?? [];
  const turns = items.filter((x) => x.kind === 'turn');
  const last = turns[turns.length - 1];
  // What is on its way is not in what was read yet.
  const fresh = [answered, live].filter((x): x is engine.Turn => !!x && !turns.some((y) => y.requestId === x.requestId));
  // One list, so an exchange stays the same view when it is read.
  const all: (engine.ChatItem | { kind: 'fresh'; turn: engine.Turn })[] = [...items, ...fresh.map((x) => ({ kind: 'fresh' as const, turn: x }))];
  const back = talk.backTo ? items.findIndex((x) => x.kind === 'turn' && x.commit === talk.backTo) : -1;
  // What was there when the page opened stands there; what comes after it comes in.
  const opened = React.useRef<Set<string> | null>(null);
  if (!opened.current && talk.items) opened.current = new Set(turns.filter((x) => x.status !== 'running').map((x) => x.requestId));
  return (
    <Stack>
      {named ? <Top talk={talk} name={name} busy={!!live} empty={!all.length} /> : null}
      {talk.items && !all.length ? <Say kind="second" soft>{S.sheetEmpty}</Say> : null}
      {all.map((it, i) =>
        it.kind === 'fresh' ? (
          <Exchange key={it.turn.requestId} talk={talk} it={null} live={it.turn} comes />
        ) : it.kind === 'newConversation' ? (
          <Rule key={`n${i}`} />
        ) : it.kind === 'restore' ? (
          <Say key={`r${i}`} kind="second" soft>{S.sheetWentBack(clock(it.t))}</Say>
        ) : (
          <Exchange
            key={it.requestId}
            talk={talk}
            it={it}
            live={live?.requestId === it.requestId ? live : null}
            pale={back >= 0 && i > back}
            comes={!!opened.current && !opened.current.has(it.requestId)}
            again={it === last && !live}
          />
        )
      )}
    </Stack>
  );
}

const Rule = () => <View style={[styles.rule, { backgroundColor: useSheetInk().quiet }]} />;

/** The name of an app's talk, and what else there is of it. */
function Top({ talk, name, busy, empty }: { talk: Talk; name: string; busy: boolean; empty: boolean }) {
  const nav = useNav();
  const deep = nav.stack.length > 1;
  const { appId, from } = talk.of;
  return (
    <View style={styles.top}>
      {deep ? <Small icon="arrow-left" label={S.sheetConversationsBack} onPress={() => nav.back()} first /> : null}
      <View style={styles.fill} accessible accessibilityRole="header"><Say kind="title" lines={1}>{name}</Say></View>
      {deep ? null : <Small icon="forum-outline" label={S.sheetEarlier} onPress={() => nav.open(talks, { appId, name, from })} />}
      {engine.isAndroidApp(appId) ? null : <Small icon="history" label={S.historyTitle} onPress={() => emit('bar:sheet', { appId: from, mode: 'history', target: appId, targetName: name })} />}
      {busy || empty ? null : <Small icon="message-plus-outline" label={S.sheetNewConversation} onPress={talk.startNew} />}
    </View>
  );
}

function Small({ icon, label, onPress, first }: { icon: string; label: string; onPress(): void; first?: boolean }) {
  const { ink } = useSheetInk();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.small, first && styles.first, { opacity: pressed ? 0.6 : 1 }]}>
      <Icon name={icon as never} size={22} color={ink as never} />
    </Pressable>
  );
}

type Turn = Extract<engine.ChatItem, { kind: 'turn' }>;

function Exchange({ talk, it, live, pale, comes, again }: { talk: Talk; it: Turn | null; live: engine.Turn | null; pale?: boolean; comes?: boolean; again?: boolean }) {
  const h = useHaptics();
  const { quiet } = useSheetInk();
  const [open, setOpen] = React.useState(false);
  const words = live?.text || it?.prompt || '';
  const answer = (live ? live.answer : it?.answer) || '';
  const steps = (live ? live.steps : it?.steps) ?? [];
  const failed = live || !it ? null : failLine(it);
  const picture = live?.picture ?? it?.picture ?? null;
  const commit = live ? null : it?.commit ?? null;
  const more = !live && it && (commit || failed || it.error) ? it : null;
  return (
    <View collapsable={false} style={[styles.exchange, { opacity: pale ? 0.45 : 1 }]}>
      {words || picture ? (
        <View style={[styles.mine, { backgroundColor: quiet }]}>
          {picture ? <Image source={{ uri: pictureUri(talk.of.appId, picture) }} accessibilityLabel={S.talkPicture} style={styles.picture} /> : null}
          {words ? <Say selectable>{cap(words)}</Say> : null}
        </View>
      ) : null}
      {answer ? <Comes on={!!comes}><RichAnswer text={answer} /></Comes> : null}
      {live?.phase === 'choosing' && live.choose ? (
        <View>
          <Say>{live.choose.question}</Say>
          <Answers turn={live} />
        </View>
      ) : live && live.phase !== 'done' ? (
        <View style={styles.live}>
          <View style={styles.fill} accessibilityLiveRegion="polite"><Say kind="second" soft lines={2}>{steps[steps.length - 1] ?? ''}</Say></View>
          <View><Do word={S.stop} quiet small onPress={() => engine.cancel(live.requestId)} /></View>
        </View>
      ) : null}
      {failed ? <Say kind="second" soft>{failed}</Say> : null}
      {failed && again && it ? <View style={styles.start}><Do word={S.sheetTryAgain} quiet small onPress={() => talk.say(it.prompt)} /></View> : null}
      {more ? (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={styles.more}>
          <Say kind="second" soft>{`${commit ? S.talkChanged : S.sheetDetails} · ${clock(more.t)}`}</Say>
        </Pressable>
      ) : null}
      {open && more ? (
        <View style={styles.open}>
          {steps.map((line, i) => <Say key={i} kind="second" soft>{line}</Say>)}
          {more.error ? <Say kind="second" soft selectable lines={8}>{more.error}</Say> : null}
          {commit ? (
            <Buttons>
              <Do word={S.sheetGoBack} small onPress={() => (h.tap(), talk.goBack(commit, S.sheetWentBack(clock(more.t))))} />
              <Do word={S.sheetSeeChange} quiet small onPress={() => emit('bar:sheet', { appId: talk.of.from, mode: 'history', target: talk.of.appId, targetName: talk.of.name, see: commit })} />
            </Buttons>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** An answer that arrives while you look: it fades in and rises 8 dp. */
function Comes({ on, children }: { on: boolean; children: React.ReactNode }) {
  const [was] = React.useState(on);
  const p = useSharedValue(was ? 0 : 1);
  React.useEffect(() => {
    p.value = withSpring(1, spring(...SPRINGS.in));
  }, [p]);
  const style = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: 8 * (1 - p.value) }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  start: { alignSelf: 'flex-start' },
  top: { flexDirection: 'row', alignItems: 'center', minHeight: 44, marginRight: -12 },
  small: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  first: { marginLeft: -14 },
  exchange: { gap: 12 },
  mine: { alignSelf: 'flex-end', maxWidth: '84%', paddingVertical: 9, paddingHorizontal: 15, borderRadius: 20, overflow: 'hidden' },
  picture: { width: 148, height: 148, borderRadius: 14, marginTop: -4, marginHorizontal: -10, marginBottom: 8 },
  live: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  more: { minHeight: 48, justifyContent: 'center', marginVertical: -12 },
  open: { gap: 4 },
  rule: { height: StyleSheet.hairlineWidth },
});

export default definePage<{ talk: Talk; /** With its name on top: from the list, or in an app. */ named?: boolean }>({
  name: 'talk',
  foot: true,
  field: ({ talk }) => ({ placeholder: runningIn(talk.of.appId)(engine.getState()) ? S.talkLooking : S.talkMore, verb: S.verbAsk, say: talk.say }),
  Body,
});
