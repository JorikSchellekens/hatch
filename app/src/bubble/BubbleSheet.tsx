// The real Hatch bar for an ordinary Android app, as a sheet over it
// ("HatchBubbleSheet", native BubbleSheetActivity). The Hatch bubble opens it
// (Bubble.kt), and so does Android's assistant gesture when Hatch is the
// phone's digital assistant. It runs in the home screen's React instance, so
// a change it starts (runtime/androidTurn.ts, under "android:<package>") goes
// on after it closes, and the bubble shows the ring, then Done and Undo.
//
// Modes (from the bubble):
//   type  the bar, typing: "What should change?" (a tap on the idle bubble)
//   chat  the conversation, with Stop (a tap while a change runs, or on Done)
//   bar   the bar as it is: the change's question (a tap on needs you)
//   menu  long-press: hide the bubble on this app, or turn it off
// Before the bar, for a change that has not started yet: Hatch won't change
// some apps (it says why), and the first change on this phone shows one plain
// note (it starts fresh, Android asks once, the original stays).
// The sheet closes when the bar has nothing more for the person (onQuiet),
// on a tap above it, and on Back.
import React from 'react';
import { BackHandler, Pressable, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Appear, useTheme } from '@hatch/kit';
import HatchLauncher from '../../../modules/hatch-launcher';
import HatchBar from '../bar/HatchBar';
import * as engine from '../engine/client';
import { emit } from '../runtime/bus';
import { hatchEngine } from '../onboarding/engineStatus';
import { hook as hookAndroidTurns } from '../runtime/androidTurn';
import LiveTheme from '../home/LiveTheme';
import { FIELD, SHEET } from '../sheet/motion';
import { Buttons, Do, Line, Say } from '../sheet/parts';
import { SHEET_WIDTH } from '../sheet/tokens';
import { S } from '../strings';

type Mode = 'type' | 'chat' | 'bar' | 'menu';
type Props = { pkg?: string; name?: string; mode?: Mode };

function close() {
  try {
    HatchLauncher?.closeBubbleSheet();
  } catch {}
}

export default function BubbleSheetRoot(props: Props) {
  return (
    <GestureHandlerRootView style={styles.fill}>
      <SafeAreaProvider>
        <LiveTheme>
          {props.pkg ? <Body pkg={props.pkg} name={props.name || props.pkg} mode={props.mode ?? 'type'} /> : null}
        </LiveTheme>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

type Stage = { kind: 'checking' } | { kind: 'bar' } | { kind: 'menu' } | { kind: 'note' } | { kind: 'refused'; why: string };

function Body({ pkg, name, mode }: { pkg: string; name: string; mode: Mode }) {
  const t = useTheme();
  const appId = engine.androidAppId(pkg);
  const [stage, setStage] = React.useState<Stage>(() => {
    if (mode === 'menu') return { kind: 'menu' };
    // A change is already under way (its ring, a question, Done): straight to the bar.
    if (mode !== 'type' || engine.runningTurn(appId)) return { kind: 'bar' };
    return { kind: 'checking' };
  });

  React.useEffect(() => {
    hookAndroidTurns();
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => back.remove();
  }, []);

  // Before a new change: may Hatch change this app, and was the first-change note read?
  React.useEffect(() => {
    if (stage.kind !== 'checking') return;
    let live = true;
    (async () => {
      if (hatchEngine.status().engine !== 'v2') return { kind: 'refused', why: S.bubbleNeedsEngine } as Stage;
      const why = await HatchLauncher?.appCopyRefusal(pkg).catch(() => null);
      if (why) return { kind: 'refused', why } as Stage;
      return (HatchLauncher?.appCopyAcknowledged(pkg) ? { kind: 'bar' } : { kind: 'note' }) as Stage;
    })().then((next) => live && setStage(next));
    return () => {
      live = false;
    };
  }, [stage.kind, pkg]);

  // The bar is up: open it the way the bubble was tapped.
  React.useEffect(() => {
    if (stage.kind !== 'bar') return;
    const id = setTimeout(() => {
      // A question waits in the bar by itself; otherwise the bar opens for typing.
      const asking = engine.getState().turns.some((tn) => tn.appId === appId && tn.phase === 'choosing');
      if (mode === 'chat') emit('bar:sheet', { appId, mode: 'chat' });
      else if (!(mode === 'bar' && asking)) emit('bar:open', appId);
    }, 0);
    return () => clearTimeout(id);
  }, [stage.kind]); // eslint-disable-line react-hooks/exhaustive-deps

  let card: React.ReactNode = null;
  if (stage.kind === 'note') {
    card = (
      <>
        <Say kind="title" accessibilityRole="header">{S.copyFirstTitle(name)}</Say>
        <Say kind="second" soft>{S.copyFirstBody(name)}</Say>
        <Buttons>
          <Do word={S.copyFirstOk} onPress={() => (HatchLauncher?.acknowledgeAppCopy(pkg), setStage({ kind: 'bar' }))} />
          <Do word={S.bubbleNotNow} quiet onPress={close} />
        </Buttons>
      </>
    );
  } else if (stage.kind === 'refused') {
    card = (
      <>
        <Say kind="title" accessibilityRole="header">{S.copyRefusedTitle(name)}</Say>
        <Say kind="second" soft>{stage.why}</Say>
        <Buttons>
          <Do word={S.bubbleOk} onPress={close} />
          <Do word={S.bubbleHideHere(name)} quiet onPress={() => (HatchLauncher?.setBubbleHidden(pkg, true), close())} />
        </Buttons>
      </>
    );
  } else if (stage.kind === 'menu') {
    card = (
      <>
        <Say kind="title" accessibilityRole="header">{name}</Say>
        <View>
          <Line title={S.bubbleHideHere(name)} onPress={() => (HatchLauncher?.setBubbleHidden(pkg, true), close())} />
          <Line title={S.bubbleTurnOff} second={S.bubbleTurnOffNote} onPress={() => (HatchLauncher?.setBubbleOn(false), close())} />
        </View>
        <Buttons><Do word={S.bubbleCancel} quiet onPress={close} /></Buttons>
      </>
    );
  }

  return (
    <View style={styles.fill}>
      <Appear style={StyleSheet.absoluteFill}>
        <Pressable accessibilityLabel={S.close} onPress={close} style={[StyleSheet.absoluteFill, { backgroundColor: t.colors.scrim, opacity: 0.24 }]} />
      </Appear>
      {card ? <Card>{card}</Card> : null}
      {stage.kind === 'bar' ? <HatchBar appId={appId} name={name} onQuiet={close} /> : null}
    </View>
  );
}

/** The solid twin of the sheet, at the foot. */
function Card({ children }: { children: React.ReactNode }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, styles.foot, { paddingBottom: insets.bottom + FIELD.gap - SHEET.below }]}>
      <Appear style={styles.width}>
        <View accessibilityViewIsModal style={[styles.card, { backgroundColor: t.colors.surfaceContainer, borderColor: t.colors.outlineVariant }]}>
          {children}
        </View>
      </Appear>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  foot: { justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: SHEET.side },
  width: { width: '100%', maxWidth: SHEET_WIDTH },
  card: { padding: 18, paddingTop: 22, gap: 12, borderRadius: SHEET.radius, borderWidth: StyleSheet.hairlineWidth },
});
