// What was said about a thing, word for word, and what came of it: its changes from first to last, also the ones that
// are not in it any more. A touch on one shows what can be done with it.
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useHaptics } from '@hatch/kit';
import * as engine from '../../engine/client';
import { S } from '../../strings';
import { useSheetInk } from '../ink';
import { definePage } from '../page';
import { Buttons, Do, Group, Head, Line, Say } from '../parts';
import { useNav } from '../talk/nav';
import { dateOf, whenOf, type Saying } from './life';
import { usePast } from './thing';

export type More = { appId: string; name: string; from: string | null };

const cap = (s: string) => s.slice(0, 1).toUpperCase() + s.slice(1);

function Body({ appId, name, from }: More) {
  const nav = useNav();
  const h = useHaptics();
  const { life } = usePast(appId, name);
  const [open, setOpen] = React.useState<string | null>(null);
  const goBack = (s: Saying) => {
    h.tap();
    engine.restoreTo(appId, s.commit, { from, kind: 'goBack', doneText: `${S.placeBackTo(whenOf(s.time, Date.now()))}.` });
    nav.back();
  };
  const takeOut = (s: Saying) => {
    h.tap();
    engine.takeOut(appId, S.historyRemoveAsk(s.line), s.commit, from);
    nav.back();
  };
  return (
    <>
      <Head title={S.placeSaid} />
      {life && !life.said.length ? <Say kind="second" soft>{S.placeSaidNone}</Say> : null}
      <View style={styles.talk}>
        {life?.said.map((s) => (
          <One key={s.commit} s={s} open={open === s.commit} onPress={() => setOpen(open === s.commit ? null : s.commit)}>
            <Buttons>
              <Do word={S.sheetGoBack} quiet small onPress={() => goBack(s)} />
              {s.loose ? <Do word={S.placeTakeOut} quiet small onPress={() => takeOut(s)} /> : null}
            </Buttons>
          </One>
        ))}
      </View>
      <Forget appId={appId} name={name} />
    </>
  );
}

function One({ s, open, onPress, children }: { s: Saying; open: boolean; onPress(): void; children: React.ReactNode }) {
  const { quiet } = useSheetInk();
  const small = [dateOf(s.time, Date.now()), s.auto ? s.why ?? S.historyOvernight : null, s.undone ? S.placeNotIn : null].filter(Boolean).join(' · ');
  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onPress} style={[styles.one, s.undone && styles.undone]}>
        {s.asked ? <View style={[styles.mine, { backgroundColor: quiet }]}><Say>{cap(s.asked)}</Say></View> : null}
        <View style={styles.came}>
          {s.line !== s.asked ? <Say kind="answer">{cap(s.line)}</Say> : null}
          <Say kind="second" soft>{small}</Say>
        </View>
      </Pressable>
      {open ? children : null}
    </View>
  );
}

/** Claude forgets, the thing stays. It cannot be undone, so it says what goes and asks once more in its place. */
function Forget({ appId, name }: { appId: string; name: string }) {
  const [asking, setAsking] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  const forget = () => {
    setAsking(false);
    void engine.forgetApp(appId).then((r) => setNote(r.ok ? S.placeForgot(name) : r.busy ? S.sheetForgetBusy : S.sheetForgetFailed));
  };
  if (!asking) return <Group><Line title={S.sheetForgetRow(name)} second={note ?? S.placeForgetHow} onPress={() => setAsking(true)} /></Group>;
  return (
    <Group>
      <Say accessibilityLiveRegion="polite">{S.sheetForgetTitle(name)}</Say>
      <Say kind="second" soft>{S.sheetForgetBody}</Say>
      <Buttons>
        <Do word={S.sheetForgetYes} remove onPress={forget} />
        <Do word={S.sheetForgetNo} quiet onPress={() => setAsking(false)} />
      </Buttons>
    </Group>
  );
}

const styles = StyleSheet.create({
  talk: { gap: 12, paddingTop: 2 },
  one: { gap: 8, minHeight: 48, justifyContent: 'center' },
  undone: { opacity: 0.5 },
  mine: { alignSelf: 'flex-end', maxWidth: '84%', paddingVertical: 9, paddingHorizontal: 15, borderRadius: 20 },
  came: { maxWidth: '92%', gap: 4 },
});

export const SaidPage = definePage<More>({ name: 'place.said', Body });
