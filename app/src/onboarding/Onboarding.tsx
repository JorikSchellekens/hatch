// The first-run tour (SPEC 5, DESIGN 9, INTERACTION 4.13): teach by doing,
// and fold in the real setup at the right moments. Order and rules live in
// flow.ts (unit tested); this file wires them to the screens.
//
//   hello    apps hatch out of the wave
//   files    Hatch's folder (the system's own screen); the engine starts after
//   talk     hold the practice bar and say something (the microphone is asked
//            for on that first hold, nothing is sent)
//   change   a live little app changes when they pick or say a change; Undo
//   actions  a phone runs "Log a glass of water" from its bar
//   rules    When / If / Do click together, the phone does it; optional
//            notification access, with its one-line why
//   rescue   the Quick Settings tile; Add the tile (the system's prompt)
//   yours    what stays on the phone; optional Google backup
//   signin   Sign in with Claude (waits for the engine, which downloads while
//            the scenes above play: the wave at the top fills as it goes)
//   extras   notifications, nearby, install apps, never sleeping (optional)
//   home     Set Hatch as the home app (the system's picker, optional)
//   first    three ideas or say your own: a real first app, then home
//
// Look: Hatch's own fixed look (ThemeProvider fixed, like the rescue and
// Getting fixed): it runs before home can be trusted and reads nothing from
// home, ui.json or theme.json. One hero wave carries through every step (it
// never restarts), soft colour fields drift behind for depth, big type, one
// main button. Skippable (Skip, top right), resumable (the step is saved), and
// the system back gesture goes one step back. All motion is on the UI thread
// (Reanimated, Skia); "Remove animations" stills it.
import React from 'react';
import { AppState, BackHandler, Keyboard, Platform, Pressable, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
  type EntryExitAnimationFunction,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';
import { Button, Text, ThemeProvider, tokens, useHaptics, useTheme } from '@hatch/kit';
import HatchRuntime from '../../../modules/hatch-runtime';
import HatchLauncher from '../../../modules/hatch-launcher';
import * as engine from '../engine/client';
import { useEngine } from '../engine/useEngine';
import EngineSetup from '../engine/EngineSetup';
import { S } from '../strings';
import Backdrop from './Backdrop';
import HeroWave, { HERO_H, HERO_LIFT, heroTop, liftedContentTop } from './HeroWave';
import PermissionList from './PermissionList';
import PracticeBar, { type PracticeBarHandle } from './PracticeBar';
import { hatchEngine, needsTermux, useEngineStatus } from './engineStatus';
import { EXTRA_IDS, EXTRA_ITEMS, allowEverything, askNotificationAccess, checkAll, openBackupSettings, untilBack, type PermId } from './permissions';
import { STEPS, TEACHING, dots as dotsFor, firstShownFrom, nextStep, prevStep, resumeStep, shows, skipTour, type Facts, type Step } from './flow';
import { O } from './strings';
import { extrasSeen as readExtrasSeen, saveStep, setExtrasSeen, setOnboarded, setTourOffered, setTourRequested } from './store';
import { FilesStage, HELLO_GLYPHS, HelloStage, TalkStage } from './scenes/intro';
import { ActionsStage, ChangeStage, useChangeDemo } from './scenes/change';
import { DotsAccessRow, HomeStage, RescueStage, RulesStage, YoursStage } from './scenes/more';

const M = tokens.motion;
const B = tokens.bar;
const EMPH = Easing.bezier(...M.easing.emphasized);

/** Steps with the practice bar at the bottom (where the real bar sits on home). */
const WITH_BAR: ReadonlySet<Step> = new Set<Step>(['talk', 'change', 'first']);
const withBarStep = (s: Step) => WITH_BAR.has(s);
/** Steps that keep the big hero wave in the upper third; the rest lift it to the top. */
const HERO: ReadonlySet<Step> = new Set<Step>(['hello', 'files', 'signin', 'first']);

const enter: EntryExitAnimationFunction = () => {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ translateY: 18 }, { scale: 0.985 }] },
    animations: {
      opacity: withTiming(1, { duration: M.duration.long, easing: EMPH }),
      transform: [{ translateY: withTiming(0, { duration: M.duration.long, easing: EMPH }) }, { scale: withTiming(1, { duration: M.duration.long, easing: EMPH }) }],
    },
  };
};
const exit: EntryExitAnimationFunction = () => {
  'worklet';
  return {
    initialValues: { opacity: 1, transform: [{ translateY: 0 }, { scale: 1 }] },
    animations: {
      opacity: withTiming(0, { duration: M.duration.medium, easing: EMPH }),
      transform: [{ translateY: withTiming(-12, { duration: M.duration.medium, easing: EMPH }) }, { scale: withTiming(0.985, { duration: M.duration.medium, easing: EMPH }) }],
    },
  };
};

type Action = { label: string; onPress: () => void; disabled?: boolean };
type Screen = { title: string; body?: string | null; stage?: React.ReactNode; button?: Action | null; secondary?: Action | null };

export type OnboardingProps = {
  onFinish: () => void;
  /** Where an unfinished first run left off (flow.resumeStep). */
  startAt?: string | null;
  /** The tour again: Hatch is already set up. */
  tour?: boolean;
};

export default function Onboarding(props: OnboardingProps) {
  return (
    <ThemeProvider fixed>
      <Tour {...props} />
    </ThemeProvider>
  );
}

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

function Tour({ onFinish, startAt = null, tour = false }: OnboardingProps) {
  const t = useTheme();
  const h = useHaptics();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const st = useEngine();
  const status = useEngineStatus();

  // ---- What is already true ---------------------------------------------------
  const [files, setFiles] = React.useState(() => safe(() => HatchRuntime.hasAllFilesAccess(), false));
  const [isHome, setIsHome] = React.useState(() => safe(() => !!HatchLauncher?.isDefaultHome(), false));
  const [dotsOn, setDotsOn] = React.useState(() => safe(() => !!HatchLauncher?.hasNotificationAccess(), false));
  const [tileAdded, setTileAdded] = React.useState(() => safe(() => HatchLauncher?.rescueTileAdded?.() ?? false, false));
  const [extrasDone, setExtrasDone] = React.useState(readExtrasSeen);
  React.useEffect(() => {
    const sub = AppState.addEventListener('change', (a) => {
      if (a !== 'active') return;
      setFiles(safe(() => HatchRuntime.hasAllFilesAccess(), false));
      setIsHome(safe(() => !!HatchLauncher?.isDefaultHome(), false));
      setDotsOn(safe(() => !!HatchLauncher?.hasNotificationAccess(), false));
      setTileAdded(safe(() => HatchLauncher?.rescueTileAdded?.() ?? false, false));
    });
    return () => sub.remove();
  }, []);
  const facts: Facts = { files, signedIn: st.loggedIn ?? null, isHome, extrasSeen: extrasDone, tour };

  // ---- Where we are -------------------------------------------------------------
  const [step, setStepRaw] = React.useState<Step>(() => (tour ? 'hello' : resumeStep(startAt, facts)));
  const setStep = React.useCallback(
    (s: Step) => {
      setStepRaw(s);
      if (!tour) saveStep(s);
    },
    [tour]
  );
  const next = () => {
    Keyboard.dismiss();
    setStep(nextStep(step, facts));
  };
  const skip = () => setStep(skipTour(step, facts));
  const { count: dotCount, index: dotIndex } = dotsFor(step, facts);

  // A setup step that got done (files allowed, Hatch made the home app) moves on by itself.
  // Sign in moves on after its own "You're in" moment (below).
  React.useEffect(() => {
    if (step !== 'signin' && !shows(step, facts)) setStep(firstShownFrom(step, facts));
  }, [step, files, isHome]); // eslint-disable-line react-hooks/exhaustive-deps

  // The system back gesture: one step back (never out of the tour by accident).
  React.useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const p = prevStep(step, facts);
      if (p) setStep(p);
      return true;
    });
    return () => sub.remove();
  }); // every render: the handler needs the current step

  // ---- The hero wave, the backdrop ---------------------------------------------
  const progress = useSharedValue(-1);
  const pulse = useSharedValue(0);
  const shrink = useSharedValue(0);
  const lift = useSharedValue(HERO.has(step) ? 0 : 1);
  const mood = useSharedValue(0);
  const lifted = !HERO.has(step);
  React.useEffect(() => {
    lift.value = withSpring(lifted ? 1 : 0, M.spring.spatial);
  }, [lifted, lift]);
  React.useEffect(() => {
    mood.value = withTiming(STEPS.indexOf(step) / (STEPS.length - 1), { duration: 1200, easing: EMPH });
  }, [step, mood]);
  const celebrate = React.useCallback(() => {
    pulse.value = 0;
    pulse.value = withTiming(1, { duration: M.duration.long + M.duration.medium, easing: EMPH });
    h.done();
  }, [pulse, h]);

  // ---- The engine: starts once files are allowed, downloads while the scenes play --
  const started = React.useRef(false);
  React.useEffect(() => {
    if (!files || started.current || tour) return;
    started.current = true;
    void hatchEngine.start();
  }, [files, tour]);
  const engineBusy = files && !tour && status.phase !== 'ready' && status.phase !== 'failed';
  const [readyFlash, setReadyFlash] = React.useState(false);
  const sawBusy = React.useRef(false);
  React.useEffect(() => {
    if (engineBusy) sawBusy.current = true;
    if (!files || tour) {
      progress.value = withTiming(-1, { duration: 0 });
      return;
    }
    const p = status.phase;
    if (p === 'ready') {
      progress.value = -1;
      if (sawBusy.current) {
        sawBusy.current = false;
        celebrate();
        setReadyFlash(true);
        const id = setTimeout(() => setReadyFlash(false), 2600);
        return () => clearTimeout(id);
      }
      return;
    }
    const was = progress.value;
    const target =
      p === 'downloading' ? 0.05 + 0.75 * (status.progress?.fraction ?? 0.3) :
      p === 'preparing' ? (status.progress?.fraction != null && status.engine === 'termux' ? status.progress.fraction : 0.85) :
      p === 'starting' ? 0.95 :
      p === 'failed' ? Math.max(0.02, was) : 0.02;
    if (was < 0) progress.value = 0;
    progress.value = withTiming(target, { duration: M.duration.medium, easing: EMPH });
  }, [files, tour, status.phase, status.progress?.fraction]); // eslint-disable-line react-hooks/exhaustive-deps
  const caption = !files || tour ? null : status.phase === 'failed' ? O.engineStuckLine : readyFlash ? O.engineReadyLine : engineBusy ? O.engineLine : null;

  // ---- The practice bar ---------------------------------------------------------
  const bar = React.useRef<PracticeBarHandle>(null);
  const [undoFn, setUndoFn] = React.useState<(() => void) | null>(null);
  const setUndo = React.useCallback((fn: (() => void) | null) => setUndoFn(() => fn), []);
  const [heard, setHeard] = React.useState<string | null>(null);
  const [water, setWater] = React.useState(3);
  const addWater = React.useCallback(() => setWater((n) => n + 1), []);
  const demo = useChangeDemo(bar, setUndo);
  React.useEffect(() => {
    if (step !== 'change') setUndo(null);
    bar.current?.idle();
  }, [step, setUndo]);

  // ---- Sign in --------------------------------------------------------------------
  const [signing, setSigning] = React.useState(false);
  const [signedIn, setSignedIn] = React.useState(false);
  const [code, setCode] = React.useState('');
  const openedUrl = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (step === 'signin' && st.loggedIn === true && !signing) next(); // already signed in
  }, [step, st.loggedIn]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (step !== 'signin' || !signing) return;
    if (st.login.stage === 'url' && st.login.url && openedUrl.current !== st.login.url) {
      openedUrl.current = st.login.url;
      WebBrowser.openBrowserAsync(st.login.url, { showTitle: false, enableBarCollapsing: true }).catch(() => {});
    }
    if ((st.login.stage === 'done' || st.loggedIn === true) && !signedIn) {
      setSignedIn(true);
      celebrate();
      const id = setTimeout(next, 1400);
      return () => clearTimeout(id);
    }
  }, [step, signing, st.login.stage, st.login.url, st.loggedIn]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Rules: notification access ------------------------------------------------------
  const [dotsHint, setDotsHint] = React.useState<string | null>(null);
  const allowDots = async () => {
    setDotsOn(await askNotificationAccess(setDotsHint));
    setDotsHint(null);
  };

  // ---- Rescue tile ---------------------------------------------------------------------
  const [tileNote, setTileNote] = React.useState<string | null>(null);
  const addTile = async () => {
    const ok = (await HatchLauncher?.addRescueTile?.().catch(() => false)) ?? false;
    const added = ok || safe(() => HatchLauncher?.rescueTileAdded?.() ?? false, false);
    setTileAdded(added);
    setTileNote(added ? O.rescueAdded : S.rescueAddTileHint);
    if (added) h.done();
  };

  // ---- Extras ----------------------------------------------------------------------------
  const [ticks, setTicks] = React.useState<Partial<Record<PermId, boolean>>>({});
  const [permHint, setPermHint] = React.useState<string | null>(null);
  const [walking, setWalking] = React.useState(false);
  const [current, setCurrent] = React.useState<PermId[]>([]);
  const refreshTicks = React.useCallback(async () => {
    const r = await checkAll();
    setTicks(r);
    return r;
  }, []);
  React.useEffect(() => {
    if (step !== 'extras') return;
    void refreshTicks();
    const sub = AppState.addEventListener('change', (a) => a === 'active' && void refreshTicks());
    return () => sub.remove();
  }, [step, refreshTicks]);
  const extrasAllDone = EXTRA_IDS.every((id) => ticks[id]);
  const leaveExtras = () => {
    setExtrasSeen();
    setExtrasDone(true);
    setStep(nextStep('extras', { ...facts, extrasSeen: true }));
  };

  // ---- Finish ----------------------------------------------------------------------------
  const finished = React.useRef(false);
  const finish = React.useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    setOnboarded(true);
    saveStep(null);
    setTourRequested(false);
    setTourOffered();
    onFinish();
  }, [onFinish]);

  // ---- The finale --------------------------------------------------------------------------
  const [picked, setPicked] = React.useState<string | null>(null);
  const fade = useSharedValue(1);
  const canMake = st.loggedIn === true;
  const pick = (text: string) => {
    if (picked || !canMake) return;
    h.tap();
    setPicked(text);
    // The chip fills primary for 150 ms; then the hero wave shrinks into the bar, where home's bar will be.
    setTimeout(() => {
      fade.value = withTiming(0, { duration: M.duration.short });
      shrink.value = withSpring(1, M.spring.spatial);
    }, M.duration.short);
    setTimeout(() => {
      engine.ask(text, null, 'new');
      finish();
    }, M.duration.short + 420);
  };
  const fadeStyle = useAnimatedStyle(() => ({ opacity: fade.value }));

  // ---- Heard words, per scene ---------------------------------------------------------------
  const onHeard = (text: string) => {
    if (step === 'talk') {
      setHeard(text);
      bar.current?.done();
    } else if (step === 'change') demo.say(text);
    else if (step === 'first') pick(text);
  };

  // ---- Layout -----------------------------------------------------------------------------------
  const [bottomH, setBottomH] = React.useState(0);
  // Keyboard (owner, build 227: typing in the practice bar hid Next): the bottom row (Next and the
  // bar) rides on top of the keyboard, whether or not the window resized for it, the same way as
  // the real bar (bar/HatchBar.tsx): edge to edge, the reported height is short by the nav bar.
  const [kb, setKb] = React.useState(0);
  const [resizedBy, setResizedBy] = React.useState(0);
  const maxRootH = React.useRef(0);
  const navUnderKb = Platform.OS === 'android' ? insets.bottom : 0;
  React.useEffect(() => {
    const a = Keyboard.addListener('keyboardDidShow', (e) => setKb(e.endCoordinates.height + navUnderKb));
    const c = Keyboard.addListener('keyboardDidChangeFrame', (e) => {
      if (e.endCoordinates.height > 0 && e.endCoordinates.screenY < height) setKb(e.endCoordinates.height + navUnderKb);
    });
    const b = Keyboard.addListener('keyboardDidHide', () => setKb(0));
    return () => {
      a.remove();
      b.remove();
      c.remove();
    };
  }, [height, navUnderKb]);
  const bottomPad = kb > 0 ? Math.max(0, kb - resizedBy) + (withBarStep(step) ? B.bottomGap : t.space.lg) : null;
  const topHero = heroTop(height, insets.top) + HERO_H + t.space.lg;
  const topLifted = liftedContentTop(insets.top, t.space.lg) + 16;
  const contentStyle = useAnimatedStyle(() => ({ top: topHero + (topLifted - topHero) * lift.value }));
  const captionStyle = useAnimatedStyle(() => ({ opacity: lift.value, transform: [{ translateY: (1 - lift.value) * -8 }] }));

  // Termux fallback: the old engine setup screens, full screen, at sign in.
  if (step === 'signin' && files && needsTermux(status)) {
    return <EngineSetup onDone={next} onSkip={next} />;
  }

  const screen = describe();
  function describe(): Screen {
    switch (step) {
      case 'hello':
        return { title: O.helloTitle, body: O.helloBody, stage: <HelloStage />, button: { label: O.helloButton, onPress: next } };
      case 'files':
        return {
          title: O.filesTitle,
          body: O.filesBody,
          stage: <FilesStage />,
          button: {
            label: O.filesButton,
            onPress: async () => {
              safe(() => HatchRuntime.requestAllFilesAccess(), undefined);
              await untilBack();
              setFiles(safe(() => HatchRuntime.hasAllFilesAccess(), false));
            },
          },
        };
      case 'talk':
        return { title: O.talkTitle, body: O.talkBody, stage: <TalkStage heard={heard} />, button: { label: O.next, onPress: next } };
      case 'change':
        return { title: O.changeTitle, body: O.changeBody, stage: <ChangeStage demo={demo} water={water} onAdd={addWater} />, button: { label: O.next, onPress: next } };
      case 'actions':
        return { title: O.actionsTitle, body: O.actionsBody, stage: <ActionsStage water={water} onLog={addWater} />, button: { label: O.next, onPress: next } };
      case 'rules':
        return {
          title: O.rulesTitle,
          body: O.rulesBody,
          stage: <RulesStage footer={HatchLauncher ? <DotsAccessRow granted={dotsOn} hint={dotsHint} onAllow={() => void allowDots()} /> : null} />,
          button: { label: O.next, onPress: next },
        };
      case 'rescue': {
        const canAdd = !!HatchLauncher?.addRescueTile && !tileAdded;
        return {
          title: O.rescueTitle,
          body: O.rescueBody,
          stage: (
            <View style={{ flex: 1, alignSelf: 'stretch' }}>
              <RescueStage />
              {tileNote ? (
                <Text variant="label" color={tileAdded ? 'primary' : 'onSurfaceVariant'} style={styles.center} accessibilityLiveRegion="polite">
                  {tileNote}
                </Text>
              ) : null}
            </View>
          ),
          button: canAdd ? { label: O.rescueAdd, onPress: () => void addTile() } : { label: O.next, onPress: next },
          secondary: canAdd ? { label: O.rescueNotNow, onPress: next } : null,
        };
      }
      case 'yours':
        return {
          title: O.yoursTitle,
          stage: <YoursStage />,
          button: { label: O.next, onPress: next },
          secondary: tour ? null : { label: O.yoursBackup, onPress: () => void openBackupSettings() },
        };
      case 'signin': {
        if (signedIn) return { title: O.signinSuccess };
        const waiting = status.phase !== 'ready' && !tour;
        const failed = signing && st.login.stage === 'failed';
        const codeShown = signing && st.login.stage === 'url';
        return {
          title: O.signinTitle,
          body: waiting ? (status.phase === 'failed' ? O.failedOther : O.signinWaiting) : failed ? O.signinFailed : O.signinBody,
          stage: codeShown ? (
            <View style={{ gap: t.space.sm, alignSelf: 'stretch' }}>
              <Text color="onSurfaceVariant" style={styles.center}>
                {O.signinCopyCode}
              </Text>
              <TextInput
                value={code}
                onChangeText={setCode}
                placeholder={O.signinPasteCode}
                placeholderTextColor={t.colors.onSurfaceVariant}
                autoCapitalize="none"
                autoCorrect={false}
                onSubmitEditing={() => code.trim() && engine.sendLoginCode(code.trim())}
                style={[t.type.body as object, styles.field, { color: t.colors.onSurface, backgroundColor: t.colors.surfaceContainerHighest, borderRadius: t.radius.sm }]}
              />
            </View>
          ) : null,
          button: waiting
            ? status.phase === 'failed'
              ? { label: O.retry, onPress: () => void hatchEngine.retry() }
              : { label: O.signinButton, onPress: () => {}, disabled: true }
            : codeShown && code.trim()
              ? { label: O.signinButton, onPress: () => engine.sendLoginCode(code.trim()) }
              : {
                  label: failed ? O.signinRetry : O.signinButton,
                  onPress: () => {
                    openedUrl.current = null;
                    setSigning(true);
                    engine.startLogin();
                  },
                },
          secondary: { label: O.permsSkip, onPress: next },
        };
      }
      case 'extras':
        return {
          title: O.extrasTitle,
          body: permHint ? null : O.extrasBody,
          stage: (
            <View style={{ gap: t.space.md, alignSelf: 'stretch', flexShrink: 1 }}>
              {permHint ? (
                <View style={[styles.hint, { backgroundColor: t.colors.secondaryContainer, borderRadius: t.radius.md, padding: t.space.md, gap: t.space.md }]}>
                  <MaterialCommunityIcons name="information-outline" size={20} color={t.colors.onSecondaryContainer} />
                  <Text variant="label" style={{ flex: 1, color: t.colors.onSecondaryContainer }}>
                    {permHint}
                  </Text>
                </View>
              ) : null}
              <PermissionList ticks={ticks} current={current} items={EXTRA_ITEMS} />
            </View>
          ),
          button: extrasAllDone
            ? { label: O.next, onPress: leaveExtras }
            : {
                label: O.extrasButton,
                disabled: walking,
                onPress: async () => {
                  setWalking(true);
                  try {
                    await allowEverything({ hint: setPermHint, refresh: refreshTicks, current: setCurrent, only: EXTRA_IDS });
                  } finally {
                    setPermHint(null);
                    setWalking(false);
                  }
                  leaveExtras();
                },
              },
          secondary: extrasAllDone ? null : { label: O.permsSkip, onPress: leaveExtras },
        };
      case 'home':
        return {
          title: O.homeTitle,
          body: O.homeBody,
          stage: <HomeStage />,
          button: {
            label: O.homeButton,
            onPress: async () => {
              safe(() => HatchLauncher?.openHomePicker(), undefined);
              await untilBack();
              const now = safe(() => !!HatchLauncher?.isDefaultHome(), false);
              setIsHome(now);
              if (!now) next();
            },
          },
          secondary: { label: O.homeSkip, onPress: next },
        };
      case 'first':
        return {
          title: O.firstTitle,
          body: canMake ? O.firstBodyBar : O.firstNeedsSignIn,
          stage: (
            <View style={styles.chips}>
              {O.chips.map((c, i) => (
                <FinaleChip key={c} label={c} glyph={HELLO_GLYPHS[i] ?? 'shape-outline'} index={i} picked={picked} disabled={!canMake} onPress={() => pick(c)} />
              ))}
            </View>
          ),
          button: canMake ? null : { label: O.firstSignIn, onPress: () => setStep('signin') },
        };
    }
  }

  const withBar = WITH_BAR.has(step);
  const topAction: Action | null = tour
    ? { label: O.close, onPress: finish }
    : step === 'hello'
      ? { label: O.helloSkip, onPress: skip }
      : TEACHING.has(step)
        ? { label: O.skip, onPress: skip }
        : step === 'first'
          ? { label: O.firstLater, onPress: finish }
          : null;

  return (
    <View
      style={[styles.fill, { backgroundColor: t.colors.surface }]}
      onLayout={(e) => {
        const rh = e.nativeEvent.layout.height;
        if (rh > maxRootH.current) maxRootH.current = rh;
        setResizedBy(maxRootH.current - rh);
      }}
      // A tap that nothing else takes (empty space) closes the keyboard of the practice bar.
      onStartShouldSetResponder={() => kb > 0}
      onResponderRelease={() => Keyboard.dismiss()}
    >
      <Backdrop mood={mood} />
      <HeroWave progress={progress} pulse={pulse} shrink={shrink} lift={lift} />
      {caption ? (
        <Animated.View style={[styles.caption, { top: insets.top + HERO_LIFT.cy + tokens.wave.hero.A * HERO_LIFT.amp + 2 }, captionStyle]}>
          <Pressable disabled={status.phase !== 'failed'} onPress={() => void hatchEngine.retry()} hitSlop={12}>
            <Text variant="small" color={status.phase === 'failed' ? 'error' : 'onSurfaceVariant'} accessibilityLiveRegion="polite">
              {caption}
            </Text>
          </Pressable>
        </Animated.View>
      ) : null}
      {topAction ? (
        <Animated.View style={[styles.top, { top: insets.top + 4, right: t.space.sm }, fadeStyle]}>
          <Button title={topAction.label} variant="text" onPress={topAction.onPress} />
        </Animated.View>
      ) : null}
      <Animated.View style={[styles.content, { bottom: bottomH + t.space.md, paddingHorizontal: t.space.xl }, contentStyle, fadeStyle]}>
        <Animated.View key={step} entering={enter} exiting={exit} style={[styles.screen, { gap: t.space.md }]}>
          <Text variant="display" style={styles.center} accessibilityRole="header">
            {screen.title}
          </Text>
          {screen.body ? (
            <Text color="onSurfaceVariant" style={[styles.center, { paddingHorizontal: t.space.sm }]}>
              {screen.body}
            </Text>
          ) : null}
          <View style={styles.stage}>{screen.stage}</View>
        </Animated.View>
      </Animated.View>
      <Animated.View
        onLayout={(e) => setBottomH(e.nativeEvent.layout.height)}
        style={[styles.bottom, { paddingBottom: bottomPad ?? (withBar ? insets.bottom + B.bottomGap : insets.bottom + t.space.lg), gap: t.space.sm }, fadeStyle]}
      >
        <Dots count={dotCount} index={dotIndex} />
        <View style={{ paddingHorizontal: t.space.lg, gap: t.space.xs, alignSelf: 'stretch' }}>
          {screen.secondary ? <Button title={screen.secondary.label} variant="text" onPress={screen.secondary.onPress} /> : null}
          {screen.button ? <Button title={screen.button.label} size="large" disabled={screen.button.disabled} onPress={screen.button.onPress} style={{ alignSelf: 'stretch' }} /> : null}
        </View>
        {withBar ? (
          <View style={{ alignSelf: 'stretch', marginTop: t.space.sm }}>
            <PracticeBar
              ref={bar}
              onHeard={onHeard}
              invite={step === 'talk' && !heard}
              undo={step === 'change' ? undoFn : null}
              disabled={step === 'first' && (!canMake || !!picked)}
            />
          </View>
        ) : null}
      </Animated.View>
    </View>
  );
}

/** Progress dots: the current one grows into a short pill (spring). */
function Dots({ count, index }: { count: number; index: number }) {
  return (
    <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {Array.from({ length: count }, (_, k) => (
        <Dot key={k} on={k === index} />
      ))}
    </View>
  );
}

function Dot({ on }: { on: boolean }) {
  const t = useTheme();
  const p = useSharedValue(on ? 1 : 0);
  React.useEffect(() => {
    p.value = withSpring(on ? 1 : 0, M.spring.spatialFast);
  }, [on, p]);
  const s = useAnimatedStyle(() => ({ width: 6 + 12 * p.value, opacity: 0.3 + 0.7 * p.value }));
  return <Animated.View style={[styles.dot, { backgroundColor: t.colors.onSurface }, s]} />;
}

/** A finale idea: icon tile and words; fills primary for 150 ms when picked, the others fade. */
function FinaleChip({ label, glyph, index, picked, disabled, onPress }: { label: string; glyph: string; index: number; picked: string | null; disabled: boolean; onPress: () => void }) {
  const t = useTheme();
  const mine = picked === label;
  const fade = useSharedValue(0);
  React.useEffect(() => {
    fade.value = withDelay(picked ? 0 : 200 + index * 90, withTiming(picked && !mine ? 0 : 1, { duration: picked ? M.duration.short : M.duration.medium }));
  }, [picked, mine, fade, index]);
  const style = useAnimatedStyle(() => ({ opacity: fade.value * (disabled ? 0.5 : 1), transform: [{ translateY: (1 - fade.value) * (picked ? 0 : 10) }] }));
  return (
    <Animated.View style={[style, { alignSelf: 'stretch' }]}>
      <Pressable
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        style={({ pressed }) => [
          styles.chip,
          {
            borderRadius: t.radius.md,
            backgroundColor: mine ? t.colors.primary : t.colors.surfaceContainerHigh,
            transform: [{ scale: pressed && !picked ? 0.97 : 1 }],
            gap: t.space.md,
          },
        ]}
      >
        <View style={[styles.chipTile, { backgroundColor: mine ? t.colors.onPrimary : t.colors.primaryContainer }]}>
          <MaterialCommunityIcons name={glyph as never} size={20} color={mine ? t.colors.primary : t.colors.onPrimaryContainer} />
        </View>
        <Text variant="label" style={{ flex: 1, color: mine ? t.colors.onPrimary : t.colors.onSurface }}>
          {label}
        </Text>
        <MaterialCommunityIcons name="arrow-right" size={20} color={mine ? t.colors.onPrimary : t.colors.onSurfaceVariant} />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { textAlign: 'center' },
  caption: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  top: { position: 'absolute', zIndex: 2 },
  content: { position: 'absolute', left: 0, right: 0 },
  screen: { flex: 1, alignItems: 'center' },
  stage: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', minHeight: 0 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
  dots: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, marginBottom: 4, height: 6 },
  dot: { height: 6, borderRadius: 3 },
  hint: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  chips: { alignSelf: 'stretch', gap: 10 },
  chip: { minHeight: 60, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', elevation: 1 },
  chipTile: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  field: { minHeight: 48, paddingHorizontal: 16 },
});
