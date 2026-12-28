// Building blocks for screens that feel finished (owner, 2026-12-06: "premium by
// default"): a hero panel, stat cards, a grid and tiles for galleries, two small
// charts, a progress ring and a list-enter animation. Every colour, size and
// duration comes from the theme, so theme.json and dark mode keep working.
// Documented in sdk/kit.d.ts and sdk/miniapp-CLAUDE.md ("@hatch/kit", "Design").
import React from 'react';
import { Image, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import { Icon as PaperIcon } from 'react-native-paper';
import Svg, { Circle, Defs, LinearGradient as SvgGradient, Path, Stop } from 'react-native-svg';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { playHaptic, type HapticName } from './extra';
import { useTheme, type Theme } from './theme';
import { Text } from './components';
import { tagKind, useTag, type HatchSource } from './registry';

type Src = { hatchSource?: HatchSource };
type Layout = { style?: StyleProp<ViewStyle> };
export type Tone = 'primary' | 'secondary' | 'tertiary' | 'neutral';

/** Container and on-container colours for a tone. */
function toneColors(t: Theme, tone: Tone) {
  const c = t.colors;
  if (tone === 'secondary') return { bg: c.secondaryContainer, fg: c.onSecondaryContainer, accent: c.secondary };
  if (tone === 'tertiary') return { bg: c.tertiaryContainer, fg: c.onTertiaryContainer, accent: c.tertiary };
  if (tone === 'neutral') return { bg: c.surfaceContainerHigh, fg: c.onSurface, accent: c.primary };
  return { bg: c.primaryContainer, fg: c.onPrimaryContainer, accent: c.primary };
}

/** `#rrggbb` at opacity `a` as `#rrggbbaa`; anything else (a theme.json override) gives no tint. */
function withAlpha(c: string, a: number): string {
  if (!/^#[0-9a-fA-F]{6}$/.test(c)) return 'transparent';
  return c + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0');
}

const tabular = { fontVariant: ['tabular-nums' as const] };
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/**
 * The top of a screen that has one number or one thing that matters most: a
 * tinted panel with a small label, the big value, a line under it and room for
 * a ring, chart or button. Two soft circles in a deeper tint give it depth.
 */
export function Hero({
  label,
  value,
  unit,
  caption,
  icon,
  tone = 'primary',
  children,
  style,
  hatchSource,
}: { label?: string; value?: string | number; unit?: string; caption?: string; icon?: string; tone?: Tone; children?: React.ReactNode } & Layout & Src) {
  const t = useTheme();
  const k = toneColors(t, tone);
  const tag = useTag('card', 'Hero', { label, value: value == null ? undefined : String(value) }, hatchSource, style ?? { borderRadius: t.radius.lg });
  return (
    <View ref={tag as any} collapsable={false} style={[{ backgroundColor: k.bg, borderRadius: t.radius.lg, padding: t.space.xl, gap: t.space.sm, overflow: 'hidden' }, style]}>
      {/* A native gradient, not react-native-svg: on Android an Svg is drawn into a software
          bitmap the size of the panel on the main thread, which landed in the first frame of every open. */}
      <LinearGradient
        pointerEvents="none"
        colors={[withAlpha(k.accent, t.dark ? 0.32 : 0.2), withAlpha(k.accent, 0)]}
        start={{ x: 1, y: 0 }}
        end={{ x: 0.2, y: 1 }}
        style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}
      />
      {label || icon ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.sm }}>
          {icon ? <PaperIcon source={icon} size={18} color={k.fg} /> : null}
          {label ? (
            <Text variant="label" style={{ color: k.fg, opacity: 0.75, letterSpacing: 0.4 }}>
              {label}
            </Text>
          ) : null}
        </View>
      ) : null}
      {value != null ? (
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: t.space.xs }}>
          <Text variant="hero" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.5} style={[{ flexShrink: 1, color: k.fg }, tabular]}>
            {value}
          </Text>
          {unit ? (
            <Text variant="title" style={{ color: k.fg, opacity: 0.6 }}>
              {unit}
            </Text>
          ) : null}
        </View>
      ) : null}
      {caption ? (
        <Text variant="body" style={{ color: k.fg, opacity: 0.8 }}>
          {caption}
        </Text>
      ) : null}
      {children ? <View style={{ marginTop: t.space.sm, gap: t.space.md }}>{children}</View> : null}
    </View>
  );
}
tagKind(Hero, 'card');

/** One number with its label: "Streak 12 days". Put 2 or 3 side by side in a `Grid`. */
export function StatCard({
  label,
  value,
  unit,
  icon,
  caption,
  tone = 'neutral',
  onPress,
  style,
  hatchSource,
}: { label: string; value: string | number; unit?: string; icon?: string; caption?: string; tone?: Tone; onPress?: () => void } & Layout & Src) {
  const t = useTheme();
  const k = toneColors(t, tone);
  const tag = useTag('card', 'StatCard', { label, value: String(value) }, hatchSource, style ?? { borderRadius: t.radius.md });
  const bg = tone === 'neutral' ? t.colors.surfaceContainerLow : k.bg;
  const fg = tone === 'neutral' ? t.colors.onSurface : k.fg;
  const body = (
    <View style={{ padding: t.space.lg, gap: t.space.xs, minHeight: 96, justifyContent: 'space-between' }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.xs }}>
        {icon ? <PaperIcon source={icon} size={16} color={tone === 'neutral' ? t.colors.primary : k.accent} /> : null}
        <Text variant="label" style={{ flexShrink: 1, color: fg, opacity: 0.75 }} numberOfLines={1}>
          {label}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
        <Text variant="display" style={[{ color: fg, fontWeight: '300', letterSpacing: -0.8 }, tabular]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
          {value}
        </Text>
        {unit ? (
          <Text variant="label" style={{ color: fg, opacity: 0.6 }}>
            {unit}
          </Text>
        ) : null}
      </View>
      {caption ? (
        <Text variant="small" style={{ color: fg, opacity: 0.6 }} numberOfLines={2}>
          {caption}
        </Text>
      ) : null}
    </View>
  );
  return (
    <View ref={tag as any} collapsable={false} style={[{ flex: 1, borderRadius: t.radius.md, backgroundColor: bg, overflow: 'hidden' }, style]}>
      {onPress ? (
        <Pressable onPress={onPress} android_ripple={{ color: t.colors.onSurface + '1f' }} accessibilityRole="button" accessibilityLabel={`${label} ${value}${unit ? ' ' + unit : ''}`}>
          {body}
        </Pressable>
      ) : (
        body
      )}
    </View>
  );
}
tagKind(StatCard, 'card');

/** Children in equal columns (2 or 3 stat cards, a gallery of tiles). */
export function Grid({ columns = 2, gap, children, style }: { columns?: number; gap?: number; children?: React.ReactNode } & Layout) {
  const t = useTheme();
  const g = gap ?? t.space.md;
  const items = React.Children.toArray(children).filter(Boolean);
  const rows: React.ReactNode[][] = [];
  for (let i = 0; i < items.length; i += columns) rows.push(items.slice(i, i + columns));
  return (
    <View style={[{ gap: g }, style]}>
      {rows.map((row, r) => (
        <View key={r} style={{ flexDirection: 'row', gap: g }}>
          {row.map((c, i) => (
            <View key={i} style={{ flex: 1, minWidth: 0 }}>
              {c}
            </View>
          ))}
          {Array.from({ length: columns - row.length }, (_, i) => (
            <View key={`pad${i}`} style={{ flex: 1 }} />
          ))}
        </View>
      ))}
    </View>
  );
}

/**
 * A square-ish tile for galleries and pickers: a picture (`image` uri) or a
 * tinted panel with a big icon, the title under it.
 */
export function Tile({
  title,
  subtitle,
  image,
  icon,
  tone = 'secondary',
  selected,
  aspect = 1,
  onPress,
  onLongPress,
  style,
  hatchSource,
}: { title?: string; subtitle?: string; image?: string; icon?: string; tone?: Tone; selected?: boolean; aspect?: number; onPress?: () => void; onLongPress?: () => void } & Layout & Src) {
  const t = useTheme();
  const k = toneColors(t, tone);
  const tag = useTag('card', 'Tile', { title }, hatchSource, style ?? { borderRadius: t.radius.md });
  return (
    <Pressable
      ref={tag as any}
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={!onPress && !onLongPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={title}
      style={({ pressed }) => [{ gap: t.space.sm, transform: [{ scale: pressed ? 0.97 : 1 }] }, style]}
    >
      <View
        style={{
          aspectRatio: aspect,
          borderRadius: t.radius.md,
          backgroundColor: k.bg,
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          borderWidth: selected ? 3 : 0,
          borderColor: t.colors.primary,
        }}
      >
        {image ? <Image source={{ uri: image }} style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }} resizeMode="cover" /> : icon ? <PaperIcon source={icon} size={40} color={k.fg} /> : null}
      </View>
      {title ? (
        <View style={{ paddingHorizontal: t.space.xs }}>
          <Text variant="label" numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text variant="small" color="onSurfaceVariant" numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      ) : null}
    </Pressable>
  );
}
tagKind(Tile, 'card');

/**
 * Bars for a few values over time ("the last 7 days"): rounded bars, the
 * `highlight` bar (default: the last) in primary, the rest in a soft tint,
 * an optional dashed `goal` line, labels under the bars.
 */
export function BarChart({
  data,
  height = 140,
  highlight,
  goal,
  format,
  style,
  hatchSource,
}: { data: { label: string; value: number }[]; height?: number; highlight?: number; goal?: number; format?: (v: number) => string } & Layout & Src) {
  const t = useTheme();
  const tag = useTag('picture', 'BarChart', { bars: data.length }, hatchSource, style);
  const max = Math.max(goal ?? 0, ...data.map((d) => d.value), 1);
  const hi = highlight ?? data.length - 1;
  const [w, setW] = React.useState(0);
  return (
    <View ref={tag as any} collapsable={false} style={[{ gap: t.space.sm }, style]} accessibilityLabel={data.map((d) => `${d.label} ${format ? format(d.value) : d.value}`).join(', ')}>
      <View style={{ height, flexDirection: 'row', alignItems: 'flex-end', gap: t.space.sm }} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        {goal != null && w > 0 ? (
          <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: (goal / max) * height, borderTopWidth: 1.5, borderStyle: 'dashed', borderColor: t.colors.outlineVariant }} />
        ) : null}
        {data.map((d, i) => {
          const h = Math.max(6, (d.value / max) * height);
          const on = i === hi;
          return (
            <View key={i} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height }}>
              {on ? (
                <Text variant="small" style={[{ color: t.colors.primary, marginBottom: 4 }, tabular]} numberOfLines={1}>
                  {format ? format(d.value) : String(d.value)}
                </Text>
              ) : null}
              <View style={{ width: '100%', maxWidth: 36, height: h, borderRadius: Math.min(10, h / 2), backgroundColor: t.colors.primary, opacity: on ? 1 : 0.22 }} />
            </View>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', gap: t.space.sm }}>
        {data.map((d, i) => (
          <Text key={i} variant="small" color={i === hi ? 'onSurface' : 'onSurfaceVariant'} style={{ flex: 1, textAlign: 'center' }} numberOfLines={1}>
            {d.label}
          </Text>
        ))}
      </View>
    </View>
  );
}
tagKind(BarChart, 'picture');

/** A small trend line with a soft fill under it, for a card or a hero. */
export function Sparkline({ data, height = 48, color, style }: { data: number[]; height?: number; color?: 'primary' | 'tertiary' | 'secondary' } & Layout) {
  const t = useTheme();
  const [w, setW] = React.useState(0);
  const c = t.colors[color ?? 'primary'];
  const id = React.useId().replace(/[^a-zA-Z0-9]/g, '');
  let line = '';
  let area = '';
  if (w > 0 && data.length > 1) {
    const lo = Math.min(...data);
    const hi = Math.max(...data);
    const span = hi - lo || 1;
    const pts = data.map((v, i) => [(i / (data.length - 1)) * (w - 4) + 2, 3 + (1 - (v - lo) / span) * (height - 6)]);
    line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
    area = `${line} L${pts[pts.length - 1][0].toFixed(1)} ${height} L${pts[0][0].toFixed(1)} ${height} Z`;
  }
  return (
    <View style={[{ height }, style]} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {line ? (
        <Svg width={w} height={height}>
          <Defs>
            <SvgGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={c} stopOpacity={0.28} />
              <Stop offset="1" stopColor={c} stopOpacity={0} />
            </SvgGradient>
          </Defs>
          <Path d={area} fill={`url(#${id})`} />
          <Path d={line} stroke={c} strokeWidth={2.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      ) : null}
    </View>
  );
}

/**
 * Progress as a ring (0..1), with anything in the middle: a habit's day, a
 * timer's seconds left, a goal. Animates to new values.
 */
export function Ring({
  value,
  size = 160,
  thickness,
  color = 'primary',
  children,
  style,
  hatchSource,
}: { value: number; size?: number; thickness?: number; color?: 'primary' | 'tertiary' | 'secondary'; children?: React.ReactNode } & Layout & Src) {
  const t = useTheme();
  const tag = useTag('circle', 'Ring', { value: Math.round(value * 100) / 100 }, hatchSource, style);
  const sw = thickness ?? Math.max(6, Math.round(size / 14));
  const r = (size - sw) / 2;
  const circ = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  const reduced = useReducedMotion();
  // Opens at rest: the first value is drawn as it is, and only later changes spring.
  // A fill-from-zero on mount ran through the open's clip reveal, and every frame of an
  // animated Svg is a software redraw on Android's main thread plus a texture upload.
  const p = useSharedValue(v);
  const first = React.useRef(true);
  React.useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    p.value = reduced ? v : withSpring(v, t.motion.spring.spatial);
  }, [v]); // eslint-disable-line react-hooks/exhaustive-deps
  const arc = useAnimatedProps(() => ({ strokeDashoffset: circ * (1 - p.value), strokeOpacity: p.value > 0.001 ? 1 : 0 }));
  const c = t.colors[color];
  return (
    <View ref={tag as any} collapsable={false} style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }, style]} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(v * 100) }}>
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={c} strokeOpacity={0.16} strokeWidth={sw} fill="none" />
        <AnimatedCircle cx={size / 2} cy={size / 2} r={r} stroke={c} strokeWidth={sw} fill="none" strokeLinecap="round" strokeDasharray={`${circ} ${circ}`} animatedProps={arc} />
      </Svg>
      <View style={{ alignItems: 'center', justifyContent: 'center', padding: sw * 1.5 }}>{children}</View>
    </View>
  );
}
tagKind(Ring, 'circle');

/**
 * Fades and lifts its children in when they first appear (DESIGN 4: 8 dp over
 * `medium`). In a list, pass `index`: the first 3 rows stagger, later rows come
 * in together. Off when the phone's "Remove animations" is on.
 */
export function Appear({ index = 0, children, style }: { index?: number; children?: React.ReactNode } & Layout) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const p = useSharedValue(reduced ? 1 : 0);
  React.useEffect(() => {
    if (reduced) return;
    p.value = withDelay(Math.min(index, 3) * 40, withTiming(1, { duration: t.motion.duration.medium }));
  }, []);
  const anim = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: (1 - p.value) * 8 }] }));
  return <Animated.View style={[anim, style]}>{children}</Animated.View>;
}

/**
 * Makes anything a tactile control: it sinks a little on press (a spring) and
 * plays a haptic (`tap` unless `haptic` says otherwise, `false` for none). For
 * custom-drawn buttons, cards, dials and big numbers you tap.
 */
export function Press({
  onPress,
  onLongPress,
  haptic = 'tap',
  disabled,
  hitSlop,
  accessibilityLabel,
  children,
  style,
  hatchSource,
}: { onPress?: () => void; onLongPress?: () => void; haptic?: HapticName | false; disabled?: boolean; /** Touches this far outside count too: bring anything drawn smaller up to 48 dp. */ hitSlop?: number; accessibilityLabel?: string; children?: React.ReactNode } & Layout & Src) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const s = useSharedValue(1);
  const tag = useTag('button', 'Press', { accessibilityLabel }, hatchSource, style);
  // Sinks under the finger; with reduced motion it dims instead, so a touch always shows.
  const anim = useAnimatedStyle(() => (reduced ? { opacity: s.value < 1 ? 0.7 : 1 } : { transform: [{ scale: s.value }] }));
  const to = (v: number) => {
    s.value = reduced ? v : withSpring(v, t.motion.spring.spatialFast);
  };
  return (
    <Pressable
      ref={tag as any}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      accessibilityLabel={accessibilityLabel}
      onPressIn={() => to(t.motion.press.control)}
      onPressOut={() => to(1)}
      onPress={() => {
        if (haptic) playHaptic(haptic);
        onPress?.();
      }}
      onLongPress={onLongPress}
    >
      <Animated.View style={[anim, style, disabled ? { opacity: 0.38 } : null]}>{children}</Animated.View>
    </Pressable>
  );
}
tagKind(Press, 'button');
