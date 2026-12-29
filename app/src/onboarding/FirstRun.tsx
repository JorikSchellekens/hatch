// The first minute (SPEC 5): say what you want, allow the folder, sign in, and home makes it.
// flow.ts decides which step shows; this file draws it. Compiled host code in MainActivity.
//
// Time is used, never filled: the engine downloads from the moment Hatch opens (Grid.tsx
// connects), so the wish is said and the folder allowed while that runs. The wish is kept on
// the phone at once and home sends it (HomeCards.tsx), so nothing said here is lost.
// The only number shown is the download's own.
import React from 'react';
import { AccessibilityInfo, AppState, BackHandler, Keyboard, Linking, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as WebBrowser from 'expo-web-browser';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Button, RestoreButton, Text, TextField, ThemeProvider, tokens, useHaptics, useKeyboardInset, useKeyboardRide, useTheme } from '@hatch/kit';
import HatchRuntime from '../../../modules/hatch-runtime';
import HatchLauncher from '../../../modules/hatch-launcher';
import * as engine from '../engine/client';
import { useEngine } from '../engine/useEngine';
import EngineSetup from '../engine/EngineSetup';
import type { EngineStatus } from '../engine/types';
import ScreenStatusBar from '../ui/ScreenStatusBar';
import HeroWave, { heroTop, HERO_H, liftedContentTop } from './HeroWave';
import WishBar from './WishBar';
import { hatchEngine, needsTermux, useSteadyStatus } from './engineStatus';
import { linkGoal, retriesItself, stepFor, type Goal } from './flow';
import { IDEAS, ideasFor, type Idea } from './ideas';
import { openStorageSettings } from './permissions';
import { readyLine } from './readyLine';
import { toFront } from './open';
import { goal as keptGoal, setGoal as keepGoal, setOnboarded } from './store';
import { O } from './strings';

const M = tokens.motion;
const PLANS = 'https://claude.com/pricing';

type Props = {
  /** Over: home is next. `link`: what to open there (somebody sent it). */
  onFinish(link: string | null): void;
  /** Only Sign in with Claude (home's card, the setup screen, a signed-out phone). */
  signInOnly?: boolean;
};

/** Always in Hatch's own look, whatever theme.json says. */
export default function FirstRun(props: Props) {
  return (
    <ThemeProvider fixed>
      <Steps {...props} />
    </ThemeProvider>
  );
}

function Steps({ onFinish, signInOnly = false }: Props) {
  const h = useHaptics();
  const st = useEngine();
  const status = useSteadyStatus();
  const [goal, setGoalHere] = React.useState<Goal | null>(keptGoal);
  const [files, setFiles] = React.useState(() => HatchRuntime.hasAllFilesAccess());
  const [refused, setRefused] = React.useState(false);
  /** The words to change, back in the field. */
  const [words, setWords] = React.useState('');
  const setGoal = (g: Goal | null) => {
    keepGoal(g);
    setGoalHere(g);
  };

  const facts = { files, signedIn: st.loggedIn };
  const step = signInOnly ? (st.loggedIn === true ? 'done' : 'signin') : stepFor(goal, facts);

  // Back from Android's settings: what is true now.
  const asked = React.useRef(false);
  React.useEffect(() => {
    const sub = AppState.addEventListener('change', (a) => {
      if (a !== 'active') return;
      const ok = HatchRuntime.hasAllFilesAccess();
      setFiles(ok);
      if (asked.current) setRefused(!ok);
      const s = hatchEngine.status();
      if (s.phase === 'failed' && s.reason === 'storage') void hatchEngine.retry();
    });
    return () => sub.remove();
  }, []);

  // The engine has waited for the folder (EngineV2.kt): on it goes.
  React.useEffect(() => {
    if (files) void hatchEngine.start();
  }, [files]);

  // A link that opened Hatch before it had its folder (Share.kt folderFirst).
  const sentLink = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (signInOnly) return;
    const take = (url: string | null | undefined) => {
      const g = linkGoal(url);
      if (!g) return;
      sentLink.current = g.link;
      // Somebody who already said what they want goes on with that; the link opens as well.
      if (keptGoal()?.kind !== 'wish') setGoal(g);
    };
    Linking.getInitialURL().then(take, () => {});
    const sub = Linking.addEventListener('url', (e) => take(e.url));
    return () => sub.remove();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const over = React.useRef(false);
  const finish = () => {
    if (over.current) return;
    over.current = true;
    Keyboard.dismiss();
    const link = goal?.kind === 'link' ? goal.link : sentLink.current;
    // A wish stays kept: home sends it. The rest is done with.
    if (!signInOnly) setOnboarded();
    if (goal && goal.kind !== 'wish') keepGoal(null);
    onFinish(link);
  };
  React.useEffect(() => {
    if (step !== 'done') return;
    h.done();
    // Signed in in the browser: Hatch comes back by itself.
    if (AppState.currentState !== 'active') toFront();
    finish();
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = () => {
    setWords(goal?.kind === 'wish' ? goal.text : '');
    setGoal(null);
  };
  // Back: to the words; from there, out of Hatch as from any app.
  React.useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (signInOnly) {
        finish();
        return true;
      }
      if (step === 'wish') return false;
      change();
      return true;
    });
    return () => sub.remove();
  }); // every render: the handler needs the current step

  const wish = (text: string) => {
    const idea = IDEAS.some((i) => i.text === text);
    setGoal({ kind: 'wish', text, idea, id: `wish-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}` });
  };

  // This phone cannot run Hatch by itself: Termux, by hand (engine/EngineSetup.tsx).
  if (step === 'signin' && !st.connected && needsTermux(status)) return <EngineSetup onDone={() => {}} onSkip={finish} />;

  const card = goal?.kind === 'wish' ? <WishCard text={goal.text} onChange={signInOnly ? undefined : change} /> : null;
  if (step === 'wish') return <Wish words={words} onWish={wish} onLook={() => setGoal({ kind: 'look' })} />;
  if (step === 'folder')
    return (
      <Screen
        title={O.folderTitle}
        above={card}
        footer={
          <Button
            title={O.folderButton}
            size="large"
            style={{ marginHorizontal: tokens.bar.sideMargin }}
            onPress={() => {
              asked.current = true;
              HatchRuntime.requestAllFilesAccess();
            }}
          />
        }
      >
        <Text color="onSurfaceVariant" accessibilityLiveRegion="polite">
          {refused ? O.folderRefused : O.folderBody}
        </Text>
      </Screen>
    );
  return <SignIn status={status} card={card} onLook={finish} lookLabel={signInOnly ? O.notNow : O.look} />;
}

// ---- The screens ------------------------------------------------------------------

/** One headline, what belongs to it, and what to tap within reach of a thumb. Rides on the keyboard. */
function Screen({ title, progress = null, above, children, footer, corner, onKeyboard }: { title: string; progress?: number | null; above?: React.ReactNode; children?: React.ReactNode; footer: React.ReactNode; corner?: React.ReactNode; onKeyboard?(up: boolean): void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const [kb, probe] = useKeyboardInset('first run');
  const gap = insets.bottom + tokens.bar.bottomGap;
  const lifted = kb > 0 ? Math.max(0, kb + t.space.sm - gap) : 0;
  const ride = useKeyboardRide(lifted);
  const riding = useAnimatedStyle(() => ({ transform: [{ translateY: -ride.value }] }));
  const up = kb > 0;
  React.useEffect(() => onKeyboard?.(up), [up]); // eslint-disable-line react-hooks/exhaustive-deps

  // The wave: tall while there is room for it. It fills with the download.
  const small = up || fontScale > 1.3;
  const lift = useSharedValue(small ? 1 : 0);
  React.useEffect(() => {
    lift.value = withSpring(small ? 1 : 0, M.spring.spatial);
  }, [small, lift]);
  const fill = useSharedValue(progress ?? -1);
  React.useEffect(() => {
    fill.value = progress === null ? -1 : withTiming(progress, { duration: M.duration.medium });
  }, [progress, fill]);
  const still = useSharedValue(0);

  // TalkBack hears where it is; the words come in once.
  const reduced = useReducedMotion();
  const seen = useSharedValue(reduced ? 1 : 0);
  React.useEffect(() => {
    AccessibilityInfo.announceForAccessibility(title);
    seen.value = withTiming(1, { duration: M.duration.medium });
  }, [title, seen]);
  const comes = useAnimatedStyle(() => ({ opacity: seen.value }));

  const top = small ? liftedContentTop(insets.top, t.space.lg) : heroTop(height, insets.top) + HERO_H;
  return (
    <View style={{ flex: 1, backgroundColor: t.colors.surface }}>
      <ScreenStatusBar />
      <HeroWave progress={fill} pulse={still} shrink={still} lift={lift} />
      <Animated.View collapsable={false} style={[styles.column, { marginTop: top + lifted, paddingBottom: gap }, riding]}>
        <Animated.View collapsable={false} style={[styles.shrink, comes]}>
          <ScrollView style={styles.shrink} contentContainerStyle={{ paddingHorizontal: t.space.xl, paddingBottom: t.space.lg, gap: t.space.md }} keyboardShouldPersistTaps="handled">
            {above}
            <Text variant="display" accessibilityRole="header">
              {title}
            </Text>
            {children}
          </ScrollView>
        </Animated.View>
        {footer}
      </Animated.View>
      {/* Room for the small ways in beside the question: Restore, and Look around. */}
      <View pointerEvents="box-none" style={[styles.corner, { top: insets.top + t.space.xs, right: t.space.sm }]}>
        {corner}
      </View>
      {probe}
    </View>
  );
}

function Wish({ words, onWish, onLook }: { words: string; onWish(text: string): void; onLook(): void }) {
  const t = useTheme();
  const [typing, setTyping] = React.useState(!!words);
  const ideas = useIdeas();
  return (
    <Screen title={O.wishTitle} footer={<WishBar words={words} onSay={onWish} />} corner={
        <View style={{ flexDirection: 'row' }}>
          <RestoreButton first title={O.restore} />
          <Button title={O.look} variant="text" onPress={onLook} />
        </View>
      } onKeyboard={setTyping}>
      <Text color="onSurfaceVariant">{O.wishBody}</Text>
      {typing ? null : <View style={{ gap: t.space.sm, paddingTop: t.space.sm }}>{ideas?.map((i) => <IdeaRow key={i.text} idea={i} onPress={() => onWish(i.text)} />)}</View>}
    </Screen>
  );
}

/** Chosen before they show, so nothing moves under a finger. */
function useIdeas(): Idea[] | null {
  const [ideas, setIdeas] = React.useState<Idea[] | null>(null);
  React.useEffect(() => {
    let live = true;
    // The first look at the apps can take seconds on a new phone: then the ideas everyone gets, and they stay.
    const show = (apps: Parameters<typeof ideasFor>[0]) => live && setIdeas((now) => now ?? ideasFor(apps));
    const late = setTimeout(() => show([]), 600);
    (HatchLauncher?.listApps() ?? Promise.resolve([])).catch(() => []).then(show);
    return () => {
      live = false;
      clearTimeout(late);
    };
  }, []);
  return ideas;
}

function IdeaRow({ idea, onPress }: { idea: Idea; onPress(): void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      android_ripple={{ color: t.colors.surfaceContainerHighest }}
      style={[styles.row, { gap: t.space.md, paddingHorizontal: t.space.lg, paddingVertical: t.space.md, borderRadius: t.radius.md, backgroundColor: t.colors.surfaceContainerLow }]}
    >
      <MaterialCommunityIcons name={idea.glyph as never} size={22} color={t.colors.primary} />
      <Text style={{ flex: 1 }}>{idea.text}</Text>
    </Pressable>
  );
}

/** Their words, kept in sight while the last things are done. */
function WishCard({ text, onChange }: { text: string; onChange?(): void }) {
  const t = useTheme();
  return (
    <Pressable
      onPress={onChange}
      disabled={!onChange}
      accessibilityRole={onChange ? 'button' : 'text'}
      accessibilityLabel={`${O.yours}: ${text}`}
      accessibilityHint={onChange ? O.change : undefined}
      android_ripple={{ color: t.colors.surfaceContainerHighest }}
      style={[styles.row, { gap: t.space.md, padding: t.space.lg, marginBottom: t.space.md, borderRadius: t.radius.lg, backgroundColor: t.colors.surfaceContainerLow }]}
    >
      <Text variant="title" numberOfLines={4} style={{ flex: 1 }}>
        {text}
      </Text>
      {onChange ? <MaterialCommunityIcons name="pencil-outline" size={20} color={t.colors.onSurfaceVariant} /> : null}
    </Pressable>
  );
}

function SignIn({ status, card, onLook, lookLabel }: { status: EngineStatus; card: React.ReactNode; onLook(): void; lookLabel: string }) {
  const t = useTheme();
  const st = useEngine();
  const [wanted, setWanted] = React.useState(false);
  const [noPlan, setNoPlan] = React.useState(false);
  const [code, setCode] = React.useState('');
  const { stage, url } = st.login;

  // Tapped before Hatch was ready: sign-in opens the moment it is.
  const [asking, setAsking] = React.useState(false);
  React.useEffect(() => {
    if (!asking || !st.connected) return;
    setAsking(false);
    engine.startLogin();
  }, [asking, st.connected]);
  const signIn = () => {
    setWanted(true);
    setAsking(true);
  };
  // Claude's own page, in a browser tab over Hatch. Never over another app: it waits until Hatch is in front.
  const opened = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (stage === 'starting') opened.current = null; // asked for again: the same address opens again
    if (!wanted || stage !== 'url' || !url) return;
    const open = () => {
      if (AppState.currentState !== 'active' || opened.current === url) return;
      opened.current = url;
      WebBrowser.openBrowserAsync(url, { showTitle: false, enableBarCollapsing: true }).catch(() => {});
    };
    open();
    const sub = AppState.addEventListener('change', open);
    return () => sub.remove();
  }, [wanted, stage, url]);

  const inBrowser = wanted && stage === 'url';
  const line = st.connected ? null : readyLine(status);
  const failed = !st.connected && status.phase === 'failed' && status.reason !== 'folder';
  const p = status.phase === 'downloading' ? (status.progress?.fraction ?? null) : null;
  const waitsForSelf = retriesItself(status);

  let main: { title: string; onPress(): void } = { title: O.signinButton, onPress: signIn };
  if (code.trim()) main = { title: O.signinSend, onPress: () => engine.sendLoginCode(code.trim()) };
  else if (inBrowser) main = { title: O.signinAgain, onPress: signIn };
  else if (failed && status.reason === 'storage') main = { title: O.freeUp, onPress: () => void openStorageSettings() };
  else if (failed && !waitsForSelf) main = { title: O.retry, onPress: () => void hatchEngine.retry() };
  const waiting = !failed && (asking || stage === 'starting');

  return (
    <Screen
      title={O.signinTitle}
      above={card}
      progress={p}
      footer={
        <View style={{ gap: t.space.sm, paddingHorizontal: t.space.lg }}>
          <Button title={lookLabel} variant="text" onPress={onLook} />
          <Button title={main.title} size="large" onPress={main.onPress} disabled={waiting} />
        </View>
      }
    >
      <Text color="onSurfaceVariant">{inBrowser ? O.signinOpen : O.signinBody}</Text>
      {inBrowser ? <TextField label={O.signinPasteCode} value={code} onChangeText={setCode} /> : null}
      {stage === 'failed' ? (
        <Text color="error" accessibilityLiveRegion="polite">
          {O.signinFailed}
        </Text>
      ) : null}
      {line ? (
        <Text variant="label" color={failed ? 'error' : 'onSurfaceVariant'}>
          {line}
        </Text>
      ) : null}
      {waiting && !st.connected ? <Text color="onSurfaceVariant">{O.signinWaiting}</Text> : null}
      {inBrowser ? null : noPlan ? (
        <View style={{ gap: t.space.xs }}>
          <Text color="onSurfaceVariant" accessibilityLiveRegion="polite">
            {O.noPlanBody}
          </Text>
          <Button title={O.noPlanButton} variant="text" onPress={() => void WebBrowser.openBrowserAsync(PLANS).catch(() => {})} style={styles.inline} />
        </View>
      ) : (
        <Button title={O.noPlan} variant="text" onPress={() => setNoPlan(true)} style={styles.inline} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  column: { flex: 1, justifyContent: 'flex-end' },
  shrink: { flexShrink: 1 },
  corner: { position: 'absolute' },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: tokens.touch.min, overflow: 'hidden' },
  inline: { alignSelf: 'flex-start', marginLeft: -12 },
});
