// "Change anything by asking" (a live little app whose look changes when the
// person picks or says a change, with Undo) and "Use apps without opening
// them" (an action run from the bar inside a phone). The water count is the
// same in both, so logging a glass in the second scene adds to the card from
// the first.
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Text, Wave, tokens, toneOf, useHaptics, useTheme } from '@hatch/kit';
import { CARD_CHANGES, FIRST_LOOK, applyChange, matchChange, type CardChange, type CardLook } from '../flow';
import type { PracticeBarHandle } from '../PracticeBar';
import { O } from '../strings';
import { PhoneFrame, Rise } from './bits';
import { useBump } from './intro';

const M = tokens.motion;
const EMPH = Easing.bezier(...M.easing.emphasized);

/** The practice card's three colours (demo only): Hatch's jade, a blue, a warm orange. */
const DEMO_SEEDS = [tokens.seed, '#3D6FE0', '#E5733A'];
const TONE_INDEX: Record<CardLook['tone'], number> = { jade: 0, blue: 1, sunset: 2 };

type Bar = React.RefObject<PracticeBarHandle | null>;

/**
 * The change demo: a stack of looks (Undo pops it), driven by chips or by the
 * words from the practice bar. The bar plays Working, then Done, then holds
 * Undo for 10 s, like a real change.
 */
export function useChangeDemo(bar: Bar, setUndo: (fn: (() => void) | null) => void) {
  const [stack, setStack] = React.useState<CardLook[]>([FIRST_LOOK]);
  const [tried, setTried] = React.useState<CardChange[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [guessed, setGuessed] = React.useState(false);
  const [wash, setWash] = React.useState({ n: 0, dir: 1 as 1 | -1 });
  const timers = React.useRef<ReturnType<typeof setTimeout>[]>([]);
  React.useEffect(
    () => () => {
      timers.current.forEach(clearTimeout);
      setUndo(null);
    },
    [] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const look = stack[stack.length - 1];

  const undo = React.useCallback(() => {
    timers.current.forEach(clearTimeout);
    setUndo(null);
    setGuessed(false);
    bar.current?.undone(O.changeUndone);
    timers.current = [
      setTimeout(() => {
        setStack((s) => (s.length > 1 ? s.slice(0, -1) : s));
        setWash((w) => ({ n: w.n + 1, dir: -1 }));
      }, 420),
    ];
  }, [bar, setUndo]);

  const apply = React.useCallback(
    (c: CardChange, wasGuess: boolean) => {
      if (busy) return;
      timers.current.forEach(clearTimeout);
      setBusy(true);
      setUndo(null);
      setGuessed(wasGuess);
      bar.current?.working(O.changeWorking);
      setTried((x) => (x.includes(c) ? x : [...x, c]));
      timers.current = [
        setTimeout(() => {
          setStack((s) => [...s, applyChange(s[s.length - 1], c)]);
          setWash((w) => ({ n: w.n + 1, dir: 1 }));
          bar.current?.done();
        }, 1100),
        setTimeout(() => {
          setBusy(false);
          setUndo(undo);
        }, 1100 + 1900),
        setTimeout(() => setUndo(null), 1100 + 1900 + tokens.bar.undoChipFor),
      ];
    },
    [bar, busy, setUndo, undo]
  );

  const say = React.useCallback(
    (text: string) => {
      const m = matchChange(text, tried);
      apply(m.change, m.guessed);
    },
    [apply, tried]
  );

  return { look, busy, guessed, wash, apply, say, tried };
}

export function ChangeStage({ demo, water, onAdd }: { demo: ReturnType<typeof useChangeDemo>; water: number; onAdd: () => void }) {
  const t = useTheme();
  return (
    <View style={[styles.stage, { gap: t.space.lg }]}>
      <Rise from={24} scale={0.92}>
        <LiveCard look={demo.look} water={water} onAdd={onAdd} wash={demo.wash} />
      </Rise>
      <Rise delay={160} from={10} style={styles.chips}>
        {CARD_CHANGES.map((c) => (
          <DemoChip key={c} label={O.changeChips[c]} on={demo.tried.includes(c)} disabled={demo.busy} onPress={() => demo.apply(c, false)} />
        ))}
      </Rise>
      <View style={{ minHeight: 40 }}>
        {demo.guessed ? (
          <Rise from={6}>
            <Text variant="label" color="onSurfaceVariant" style={styles.centerText}>
              {O.changeGuessed}
            </Text>
          </Rise>
        ) : null}
      </View>
    </View>
  );
}

function DemoChip({ label, on, disabled, onPress }: { label: string; on: boolean; disabled: boolean; onPress: () => void }) {
  const t = useTheme();
  const h = useHaptics();
  return (
    <Pressable
      onPress={() => {
        h.tap();
        onPress();
      }}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.chip,
        {
          borderRadius: t.radius.sm,
          backgroundColor: on ? t.colors.secondaryContainer : t.colors.surfaceContainerHigh,
          opacity: disabled ? 0.6 : 1,
          transform: [{ scale: pressed ? 0.96 : 1 }],
        },
      ]}
    >
      <Text variant="label" style={{ color: on ? t.colors.onSecondaryContainer : t.colors.onSurface }}>
        {label}
      </Text>
    </Pressable>
  );
}

/** The little app. Every property glides to the new look (`long`, emphasized); a version wash crosses it. */
function LiveCard({ look, water, onAdd, wash }: { look: CardLook; water: number; onAdd: () => void; wash: { n: number; dir: 1 | -1 } }) {
  const t = useTheme();
  const h = useHaptics();
  const reduced = useReducedMotion();
  const pal = React.useMemo(() => {
    const p = (tone: number) => DEMO_SEEDS.map((s) => toneOf(s, tone));
    return {
      bgL: p(94), bgD: p(20), fgL: p(14), fgD: p(92), acL: p(42), acD: p(80), onAcL: p(99), onAcD: p(16), tileL: p(86), tileD: p(30),
    };
  }, []);
  const tone = useSharedValue(TONE_INDEX[look.tone]);
  const dark = useSharedValue(look.dark ? 1 : 0);
  const big = useSharedValue(look.big ? 1 : 0);
  const round = useSharedValue(look.round ? 1 : 0);
  const washP = useSharedValue(-1);
  const washDir = useSharedValue(1);
  const cardH = useSharedValue(220);
  React.useEffect(() => {
    const cfg = { duration: reduced ? 0 : M.duration.long, easing: EMPH };
    tone.value = withTiming(TONE_INDEX[look.tone], cfg);
    dark.value = withTiming(look.dark ? 1 : 0, cfg);
    big.value = withTiming(look.big ? 1 : 0, cfg);
    round.value = withTiming(look.round ? 1 : 0, cfg);
  }, [look, reduced, tone, dark, big, round]);
  React.useEffect(() => {
    if (wash.n === 0 || reduced) return;
    washDir.value = wash.dir;
    washP.value = 0;
    washP.value = withTiming(1, { duration: 700, easing: Easing.bezier(...M.easing.emphasizedDecelerate) });
  }, [wash.n]); // eslint-disable-line react-hooks/exhaustive-deps

  const mix = (l: string[], d: string[]) => {
    'worklet';
    const a = interpolateColor(tone.value, [0, 1, 2], l);
    const b = interpolateColor(tone.value, [0, 1, 2], d);
    return interpolateColor(dark.value, [0, 1], [a, b]);
  };
  const card = useAnimatedStyle(() => ({
    backgroundColor: mix(pal.bgL, pal.bgD),
    borderRadius: 16 + 20 * round.value,
  }));
  const ink = useAnimatedStyle(() => ({ color: mix(pal.fgL, pal.fgD) }));
  const count = useAnimatedStyle(() => ({ color: mix(pal.fgL, pal.fgD), fontSize: 48 + 16 * big.value, lineHeight: 56 + 18 * big.value }));
  const tile = useAnimatedStyle(() => ({ backgroundColor: mix(pal.tileL, pal.tileD), borderRadius: 10 + 12 * round.value }));
  const button = useAnimatedStyle(() => ({
    backgroundColor: mix(pal.acL, pal.acD),
    height: 44 + 18 * big.value,
    borderRadius: 12 + 20 * round.value,
  }));
  const buttonInk = useAnimatedStyle(() => ({ color: mix(pal.onAcL, pal.onAcD), fontSize: 14 + 4 * big.value }));
  const band = useAnimatedStyle(() => {
    const p = washP.value;
    if (p < 0 || p >= 1) return { opacity: 0, transform: [{ translateY: 0 }] };
    const span = cardH.value + 140;
    const y = washDir.value > 0 ? cardH.value - p * span : -140 + p * span;
    return { opacity: interpolate(p, [0, 0.15, 0.7, 1], [0, 1, 1, 0]), transform: [{ translateY: y }] };
  });
  const bump = useBump(water);
  const [pressedAdd, setPressedAdd] = React.useState(false);

  return (
    <Animated.View style={[styles.card, card]} onLayout={(e) => (cardH.value = e.nativeEvent.layout.height)}>
      <View style={styles.cardHead}>
        <Animated.View style={[styles.cardTile, tile]}>
          <MaterialCommunityIcons name="cup-water" size={20} color={look.dark ? toneOf(DEMO_SEEDS[TONE_INDEX[look.tone]], 90) : toneOf(DEMO_SEEDS[TONE_INDEX[look.tone]], 30)} />
        </Animated.View>
        <Animated.Text style={[t.type.label as object, ink]}>{O.cardName}</Animated.Text>
      </View>
      <Animated.View style={bump}>
        <Animated.Text style={[styles.count, count]}>{water}</Animated.Text>
      </Animated.View>
      <Animated.Text style={[t.type.body as object, ink, { opacity: 0.75, marginTop: -4 }]}>{O.cardUnit(water)}</Animated.Text>
      <Pressable
        onPress={() => {
          h.tap();
          onAdd();
        }}
        onPressIn={() => setPressedAdd(true)}
        onPressOut={() => setPressedAdd(false)}
        accessibilityRole="button"
        accessibilityLabel={O.cardAdd}
      >
        <Animated.View style={[styles.cardButton, button, { transform: [{ scale: pressedAdd ? 0.96 : 1 }] }]}>
          <Animated.Text style={[t.type.label as object, buttonInk]}>{O.cardAdd}</Animated.Text>
        </Animated.View>
      </Pressable>
      <Animated.View pointerEvents="none" style={[styles.band, band]}>
        <LinearGradient
          colors={[`${t.colors.primary}00`, `${t.colors.primary}33`, `${t.colors.primary}00`]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
    </Animated.View>
  );
}

// ---- Actions ------------------------------------------------------------------

type ActPhase = 'idle' | 'typing' | 'working' | 'done';

/** A phone with some other app open; its bar types "Log a glass of water", works, and the water app answers. */
export function ActionsStage({ water, onLog }: { water: number; onLog: () => void }) {
  const t = useTheme();
  const h = useHaptics();
  const reduced = useReducedMotion();
  const [phase, setPhase] = React.useState<ActPhase>('idle');
  const [typed, setTyped] = React.useState('');
  const [kick, setKick] = React.useState(0);
  const timers = React.useRef<ReturnType<typeof setTimeout>[]>([]);
  const toast = useSharedValue(0);
  const clear = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };
  React.useEffect(() => clear, []);

  const play = React.useCallback(() => {
    clear();
    toast.value = withTiming(0, { duration: M.duration.short });
    setPhase('typing');
    setTyped('');
    const text = O.actionsSay;
    const per = reduced ? 0 : 38;
    for (let i = 1; i <= text.length; i++) timers.current.push(setTimeout(() => setTyped(text.slice(0, i)), 250 + i * per));
    const typedAt = 250 + text.length * per + 350;
    timers.current.push(setTimeout(() => setPhase('working'), typedAt));
    timers.current.push(setTimeout(() => setKick((k) => k + 1), typedAt + 300));
    timers.current.push(setTimeout(() => setKick((k) => k + 1), typedAt + 800));
    timers.current.push(
      setTimeout(() => {
        setPhase('done');
        onLog();
        h.done();
        toast.value = withSequence(withSpring(1, M.spring.spatial));
      }, typedAt + 1300)
    );
  }, [h, onLog, reduced, toast]);

  // It plays once by itself when the scene opens.
  React.useEffect(() => {
    timers.current.push(setTimeout(play, 700));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const toastStyle = useAnimatedStyle(() => ({ opacity: toast.value, transform: [{ translateY: -40 * (1 - toast.value) }, { scale: 0.94 + 0.06 * toast.value }] }));
  const W = 228;
  const PH = 300;
  return (
    <View style={[styles.stage, { gap: t.space.lg }]}>
      <Rise from={24} scale={0.94}>
        <PhoneFrame width={W} height={PH}>
          {/* Some other app: a few quiet blocks. */}
          <View style={{ padding: 14, gap: 10 }}>
            <View style={[styles.block, { height: 90, backgroundColor: t.colors.surfaceContainerHigh, borderRadius: 14 }]} />
            <View style={[styles.block, { width: '70%', backgroundColor: t.colors.surfaceContainerHigh }]} />
            <View style={[styles.block, { width: '45%', backgroundColor: t.colors.surfaceContainer }]} />
            <View style={[styles.block, { width: '60%', backgroundColor: t.colors.surfaceContainer }]} />
          </View>
          <Animated.View style={[styles.toast, { backgroundColor: t.colors.surfaceContainerHighest, borderRadius: 16 }, toastStyle]}>
            <View style={[styles.toastTile, { backgroundColor: t.colors.primaryContainer }]}>
              <MaterialCommunityIcons name="cup-water" size={16} color={t.colors.onPrimaryContainer} />
            </View>
            <Text variant="small" style={{ flex: 1 }} numberOfLines={2}>
              {O.actionsDone(water)}
            </Text>
          </Animated.View>
          <View style={[styles.miniBar, { backgroundColor: phase === 'idle' ? t.colors.surfaceContainerHigh : t.colors.surfaceContainer }]}>
            {phase === 'working' ? (
              <View style={StyleSheet.absoluteFill} pointerEvents="none">
                <Wave width={W - 28} height={36} amplitude={3} kick={kick} alpha={0.7} />
              </View>
            ) : null}
            {phase === 'done' ? <MaterialCommunityIcons name="check" size={16} color={t.colors.primary} /> : null}
            <Text variant="small" numberOfLines={1} style={{ flex: 1, color: phase === 'idle' ? t.colors.onSurfaceVariant : t.colors.onSurface }}>
              {phase === 'working' ? O.actionsWorking : phase === 'idle' ? '' : typed}
            </Text>
          </View>
        </PhoneFrame>
      </Rise>
      <Rise delay={200} from={8}>
        <DemoChip label={phase === 'idle' ? O.actionsTry : O.actionsAgain} on={false} disabled={phase === 'typing' || phase === 'working'} onPress={play} />
      </Rise>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  chip: { minHeight: 40, paddingHorizontal: 14, justifyContent: 'center' },
  centerText: { textAlign: 'center', paddingHorizontal: 16 },
  card: { width: 240, padding: 20, gap: 6, overflow: 'hidden', elevation: 3 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  cardTile: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  count: { fontWeight: '500', fontVariant: ['tabular-nums'], marginTop: 8 },
  cardButton: { marginTop: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  band: { position: 'absolute', left: 0, right: 0, top: 0, height: 140 },
  block: { height: 12, borderRadius: 6 },
  toast: { position: 'absolute', top: 26, left: 10, right: 10, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, elevation: 4 },
  toastTile: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  miniBar: { position: 'absolute', left: 14, right: 14, bottom: 14, height: 36, borderRadius: 18, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14 },
});
