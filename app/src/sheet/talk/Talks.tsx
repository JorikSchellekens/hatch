// What you asked: every conversation, newest first. On home also what was made lately and what can come back; in an app
// only its own, and forgetting all of them.
import React from 'react';
import { Image, PixelRatio, StyleSheet, View } from 'react-native';
import { Dialog, Wave } from '@hatch/kit';
import * as engine from '../../engine/client';
import { S } from '../../strings';
import HatchRuntime from '../../../../modules/hatch-runtime';
import { conversationSub } from '../../bar/conversations';
import { clock } from '../../bar/conversation/clock';
import { definePage } from '../page';
import { Buttons, Do, Group, Head, Line, Say } from '../parts';
import { useNav } from './nav';
import { Talk } from './conversation';
import talkPage from './Talk';

function Icon({ id }: { id: string }) {
  const [uri, setUri] = React.useState<string | null>(null);
  React.useEffect(() => {
    let here = true;
    HatchRuntime.appIconAsync(id, PixelRatio.getPixelSizeForLayoutSize(36)).then((u) => here && setUri(u), () => undefined);
    return () => void (here = false);
  }, [id]);
  return uri ? <Image source={{ uri }} style={styles.icon} /> : <View style={styles.icon} />;
}

function Body({ appId, name, from }: Props) {
  const nav = useNav();
  const [talks, setTalks] = React.useState<engine.ConversationItem[] | null>(null);
  const [lately, setLately] = React.useState<{ items: engine.RecentItem[]; removed: engine.RemovedItem[] } | null>(null);
  // The last week first; the phone keeps more.
  const [older, setOlder] = React.useState(false);
  const [asking, setAsking] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  const load = React.useCallback(() => {
    engine.conversations(appId, older).then((r) => r && setTalks(r));
    if (!appId) engine.recentAndRemoved().then((r) => r && setLately(r));
  }, [appId, older]);
  React.useEffect(() => {
    load();
    return engine.onMessage((m) => ['started', 'done', 'error', 'newConversation', 'appCreated', 'appRemoved'].includes(m.type) && setTimeout(load, 100));
  }, [load]);
  const now = Date.now();
  const open = (c: engine.ConversationItem) => nav.deeper(talkPage, { talk: new Talk({ appId: c.appId, name: c.name, from, earlier: c }), named: true });
  const empty = !!talks && !talks.length;
  return (
    <>
      <Head title={appId ? S.sheetConversations : S.talksTitle} />
      {empty ? <Say kind="second" soft>{appId || !lately || lately.items.length || lately.removed.length ? S.sheetNoConversations : S.sheetRecentEmpty}</Say> : null}
      {talks?.map((c) => (
        <Line
          key={c.id}
          title={c.title || c.name}
          second={conversationSub(c, now)}
          onPress={() => open(c)}
          end={c.running ? <View accessible accessibilityLabel={S.sheetRunning}><Wave width={28} height={14} amplitude={2} /></View> : null}
          go
        />
      ))}
      {talks && !older && !appId ? <Buttons><Do word={S.sheetOlder} quiet small onPress={() => setOlder(true)} /></Buttons> : null}
      {lately?.items.length ? (
        <Group title={S.sheetRecent}>
          {lately.items.map((a) => (
            <Line key={a.appId} lead={<Icon id={a.appId} />} title={a.name} second={a.time ? clock(a.time) : undefined} onPress={() => (nav.close(), HatchRuntime.openApp(a.appId, a.name, a.color))} />
          ))}
        </Group>
      ) : null}
      {lately?.removed.length ? (
        <Group title={S.sheetRemoved}>
          {lately.removed.map((a) => (
            // Going back to just before the removal brings the app, its talks and its saved things back.
            <Line key={a.appId} title={S.bringBack(a.name)} second={clock(a.time)} onPress={() => (nav.close(), engine.restoreTo(a.appId, `${a.commit}^`, { from: null, doneText: S.broughtBack(a.name) }))} />
          ))}
        </Group>
      ) : null}
      {appId && talks?.length ? (
        <Group>
          <Line title={S.sheetForgetRow(name)} onPress={() => setAsking(true)} />
        </Group>
      ) : null}
      {note ? <Say kind="second" soft accessibilityLiveRegion="polite">{note}</Say> : null}
      <Dialog
        visible={asking}
        title={S.sheetForgetTitle(name)}
        body={S.sheetForgetBody}
        cancel={{ label: S.sheetForgetNo, onPress: () => setAsking(false) }}
        confirm={{
          label: S.sheetForgetYes,
          onPress: () => {
            setAsking(false);
            if (!appId) return;
            engine.forgetApp(appId).then((r) => {
              setNote(r.ok ? null : r.busy ? S.sheetForgetBusy : S.sheetForgetFailed);
              if (r.ok) load();
            });
          },
        }}
        onDismiss={() => setAsking(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({ icon: { width: 36, height: 36 } });

type Props = { /** One app's own; null: everybody's. */ appId: string | null; name: string; from: string | null };
export default definePage<Props>({ name: 'talks', Body });
