// The one small card Hatch itself may show on home, just above the bar (SPEC 5):
//   - what was asked for in the first run, while it waits for the engine or a sign-in
//     (wishKeeper.ts sends it the moment Claude can take it);
//   - or one of Hatch's own questions, when it matters, once (asks.ts), one a visit.
// Compiled, in Hatch's fixed look, drawn by HomeHost in a touch-through overlay of its own,
// never in home's layout: whatever home looks like, it keeps all of its room.
import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { requireOptionalNativeModule } from 'expo';
import { Button, Text, ThemeProvider, tokens, useTheme } from '@hatch/kit';
import HatchLauncher from '../../../modules/hatch-launcher';
import HatchUpdate from '../../../modules/hatch-engine/update';
import * as engine from '../engine/client';
import { useEngine } from '../engine/useEngine';
import { nextAsk, type AskFacts, type AskId } from './asks';
import { hatchEngine, useSteadyStatus } from './engineStatus';
import { retriesItself, type Goal } from './flow';
import { ask, isOn } from './permissions';
import { readyLine } from './readyLine';
import { answerAsk, asked, goal, rereadGoal, setGoal, setMade } from './store';
import { O } from './strings';
import { WishKeeper } from './wishKeeper';

const M = tokens.motion;
const rules = requireOptionalNativeModule<{ list(app: string, all: boolean): Promise<string> }>('HatchRules');

export default function HomeCards() {
  const { waiting, forget } = useWish();
  const { due, close } = useQuestion();
  if (!waiting && !due) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <ThemeProvider fixed>{waiting ? <WaitingCard text={waiting} onForget={forget} /> : <Question key={due} id={due!} onDone={close} />}</ThemeProvider>
    </View>
  );
}

// ---- What was asked for in the first run --------------------------------------------

/** Their words while they wait here; null once the engine has them. */
function useWish(): { waiting: string | null; forget(): void } {
  const [kept, setKept] = React.useState<Goal | null>(goal);
  const [on, setOn] = React.useState(false);
  const forget = React.useCallback(() => {
    setGoal(null);
    setKept(null);
  }, []);
  React.useEffect(() => {
    const keeper = new WishKeeper({ goal, clear: forget, ask: (w) => engine.askKept(w.id, w.text, w.idea) });
    const look = () => {
      const { connected, loggedIn } = engine.getState();
      setOn(connected && loggedIn === true);
      keeper.ready({ connected, loggedIn });
    };
    const offs = [engine.onMessage((m) => keeper.heard(m)), engine.subscribe(look)];
    // Said in Hatch's own window while home was already running.
    const shown = HatchLauncher?.addListener('onHomeShown', () => {
      setKept(rereadGoal());
      look();
    });
    look();
    return () => {
      offs.forEach((off) => off());
      shown?.remove();
    };
  }, [forget]);
  return { waiting: kept?.kind === 'wish' && !on ? kept.text : null, forget };
}

function WaitingCard({ text, onForget }: { text: string; onForget(): void }) {
  const status = useSteadyStatus();
  const { connected, loggedIn } = useEngine();
  const forget = { title: O.waitingForget, onPress: onForget };
  if (connected && loggedIn === false) return <Card title={text} body={O.waitingSignIn} no={forget} />;
  const failed = status.phase === 'failed' && !connected;
  return <Card title={text} body={readyLine(status) ?? O.ready} no={forget} yes={failed && !retriesItself(status) ? { title: O.retry, onPress: () => void hatchEngine.retry() } : undefined} />;
}

// ---- Hatch's own questions ------------------------------------------------------------

const BUSY = new Set(['working', 'choosing', 'needs']);

async function facts(): Promise<AskFacts> {
  const { turns } = engine.getState();
  const [notifications, isHome, rescueTile, battery, automations] = await Promise.all([
    isOn('notifications'),
    isOn('home'),
    isOn('rescue'),
    isOn('battery'),
    (rules?.list('home', true) ?? Promise.resolve('[]')).then((json) => (JSON.parse(json) as { on: boolean }[]).some((r) => r.on), () => false),
  ]);
  return {
    updateBlocked: HatchUpdate?.status()?.state === 'needs-permission',
    making: turns.some((t) => t.style === 'dispatch' && t.phase === 'working' && t.kind === 'ask'),
    // The bar still has something to say (working, or Done with Undo).
    busy: turns.some((t) => BUSY.has(t.phase) || t.phase === 'done' || t.phase === 'error'),
    made: asked().made,
    notifications,
    isHome,
    // Before Android 13 only a person can put it there: it is offered in the rescue and in Settings.
    rescueTile: rescueTile || Number(Platform.Version) < 33,
    automations,
    batteryLimited: !battery,
  };
}

/** The next question, looked at when home comes up and when something begins or ends. One a visit. */
function useQuestion(): { due: AskId | null; close(): void } {
  const [due, setDue] = React.useState<AskId | null>(null);
  const had = React.useRef(false);
  const live = React.useRef(true);
  const look = React.useCallback(async () => {
    if (had.current) return;
    const next = nextAsk(await facts(), asked().answered);
    if (!live.current || had.current || !next) return;
    had.current = true;
    setDue(next);
  }, []);
  React.useEffect(() => {
    live.current = true;
    let was = '';
    const subs = [
      engine.onMessage((m) => m.type === 'done' && m.commit && setMade()),
      engine.subscribe(() => {
        const now = engine.getState().turns.map((t) => `${t.requestId}${t.phase}${t.style}`).join();
        if (now === was) return;
        was = now;
        void look();
      }),
    ];
    const shown = HatchLauncher?.addListener('onHomeShown', () => {
      // Not answered last time: it stays. Answered: this visit may bring the next one.
      setDue((d) => {
        had.current = d !== null && !asked().answered.includes(d);
        return had.current ? d : null;
      });
      void look();
    });
    const update = HatchUpdate?.addListener('onStatus', (s) => s.state === 'needs-permission' && void look());
    void look();
    return () => {
      live.current = false;
      subs.forEach((off) => off());
      shown?.remove();
      update?.remove();
    };
  }, [look]);
  return { due, close: () => setDue(null) };
}

function Question({ id, onDone }: { id: AskId; onDone(): void }) {
  const [hint, setHint] = React.useState<string | null>(null);
  const words = O.asks[id];
  // Answered either way: Settings has it from here on.
  const yes = async () => {
    answerAsk(id);
    let said = false;
    await ask(id, (text) => {
      said = said || !!text;
      setHint(text);
    });
    // The hint is the way to do it by hand: it stays to be read.
    if (id !== 'rescue' || !said) onDone();
  };
  const no = () => {
    answerAsk(id);
    onDone();
  };
  return <Card title={words.title} body={hint ?? words.body} no={{ title: O.notNow, onPress: no }} yes={hint ? undefined : { title: words.yes, onPress: () => void yes() }} />;
}

// ---- The card -------------------------------------------------------------------------

type Tap = { title: string; onPress(): void };

function Card({ title, body, yes, no }: { title: string; body: string; yes?: Tap; no: Tap }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const p = useSharedValue(reduced ? 1 : 0);
  React.useEffect(() => {
    p.value = withSpring(1, M.spring.spatial);
  }, [p]);
  const comes = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: 24 * (1 - p.value) }] }));
  return (
    <Animated.View collapsable={false} pointerEvents="box-none" style={[styles.wrap, { bottom: insets.bottom + tokens.bar.reserve + t.space.sm, left: t.space.md, right: t.space.md }, comes]}>
      <View style={[styles.card, { backgroundColor: t.colors.surfaceContainerHigh, borderRadius: t.radius.lg, padding: t.space.lg, gap: t.space.xs }]}>
        <Text variant="title" numberOfLines={2} accessibilityRole="header">
          {title}
        </Text>
        <Text color="onSurfaceVariant" accessibilityLiveRegion="polite">
          {body}
        </Text>
        <View style={[styles.taps, { gap: t.space.sm, paddingTop: t.space.xs }]}>
          <Button title={no.title} variant="text" onPress={no.onPress} />
          {yes ? <Button title={yes.title} onPress={yes.onPress} /> : null}
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', zIndex: 10 },
  card: { elevation: tokens.elevation[3].androidElevation },
  taps: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end' },
});
