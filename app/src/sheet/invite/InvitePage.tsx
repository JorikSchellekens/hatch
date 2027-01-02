// "You're invited to Trip to Lisbon", "Someone shared Trip Split": the question, the wait, and what to do
// when nobody answers (SPEC 6.5, 6.10). Invites.kt does the work; useInvitation.ts opens these.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { toneOf } from '@hatch/kit';
import { HatchShare, type Invite } from '../../../../modules/hatch-runtime/sharing';
import { barGlass } from '../../glass/barGlass';
import { About, Lens } from '../../onboarding/parts';
import { ask } from '../../onboarding/permissions';
import { answerAsk } from '../../onboarding/store';
import { S } from '../../strings';
import { closePage, definePage, openPage } from '../page';
import { First } from '../PageSlot';
import { Buttons, Do, Say } from '../parts';
import { useSaid } from '../state';
import { notifies, useInvite } from './state';
import { linkColour, nameToOffer, phaseOf, wordsFor } from './words';

type Props = { first: Invite };

/** The name being typed is kept: Android may end Hatch before Join. */
const NAME = 'hatch.name.v1';
const typedBefore = () => {
  try {
    return SecureStore.getItem(NAME) ?? '';
  } catch {
    return '';
  }
};
const keepTyped = (name: string) => {
  try {
    SecureStore.setItem(NAME, name);
  } catch {}
};

function join(name: string) {
  void SecureStore.deleteItemAsync(NAME).catch(() => {});
  void HatchShare.inviteJoin(name);
}

function Top({ i, title }: { i: Invite; title: string }) {
  const c = linkColour(i.color) ?? '#3C6E71';
  return (
    <View style={styles.top}>
      <Lens size={52} glyph={i.kind === 'group' ? 'account-multiple' : 'shape'} from={toneOf(c, 42)} to={toneOf(c, 60)} />
      <View style={styles.fill}>
        <Say kind="title" accessibilityRole="header">{title}</Say>
      </View>
    </View>
  );
}

function Body({ first }: Props) {
  // Answered elsewhere, or over: the words stay while the sheet goes down.
  const last = React.useRef(first);
  const i = useInvite() ?? last.current;
  last.current = i;
  const phase = phaseOf(i);
  const words = wordsFor(i);
  const naming = phase === 'ask' && i.kind === 'group' && !i.me;
  const [before] = React.useState(typedBefore);
  const { text } = useSaid();
  React.useEffect(() => {
    if (!naming || !text) return;
    const id = setTimeout(() => keepTyped(text), 250);
    return () => clearTimeout(id);
  }, [naming, text]);
  React.useEffect(() => {
    if (phase !== 'busy') return;
    const { busy } = barGlass();
    busy.value = 1;
    return () => void (busy.value = 0);
  }, [phase]);
  const offer = nameToOffer(before, i.guess);

  let yes: { word: string; onPress(): void } | null = null;
  if (phase === 'ask') {
    if (i.kind !== 'group') yes = { word: S.linkTry, onPress: () => void HatchShare.inviteTry() };
    else if (i.me) yes = { word: S.joinYes, onPress: () => join('') };
    else if (offer) yes = { word: S.joinAs(offer), onPress: () => join(offer) };
  } else if (phase === 'stuck') yes = { word: S.joinRetry, onPress: () => void (i.kind === 'group' ? HatchShare.inviteJoin('') : HatchShare.inviteTry()) };

  return (
    <>
      <First>
        <Top i={i} title={words.title} />
        <About live={phase !== 'ask'}>{words.claim ? `${words.claim} ${words.body}` : words.body}</About>
        {naming ? <About>{offer ? S.joinNameOr : S.joinName}</About> : null}
        <Buttons>
          {yes ? <Do {...yes} /> : null}
          <Do word={phase === 'ask' ? S.linkNo : S.joinLater} quiet onPress={() => void later(i)} />
        </Buttons>
      </First>
      <View style={styles.rest} />
    </>
  );
}

/** Not now: gone. Later: a group goes on being asked, and Hatch offers to say when it worked. */
async function later(i: Invite) {
  const waits = i.kind === 'group' && phaseOf(i) !== 'ask';
  const tell = waits && !(await notifies());
  if (tell) openPage<Tell>(tellPage, { i, then: 'later' });
  await HatchShare.inviteLater();
  if (!tell) closePage();
}

// ---- notifications, asked when they mean something -------------------------------------------------

export type Tell = { i: Invite; then: 'later' | 'enter' };
function TellBody({ i, then }: Tell) {
  const pressed = React.useRef(false);
  const answer = async (yes: boolean) => {
    if (pressed.current) return;
    pressed.current = true;
    answerAsk('notifications');
    if (yes) await ask('notifications');
    if (then === 'enter') await HatchShare.inviteEnter();
    closePage();
  };
  return (
    <>
      <First>
        <Top i={i} title={then === 'enter' ? S.joinTellChanges : S.joinTellIn} />
        <About>{then === 'enter' ? S.joinTellChangesBody(i.name) : S.joinTellInBody}</About>
        <Buttons>
          <Do word={S.joinTellYes} onPress={() => void answer(true)} />
          <Do word={S.joinLater} quiet onPress={() => void answer(false)} />
        </Buttons>
      </First>
      <View style={styles.rest} />
    </>
  );
}
export const tellPage = definePage<Tell>({ name: 'invite.tell', Body: TellBody });

export default definePage<Props>({
  name: 'invite',
  field: ({ first: i }) => (phaseOf(i) === 'ask' && i.kind === 'group' && !i.me ? { placeholder: S.joinNameHint, verb: S.joinYes, say: join } : { placeholder: S.barPlaceholderHome }),
  Body,
});

const styles = StyleSheet.create({
  fill: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 52, paddingBottom: 6 },
  /** So it opens at Half and rides on the keyboard (PageSlot.tsx). */
  rest: { height: 2 },
});
