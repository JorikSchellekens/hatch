// Everything the Hatch bar draws inside its pill, in one Skia canvas
// (INTERACTION 8): the three wave layers on the pill's lower edge, sparks
// along the front layer (one per step), the finishing sweep, the usage-limit
// dots and the hold-to-talk charge. All of it runs on the UI thread: one
// frame callback integrates the phases and smooths the amplitude, mic level
// and step boost; the paths are rebuilt from shared values in worklets. JS
// only sets targets (state changes), never per frame.
import React from 'react';
import { StyleSheet } from 'react-native';
import { Canvas, Circle, Group, LinearGradient, Path, Points, RadialGradient, Rect, vec, usePathValue } from '@shopify/react-native-skia';
import { useDerivedValue, useFrameCallback, useReducedMotion, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { tokens, useTheme } from '@hatch/kit';

const WV = tokens.wave;
const L = WV.layers;
const SP = WV.spark;
const DN = WV.done;
const LD = WV.limitDots;

/** Targets the bar sets, plus the state the frame loop keeps. One per bar. */
export type WaveCtl = ReturnType<typeof useWaveCtl>;

export function useWaveCtl(levelSrc?: SharedValue<number>) {
  const ownLevel = useSharedValue(0);
  return {
    // Set by the bar (JS) on state changes.
    /** 0 nothing, 1 wave, 2 usage-limit dots. */
    mode: useSharedValue(0),
    At: useSharedValue(0),
    /** Amplitude time constant (ms): 200 normally, 90 while settling for Done. */
    tauA: useSharedValue(200),
    alphaT: useSharedValue(1),
    /** 1 left to right; -1 for Undo and Go back. */
    dir: useSharedValue(1),
    breathe: useSharedValue(0),
    /** 1 while listening: A and speed follow the mic level. */
    listen: useSharedValue(0),
    /** Raw mapped mic level 0..1 (useSpeech writes it). */
    level: levelSrc ?? ownLevel,
    /** Step counter; each increase is a kick and a spark. */
    kicks: useSharedValue(0),
    /** Sweep request counter, direction and colour (0 primary, 1 secondary). */
    sweepReq: useSharedValue(0),
    sweepDir: useSharedValue(1),
    sweepColor: useSharedValue(0),
    /** Usage limit: time passed / time to wait, 0..1. */
    dotsFrac: useSharedValue(0),
    /** Hold charge: centre (pill-local dp), progress 0..1 and alpha. */
    chargeX: useSharedValue(0),
    chargeY: useSharedValue(0),
    charge: useSharedValue(0),
    chargeA: useSharedValue(0),
    // Kept by the frame loop.
    A: useSharedValue(0),
    alpha: useSharedValue(1),
    lvl: useSharedValue(0),
    boost: useSharedValue(0),
    ph0: useSharedValue(0),
    ph1: useSharedValue(0),
    ph2: useSharedValue(0),
    /** Seconds since the loop started. */
    t: useSharedValue(0),
    seenKicks: useSharedValue(0),
    sparks: useSharedValue<number[]>([]),
    seenSweep: useSharedValue(0),
    sweepT0: useSharedValue(-1),
  };
}

/**
 * The bar's frame loop. Runs only while `active` (an expanded pill, or the
 * voice glow), so an idle bar costs nothing per frame.
 */
export function useWaveLoop(c: WaveCtl, active: boolean) {
  const reduced = useReducedMotion();
  const cb = useFrameCallback((f) => {
    'worklet';
    let dt = (f.timeSincePreviousFrame ?? 16) / 1000;
    if (dt > 0.1) dt = 0.1;
    const dts = reduced ? 0 : dt;
    c.t.value += dt;
    if (c.listen.value > 0) {
      const target = c.level.value;
      const tau = target > c.lvl.value ? WV.listening.attack / 1000 : WV.listening.release / 1000;
      c.lvl.value += (target - c.lvl.value) * (1 - Math.exp(-dt / tau));
    } else c.lvl.value += (0 - c.lvl.value) * (1 - Math.exp(-dt / 0.2));
    if (c.kicks.value !== c.seenKicks.value) {
      if (c.kicks.value > c.seenKicks.value) {
        c.boost.value = Math.min(c.boost.value + WV.step.kick, WV.step.maxBoost);
        const live = c.sparks.value.filter((s0) => c.t.value - s0 < SP.dur / 1000);
        if (live.length < SP.max && !reduced) live.push(c.t.value);
        c.sparks.value = live;
      }
      c.seenKicks.value = c.kicks.value;
    }
    if (c.sweepReq.value !== c.seenSweep.value) {
      c.seenSweep.value = c.sweepReq.value;
      c.sweepT0.value = reduced ? -1 : c.t.value;
    }
    let At = c.listen.value > 0 ? WV.listening.Amin + WV.listening.Arange * c.lvl.value : c.At.value;
    if (c.breathe.value > 0) At *= 1 + WV.working.breathe.depth * Math.sin((2 * Math.PI * c.t.value * 1000) / WV.working.breathe.period);
    const target = At * (1 + WV.step.ampGain * c.boost.value);
    if (reduced) {
      c.A.value = target;
      c.alpha.value = c.alphaT.value;
    } else {
      c.A.value += (target - c.A.value) * (1 - Math.exp(-(dt * 1000) / c.tauA.value));
      c.alpha.value += (c.alphaT.value - c.alpha.value) * (1 - Math.exp(-dt / 0.12));
    }
    c.boost.value *= Math.exp(-(dt * 1000) / WV.step.decay);
    const sm = (c.listen.value > 0 ? 1 + WV.listening.speedGain * c.lvl.value : 1) * (1 + WV.step.speedGain * c.boost.value) * c.dir.value;
    c.ph0.value += 2 * Math.PI * L[0].speed * sm * dts;
    c.ph1.value += 2 * Math.PI * L[1].speed * sm * dts;
    c.ph2.value += 2 * Math.PI * L[2].speed * sm * dts;
  }, false);
  React.useEffect(() => {
    cb.setActive(active);
  }, [active, cb]);
}

function layerPath(b: any, w: number, h: number, A: number, ph: number, i: number) {
  'worklet';
  const layer = L[i];
  const W = w - 2 * WV.insetX;
  if (W <= 8) return;
  const cy = h - WV.barCyFromBottom;
  for (let x = 0; x <= W + 0.01; x += WV.sampleStep) {
    const xx = Math.min(x, W);
    const env = Math.pow(Math.sin((Math.PI * xx) / W), 1.5);
    const y = cy + A * layer.amp * env * Math.sin((2 * Math.PI * layer.k * xx) / W - ph + layer.phase);
    if (x === 0) b.moveTo(WV.insetX + xx, y);
    else b.lineTo(WV.insetX + xx, y);
  }
}

/** y of the front layer at x (0..W), for sparks. */
function frontY(x: number, W: number, cy: number, A: number, ph: number) {
  'worklet';
  const env = Math.pow(Math.sin((Math.PI * Math.min(Math.max(x, 0), W)) / W), 1.5);
  return cy + A * L[0].amp * env * Math.sin((2 * Math.PI * L[0].k * x) / W - ph + L[0].phase);
}

function Spark({ c, i, w, h, color }: { c: WaveCtl; i: number; w: SharedValue<number>; h: SharedValue<number>; color: string }) {
  const p = useDerivedValue(() => {
    const s0 = c.sparks.value[i];
    if (s0 === undefined) return { x: -100, y: -100, a: 0 };
    const pr = Math.min((c.t.value - s0) / (SP.dur / 1000), 1);
    const e = 1 - Math.pow(1 - pr, 2);
    const W = w.value - 2 * WV.insetX;
    const x = e * W;
    // Undo runs the other way.
    const xx = c.dir.value < 0 ? W - x : x;
    return { x: WV.insetX + xx, y: frontY(xx, W, h.value - WV.barCyFromBottom, c.A.value, c.ph0.value), a: pr >= 1 ? 0 : Math.sin(Math.PI * pr) };
  });
  const cx = useDerivedValue(() => p.value.x);
  const cy = useDerivedValue(() => p.value.y);
  const a = useDerivedValue(() => p.value.a);
  const glowA = useDerivedValue(() => p.value.a * 0.6);
  const centre = useDerivedValue(() => vec(p.value.x, p.value.y));
  return (
    <Group>
      {/* A radial-gradient glow costs one circle; no BlurMask per spark (INTERACTION 8). */}
      <Circle cx={cx} cy={cy} r={SP.glow + SP.radius} opacity={glowA}>
        <RadialGradient c={centre} r={SP.glow + SP.radius} colors={[color, `${color}00`]} />
      </Circle>
      <Circle cx={cx} cy={cy} r={SP.radius} color={color} opacity={a} />
    </Group>
  );
}

export default function BarWave({ c, w, h, underText = true }: { c: WaveCtl; w: SharedValue<number>; h: SharedValue<number>; underText?: boolean }) {
  const t = useTheme();
  const colors = t.colors as unknown as Record<string, string>;
  const ta = underText ? WV.alphaUnderText : 1;
  const show = useDerivedValue(() => (c.mode.value === 1 ? c.alpha.value * ta : 0));
  const p0 = usePathValue((b) => {
    'worklet';
    if (c.mode.value === 1 && c.alpha.value > 0.01) layerPath(b, w.value, h.value, c.A.value, c.ph0.value, 0);
  });
  const p1 = usePathValue((b) => {
    'worklet';
    if (c.mode.value === 1 && c.alpha.value > 0.01) layerPath(b, w.value, h.value, c.A.value, c.ph1.value, 1);
  });
  const p2 = usePathValue((b) => {
    'worklet';
    if (c.mode.value === 1 && c.alpha.value > 0.01) layerPath(b, w.value, h.value, c.A.value, c.ph2.value, 2);
  });
  const o0 = useDerivedValue(() => L[0].alpha * show.value);
  const o1 = useDerivedValue(() => L[1].alpha * show.value);
  const o2 = useDerivedValue(() => L[2].alpha * show.value);

  // Sweep: a band with a soft 60 dp leading edge crossing the pill in 420 ms (cubic ease-out), fading over the last 30 %.
  const sweep = useDerivedValue(() => {
    if (c.sweepT0.value < 0) return { solidX: 0, solidW: 0, edgeX: -999, a: 0 };
    const p = Math.min((c.t.value - c.sweepT0.value) / (DN.sweep / 1000), 1);
    const e = 1 - Math.pow(1 - p, 3);
    const fade = p > 0.7 ? 1 - (p - 0.7) / 0.3 : 1;
    const ww = w.value;
    const edge = e * (ww + DN.sweepEdge);
    if (c.sweepDir.value > 0) return { solidX: 0, solidW: Math.max(edge - DN.sweepEdge, 0), edgeX: edge - DN.sweepEdge, a: p >= 1 ? 0 : DN.sweepAlpha * fade };
    return { solidX: ww - edge + DN.sweepEdge, solidW: Math.max(edge - DN.sweepEdge, 0), edgeX: ww - edge, a: p >= 1 ? 0 : DN.sweepAlpha * fade };
  });
  const sweepColor = c.sweepColor;
  const sCol = useDerivedValue(() => (sweepColor.value === 1 ? colors.secondary : colors.primary));
  const solidX = useDerivedValue(() => sweep.value.solidX);
  const solidW = useDerivedValue(() => sweep.value.solidW);
  const sweepA = useDerivedValue(() => sweep.value.a);
  const edgeT = useDerivedValue(() => [{ translateX: sweep.value.edgeX }]);
  const fwd = useDerivedValue(() => (c.sweepDir.value > 0 ? 1 : 0));
  const back = useDerivedValue(() => (c.sweepDir.value > 0 ? 0 : 1));
  const hh = useDerivedValue(() => h.value);

  // Usage-limit dots: 1.6 dp every ~9 dp on the lower edge; the past ones bright, the next one breathing.
  const dots = useDerivedValue(() => {
    const on: { x: number; y: number }[] = [];
    const off: { x: number; y: number }[] = [];
    let next = { x: -100, y: -100 };
    if (c.mode.value !== 2) return { on, off, next };
    const W = w.value - 2 * WV.insetX;
    const n = Math.max(2, Math.floor(W / LD.gap));
    const y = h.value - 12;
    let found = false;
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1);
      const pt = { x: WV.insetX + (i * W) / (n - 1), y };
      if (f <= c.dotsFrac.value) on.push(pt);
      else if (!found) {
        found = true;
        next = pt;
      } else off.push(pt);
    }
    return { on, off, next };
  });
  const onPts = useDerivedValue(() => dots.value.on.map((d) => vec(d.x, d.y)));
  const offPts = useDerivedValue(() => dots.value.off.map((d) => vec(d.x, d.y)));
  const nextX = useDerivedValue(() => dots.value.next.x);
  const nextY = useDerivedValue(() => dots.value.next.y);
  const nextA = useDerivedValue(() => LD.off + 0.3 * (0.5 + 0.5 * Math.sin((2 * Math.PI * c.t.value * 1000) / LD.breathe)));

  const chargeR = useDerivedValue(() => (c.charge.value * tokens.charge.scale * w.value) / 2);

  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      <Circle cx={c.chargeX} cy={c.chargeY} r={chargeR} color={t.colors.primaryContainer} opacity={c.chargeA} />
      <Group opacity={sweepA}>
        <Rect x={solidX} y={0} width={solidW} height={hh} color={sCol} />
        <Group transform={edgeT}>
          <Group opacity={fwd}>
            <Rect x={0} y={0} width={DN.sweepEdge} height={hh}>
              <LinearGradient start={vec(0, 0)} end={vec(DN.sweepEdge, 0)} colors={[colors.primary, `${colors.primary}00`]} />
            </Rect>
          </Group>
          <Group opacity={back}>
            <Rect x={0} y={0} width={DN.sweepEdge} height={hh}>
              <LinearGradient start={vec(0, 0)} end={vec(DN.sweepEdge, 0)} colors={[`${colors.secondary}00`, colors.secondary]} />
            </Rect>
          </Group>
        </Group>
      </Group>
      {[2, 1, 0].map((i) => (
        <Path
          key={i}
          path={i === 0 ? p0 : i === 1 ? p1 : p2}
          style="stroke"
          strokeWidth={L[i].stroke}
          strokeCap="round"
          strokeJoin="round"
          color={colors[L[i].color]}
          opacity={i === 0 ? o0 : i === 1 ? o1 : o2}
        />
      ))}
      {Array.from({ length: SP.max }, (_, i) => (
        <Spark key={i} c={c} i={i} w={w} h={h} color={t.colors.primary} />
      ))}
      <Points points={offPts} mode="points" strokeWidth={LD.r * 2} strokeCap="round" color={t.colors.attention} opacity={LD.off} />
      <Points points={onPts} mode="points" strokeWidth={LD.r * 2} strokeCap="round" color={t.colors.attention} opacity={LD.on} />
      <Circle cx={nextX} cy={nextY} r={LD.r} color={t.colors.attention} opacity={nextA} />
    </Canvas>
  );
}
