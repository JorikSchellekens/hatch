// Onboarding (SPEC 5, DESIGN 9, INTERACTION 4.13), for the built-in (v2)
// engine: Hello, Getting Hatch ready, Sign in with Claude, Permissions, Keep
// your apps safe, Set as home, Make your first app. The Termux screens only
// appear when the engine falls back to Termux (EngineSetup).
//
// Look: full-screen surface, the hero wave in the upper third on every screen
// (it never restarts: one HeroWave for the whole flow), one display line, at
// most two body lines, one filled 56 dp button, dots above it. Screen changes
// slide the content 24 dp and cross-fade over `long` (emphasized); the wave
// stays put. All motion runs on the UI thread (Reanimated, Skia).
import React from 'react';
import { AppState, Pressable, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type EntryExitAnimationFunction,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';
import { Button, Text, tokens, useHaptics, useTheme } from '@hatch/kit';
import HatchRuntime from '../../../modules/hatch-runtime';
import HatchLauncher from '../../../modules/hatch-launcher';
import * as engine from '../engine/client';
import { useEngine } from '../engine/useEngine';
import EngineSetup from '../engine/EngineSetup';
import HeroWave, { HERO_H, heroTop, liftedContentTop } from './HeroWave';
import PermissionList from './PermissionList';
import { hatchEngine, needsTermux, useEngineStatus } from './engineStatus';
import { PERM_ITEMS, allowEverything, checkAll, openBackupSettings, untilBack, type PermId } from './permissions';
import { O } from './strings';
import { setOnboarded } from './store';

const STEPS = ['hello', 'ready', 'signin', 'perms', 'backup', 'home', 'first'] as const;
type Step = (typeof STEPS)[number];

const M = tokens.motion;
const EMPH = Easing.bezier(...M.easing.emphasized);

const enter: EntryExitAnimationFunction = () => {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ translateX: 24 }] },
    animations: {
      opacity: withTiming(1, { duration: M.duration.long, easing: EMPH }),
      transform: [{ translateX: withTiming(0, { duration: M.duration.long, easing: EMPH }) }],
    },
  };
};
const exit: EntryExitAnimationFunction = () => {
  'worklet';
  return {
    initialValues: { opacity: 1, transform: [{ translateX: 0 }] },
    animations: {
      opacity: withTiming(0, { duration: M.duration.long, easing: EMPH }),
      transform: [{ translateX: withTiming(-24, { duration: M.duration.long, easing: EMPH }) }],
    },
  };
};

type Action = { label: string; onPress: () => void; disabled?: boolean };
type Screen = { title: string; body?: string | null; extra?: React.ReactNode; button?: Action | null; secondary?: Action | null };

export default function Onboarding({ onFinish }: { onFinish: () => void }) {
  const t = useTheme();
  const h = useHaptics();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [i, setI] = React.useState(0);
  const step: Step = STEPS[i];
  const next = React.useCallback(() => setI((x) => Math.min(STEPS.length - 1, x + 1)), []);

  // The one hero wave and its shared values.
  const progress = useSharedValue(-1);
  const pulse = useSharedValue(0);
  const shrink = useSharedValue(0);
  // Screens with a list lift the wave toward the status bar (HeroWave).
  const lifted = step === 'perms';
  const lift = useSharedValue(0);
  React.useEffect(() => {
    lift.value = withSpring(lifted ? 1 : 0, M.spring.spatial);
  }, [lifted, lift]);
  const celebrate = React.useCallback(() => {
    pulse.value = 0;
    pulse.value = withTiming(1, { duration: M.duration.long + M.duration.medium, easing: EMPH });
    h.done();
  }, [pulse, h]);

  // ---- 2. Getting Hatch ready ------------------------------------------
  const status = useEngineStatus();
  const [files, setFiles] = React.useState(() => safe(() => HatchRuntime.hasAllFilesAccess(), false));
  const [readyShown, setReadyShown] = React.useState(false);
  React.useEffect(() => {
    const sub = AppState.addEventListener('change', (a) => a === 'active' && setFiles(safe(() => HatchRuntime.hasAllFilesAccess(), false)));
    return () => sub.remove();
  }, []);
  React.useEffect(() => {
    if (step === 'ready' && files) void hatchEngine.start();
  }, [step, files]);
  React.useEffect(() => {
    if (step !== 'ready') {
      progress.value = withTiming(-1, { duration: 0 });
      return;
    }
    const p = status.phase;
    const target =
      p === 'downloading' ? 0.05 + 0.75 * (status.progress?.fraction ?? 0.3) :
      p === 'preparing' ? (status.progress?.fraction != null && status.engine === 'termux' ? status.progress.fraction : 0.85) :
      p === 'starting' ? 0.95 :
      p === 'ready' ? 1 :
      p === 'idle' ? 0.02 : 0;
    progress.value = withTiming(target, { duration: M.duration.medium, easing: EMPH });
    if (p === 'ready' && !readyShown) {
      setReadyShown(true);
      celebrate();
      const id = setTimeout(() => {
        progress.value = -1;
        next();
      }, 1200);
      return () => clearTimeout(id);
    }
  }, [step, status.phase, status.progress?.fraction]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- 3. Sign in --------------------------------------------------------
  const st = useEngine();
  const [signing, setSigning] = React.useState(false);
  const [signedIn, setSignedIn] = React.useState(false);
  const [code, setCode] = React.useState('');
  const openedUrl = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (step !== 'signin') return;
    if (st.loggedIn === true && !signing) next(); // already signed in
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

  // ---- 4. Permissions ----------------------------------------------------
  const [ticks, setTicks] = React.useState<Partial<Record<PermId, boolean>>>({});
  const [hint, setHint] = React.useState<string | null>(null);
  const [walking, setWalking] = React.useState(false);
  const [current, setCurrent] = React.useState<PermId[]>([]);
  const doneCount = PERM_ITEMS.filter((p) => ticks[p.id]).length;
  const allDone = doneCount === PERM_ITEMS.length;
  // The hero wave fills as permissions are given, like Getting Hatch ready.
  React.useEffect(() => {
    if (step !== 'perms') return;
    if (progress.value < 0) progress.value = 0; // grow from the left, not from the whole wave
    progress.value = withTiming(Math.max(0.02, doneCount / PERM_ITEMS.length), { duration: M.duration.medium, easing: EMPH });
  }, [step, doneCount, progress]);
  // Every tick in during "Allow everything": the Done pulse.
  React.useEffect(() => {
    if (step === 'perms' && walking && allDone) celebrate();
  }, [step, walking, allDone, celebrate]);
  const refreshTicks = React.useCallback(async () => {
    const r = await checkAll();
    setTicks(r);
    return r;
  }, []);
  React.useEffect(() => {
    if (step !== 'perms') return;
    void refreshTicks();
    const sub = AppState.addEventListener('change', (a) => a === 'active' && void refreshTicks());
    return () => sub.remove();
  }, [step, refreshTicks]);

  // ---- 6. Home -----------------------------------------------------------
  React.useEffect(() => {
    if (step === 'home' && safe(() => !!HatchLauncher?.isDefaultHome(), false)) next();
  }, [step, next]);

  // ---- 7. Finale ---------------------------------------------------------
  const [picked, setPicked] = React.useState<string | null>(null);
  const textFade = useSharedValue(1);
  const pick = (chip: string) => {
    if (picked) return;
    h.tap();
    setPicked(chip);
    // The chip fills primary for 150 ms; then the hero wave shrinks into the bar.
    setTimeout(() => {
      textFade.value = withTiming(0, { duration: M.duration.short });
      shrink.value = withSpring(1, M.spring.spatial);
    }, M.duration.short);
    setTimeout(() => {
      engine.ask(chip, null, 'new');
      setOnboarded(true);
      onFinish();
    }, M.duration.short + 420);
  };
  const textStyle = useAnimatedStyle(() => ({ opacity: textFade.value }));
  const [bottomH, setBottomH] = React.useState(0);
  // Content starts under the wave; when the wave lifts, so does the content.
  // The content box ends above the buttons (measured), so a list can scroll.
  const topHero = heroTop(height, insets.top) + HERO_H + t.space.xl;
  const topLifted = liftedContentTop(insets.top, t.space.xl);
  const contentStyle = useAnimatedStyle(() => ({ top: topHero + (topLifted - topHero) * lift.value }));

  // Termux fallback: the old setup screens, full screen.
  if (step === 'ready' && files && needsTermux(status)) {
    return <EngineSetup onDone={next} onSkip={next} />;
  }

  let screen: Screen;
  switch (step) {
    case 'hello':
      screen = { title: O.helloTitle, body: O.helloBody, button: { label: O.helloButton, onPress: next } };
      break;
    case 'ready': {
      if (!files) {
        screen = {
          title: O.readyTitle,
          body: O.readyFiles,
          button: { label: O.readyFilesButton, onPress: () => safe(() => HatchRuntime.requestAllFilesAccess(), undefined) },
        };
        break;
      }
      if (status.phase === 'failed') {
        const why =
          status.reason === 'offline' ? O.failedOffline :
          status.reason === 'download' || status.reason === 'checksum' ? O.failedDownload :
          status.reason === 'storage' ? O.failedStorage : O.failedOther;
        screen = { title: O.readyTitle, body: why, button: { label: O.retry, onPress: () => void hatchEngine.retry() } };
        break;
      }
      const line =
        status.phase === 'ready' ? O.readyDone :
        status.phase === 'starting' ? O.readyStarting :
        status.phase === 'preparing' ? O.readyPreparing : O.readyDownloading;
      screen = {
        title: status.phase === 'ready' ? O.readyDone : O.readyTitle,
        body: status.phase === 'ready' ? null : O.readyBody,
        extra: status.phase === 'ready' ? null : <Text color="onSurfaceVariant" style={styles.center}>{line}</Text>,
        button: null,
        secondary: status.phase === 'ready' ? null : { label: O.permsSkip, onPress: next },
      };
      break;
    }
    case 'signin': {
      if (signedIn) {
        screen = { title: O.signinSuccess };
        break;
      }
      const failed = signing && st.login.stage === 'failed';
      const waiting = signing && st.login.stage === 'url';
      screen = {
        title: O.signinTitle,
        body: failed ? O.signinFailed : O.signinBody,
        extra: waiting ? (
          <View style={{ gap: t.space.sm, alignSelf: 'stretch' }}>
            <Text color="onSurfaceVariant" style={styles.center}>{O.signinCopyCode}</Text>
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
        button: waiting && code.trim()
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
      break;
    }
    case 'perms':
      screen = {
        title: O.permsTitle,
        body: hint ? null : O.permsBody,
        extra: (
          <>
            {hint ? (
              <View style={[styles.hint, { backgroundColor: t.colors.secondaryContainer, borderRadius: t.radius.md, padding: t.space.md, gap: t.space.md }]}>
                <MaterialCommunityIcons name="information-outline" size={20} color={t.colors.onSecondaryContainer} />
                <Text variant="label" style={{ flex: 1, color: t.colors.onSecondaryContainer }}>
                  {hint}
                </Text>
              </View>
            ) : null}
            <PermissionList ticks={ticks} current={current} />
          </>
        ),
        button: allDone
          ? { label: O.next, onPress: next }
          : {
              label: O.permsButton,
              disabled: walking,
              onPress: async () => {
                setWalking(true);
                try {
                  await allowEverything({ hint: setHint, refresh: refreshTicks, current: setCurrent });
                } finally {
                  setHint(null);
                  setWalking(false);
                }
                next();
              },
            },
        secondary: allDone ? null : { label: O.permsSkip, onPress: next },
      };
      break;
    case 'backup':
      screen = {
        title: O.backupTitle,
        body: O.backupBody,
        button: {
          label: O.backupButton,
          onPress: async () => {
            await openBackupSettings();
            next();
          },
        },
        secondary: { label: O.backupSkip, onPress: next },
      };
      break;
    case 'home':
      screen = {
        title: O.homeTitle,
        body: O.homeBody,
        extra: <Text color="onSurfaceVariant" style={styles.center}>{O.homeHint}</Text>,
        button: {
          label: O.homeButton,
          onPress: async () => {
            safe(() => HatchLauncher?.openHomePicker(), undefined);
            await untilBack();
            next();
          },
        },
        secondary: { label: O.homeSkip, onPress: next },
      };
      break;
    case 'first':
      screen = {
        title: O.firstTitle,
        body: O.firstBody,
        extra: (
          <View style={styles.chips}>
            {O.chips.map((c) => (
              <FinaleChip key={c} label={c} picked={picked} onPress={() => pick(c)} />
            ))}
          </View>
        ),
      };
      break;
  }

  return (
    <View style={[styles.fill, { backgroundColor: t.colors.surface }]}>
      <HeroWave progress={progress} pulse={pulse} shrink={shrink} lift={lift} />
      <Animated.View style={[styles.content, { bottom: bottomH + t.space.md, paddingHorizontal: t.space.lg }, contentStyle, textStyle]}>
        <Animated.View key={step} entering={enter} exiting={exit} style={{ gap: t.space.md, alignItems: 'center', maxHeight: '100%' }}>
          <Text variant="display" style={styles.center}>
            {screen.title}
          </Text>
          {screen.body ? (
            <Text color="onSurfaceVariant" numberOfLines={2} style={styles.center}>
              {screen.body}
            </Text>
          ) : null}
          {screen.extra}
        </Animated.View>
      </Animated.View>
      <Animated.View
        onLayout={(e) => setBottomH(e.nativeEvent.layout.height)}
        style={[styles.bottom, { paddingBottom: insets.bottom + t.space.lg, paddingHorizontal: t.space.lg, gap: t.space.sm }, textStyle]}
      >
        <View style={styles.dots} accessibilityElementsHidden>
          {STEPS.map((s, k) => (
            <View key={s} style={{ width: 6, height: 6, borderRadius: 3, marginHorizontal: 4, backgroundColor: t.colors.onSurface, opacity: k === i ? 1 : 0.3 }} />
          ))}
        </View>
        {screen.secondary ? <Button title={screen.secondary.label} variant="text" onPress={screen.secondary.onPress} /> : null}
        {screen.button ? (
          <Button title={screen.button.label} size="large" disabled={screen.button.disabled} onPress={screen.button.onPress} style={{ alignSelf: 'stretch' }} />
        ) : (
          <View style={{ height: 56 }} />
        )}
      </Animated.View>
    </View>
  );
}

/** A finale chip: fills `primary` for 150 ms when picked; the others fade. */
function FinaleChip({ label, picked, onPress }: { label: string; picked: string | null; onPress: () => void }) {
  const t = useTheme();
  const mine = picked === label;
  const fade = useSharedValue(1);
  React.useEffect(() => {
    fade.value = withTiming(picked && !mine ? 0 : 1, { duration: M.duration.short });
  }, [picked, mine, fade]);
  const style = useAnimatedStyle(() => ({ opacity: fade.value }));
  return (
    <Animated.View style={style}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        style={({ pressed }) => [
          styles.chip,
          {
            borderRadius: t.radius.sm,
            backgroundColor: mine ? t.colors.primary : t.colors.surfaceContainerHigh,
            transform: [{ scale: pressed && !picked ? 0.96 : 1 }],
          },
        ]}
      >
        <Text variant="label" style={{ color: mine ? t.colors.onPrimary : t.colors.onSurface }}>
          {label}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { textAlign: 'center' },
  content: { position: 'absolute', left: 0, right: 0 },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center' },
  dots: { flexDirection: 'row', justifyContent: 'center', marginBottom: 8 },
  hint: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 8 },
  chip: { minHeight: 48, paddingHorizontal: 16, justifyContent: 'center', elevation: 1 },
  field: { minHeight: 48, paddingHorizontal: 16 },
});
