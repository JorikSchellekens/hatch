// More kit components (SPEC 6.3), all on react-native-paper, themed by the
// kit's ThemeProvider. Names and props are documented in sdk/kit.d.ts.
import React from 'react';
import { PanResponder, Pressable, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated';
import {
  ActivityIndicator,
  Avatar as PaperAvatar,
  Badge as PaperBadge,
  Chip as PaperChip,
  Dialog as PaperDialog,
  Divider as PaperDivider,
  FAB as PaperFAB,
  Icon as PaperIcon,
  IconButton as PaperIconButton,
  Portal,
  ProgressBar,
  Snackbar,
  Switch as PaperSwitch,
} from 'react-native-paper';
import * as Haptics from 'expo-haptics';
import { requireOptionalNativeModule } from 'expo';
import { tokens } from './tokens';
import { useTheme } from './theme';
import { ReadOnlyContext, Text, Button, useHatchBarInset, useScreenFloat } from './components';
import { keyProps, tagKind, useTag, type HatchSource } from './registry';
import { EMPTY_ART } from './emptyArt';
import { footerHeight, holdOverlay, isOverlayOpen, onOverlay } from './overlays';
import { useAppIdOrNull } from './app';
import { useBackInModal } from './modal';

type Src = { hatchSource?: HatchSource };

type Layout = { style?: StyleProp<ViewStyle> };

export function Switch({ value, onValueChange, disabled, hatchSource }: { value: boolean; onValueChange: (v: boolean) => void; disabled?: boolean } & Src) {
  const h = useHaptics();
  const tag = useTag('switch', 'Switch', { value, disabled: !!disabled }, hatchSource);
  return (
    <View ref={tag as any} collapsable={false}>
    <PaperSwitch
      value={value}
      disabled={disabled}
      onValueChange={(v) => {
        h.toggle();
        onValueChange(v);
      }}
    />
    </View>
  );
}
tagKind(Switch, 'switch');

type FabProps = { icon: string; label?: string; onPress: () => void; accessibilityLabel?: string } & Src;

/**
 * The one floating main action, bottom right, kept clear of the Hatch bar. Inside a
 * Screen (anywhere, even in its scrolling content) the Screen floats it and ends its
 * content above it, so it never covers the last row or an empty state.
 */
export function FAB({ icon, label, onPress, accessibilityLabel, hatchSource }: FabProps) {
  const screen = useScreenFloat();
  const readOnly = React.useContext(ReadOnlyContext) != null;
  const press = React.useRef(onPress);
  press.current = onPress;
  const setFab = screen?.setFab;
  React.useEffect(() => {
    if (!setFab || readOnly) return;
    setFab(<FabView key="fab" icon={icon} label={label} accessibilityLabel={accessibilityLabel} hatchSource={hatchSource} onPress={() => press.current()} />);
    return () => setFab(null);
    // hatchSource is fixed for an element; onPress goes through the ref.
  }, [setFab, readOnly, icon, label, accessibilityLabel]); // eslint-disable-line react-hooks/exhaustive-deps
  if (readOnly) return null;
  if (setFab) return null;
  return <FabView icon={icon} label={label} accessibilityLabel={accessibilityLabel} hatchSource={hatchSource} onPress={onPress} />;
}

/** Marks a kit dialog open while `visible`, so the FAB steps out of its way (overlays.ts). */
export function useOverlayWhile(visible: boolean) {
  const appId = useAppIdOrNull() ?? '';
  React.useEffect(() => (visible ? holdOverlay(appId) : undefined), [visible, appId]);
}

function FabView({ icon, label, onPress, accessibilityLabel, hatchSource }: FabProps) {
  const t = useTheme();
  const inset = useHatchBarInset();
  const float = useScreenFloat();
  const bottom = float?.fabBottom ?? inset + t.space.lg;
  const appId = useAppIdOrNull() ?? '';
  const dialog = React.useSyncExternalStore(onOverlay, () => isOverlayOpen(appId));
  // Away while scrolling down (Screen) or under a dialog: slid off the right edge, no touches.
  const gone = dialog || !!float?.away;
  const reduced = useReducedMotion();
  const out = useSharedValue(gone ? 1 : 0);
  React.useEffect(() => {
    out.value = reduced ? (gone ? 1 : 0) : withSpring(gone ? 1 : 0, { damping: 26, stiffness: 300 });
  }, [gone, reduced, out]);
  const slide = useAnimatedStyle(() => ({ opacity: 1 - out.value, transform: [{ translateX: out.value * 96 }] }));
  const tag = useTag('button', 'FAB', keyProps({ icon, label }), hatchSource, { borderRadius: t.radius.md });
  return (
    <Animated.View pointerEvents={gone ? 'none' : 'box-none'} style={[{ position: 'absolute', right: t.space.lg, bottom }, slide]}>
      <PaperFAB
        ref={tag as any}
        icon={icon}
        label={label}
        onPress={onPress}
        accessibilityLabel={accessibilityLabel ?? label}
        style={{ backgroundColor: t.colors.primaryContainer }}
        color={t.colors.onPrimaryContainer}
      />
    </Animated.View>
  );
}
tagKind(FAB, 'button');

export function Chip({ label, selected, icon, onPress, style, hatchSource }: { label: string; selected?: boolean; icon?: string; onPress?: () => void } & Layout & Src) {
  const t = useTheme();
  const tag = useTag('button', 'Chip', keyProps({ label, selected, icon }), hatchSource, { borderRadius: t.radius.sm });
  return (
    <View ref={tag as any} collapsable={false} style={{ maxWidth: '100%' }}>
    <PaperChip
      selected={selected}
      icon={icon}
      onPress={onPress}
      showSelectedOverlay
      hitSlop={4}
      textStyle={{ marginVertical: 10 }} // 40 dp tall; the slop makes 48
      style={[{ backgroundColor: selected ? t.colors.secondaryContainer : t.colors.surfaceContainerLow, borderRadius: t.radius.sm }, style]}
    >
      {label}
    </PaperChip>
    </View>
  );
}
tagKind(Chip, 'button');

export function Divider({ style }: Layout) {
  return <PaperDivider style={style} />;
}

export function Badge({ value, visible = true }: { value?: number | string; visible?: boolean }) {
  return <PaperBadge visible={visible}>{value}</PaperBadge>;
}

export function Avatar({ label, icon, size = 40, hatchSource }: { label?: string; icon?: string; size?: number } & Src) {
  const tag = useTag('picture', 'Avatar', keyProps({ label, icon, size }), hatchSource, { borderRadius: size / 2 });
  return (
    <View ref={tag as any} collapsable={false}>
      {icon ? <PaperAvatar.Icon icon={icon} size={size} /> : <PaperAvatar.Text label={(label ?? '?').slice(0, 2).toUpperCase()} size={size} />}
    </View>
  );
}
tagKind(Avatar, 'picture');

/** A titled group of content with the standard gap between sections. */
export function Section({ title, children, style }: { title?: string; children?: React.ReactNode } & Layout) {
  const t = useTheme();
  return (
    <View style={[{ gap: t.space.sm, marginTop: t.space.md }, style]}>
      {title ? (
        <Text variant="label" color="onSurfaceVariant" accessibilityRole="header" style={{ letterSpacing: 0.4 }}>
          {title}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

/** One shape of EmptyState's illustration, placed inside its clipped art box. */
const artShape = (s: { x: number; y: number; w: number; h: number; r: number }, backgroundColor: string, opacity = 1): ViewStyle => ({
  position: 'absolute', left: s.x, top: s.y, width: s.w, height: s.h, borderRadius: s.r, backgroundColor, opacity,
});

/**
 * What goes here and how to add the first one. With an `icon` it draws a ghost
 * of the content to come (a row with the icon on a tile and two text lines,
 * faded rows around it); `art` replaces that with the app's own drawing (a
 * preview of what the screen will show). `plain`: just the icon.
 */
export function EmptyState({ icon, title, body, action, plain, art: own }: { icon?: string; title: string; body?: string; action?: { label: string; onPress: () => void }; plain?: boolean; art?: React.ReactNode }) {
  const t = useTheme();
  const art = !!own || (!!icon && !plain);
  const A = EMPTY_ART;
  // Two stacked blocks, never overlapping: the illustration in its own clipped
  // box (every shape placed by explicit insets inside it), then the words in
  // normal flow under it with a clear gap. Nothing is drawn behind the text
  // (owner report 2026-12-06: a line looked like strikethrough).
  return (
    <View style={{ alignItems: 'center', justifyContent: 'center', padding: t.space.xl, paddingTop: art ? t.space.xxl : t.space.xl }}>
      {own ? (
        <View testID="hatch-empty-art" pointerEvents="none" style={{ overflow: 'hidden', marginBottom: t.space.xl, alignSelf: 'stretch', alignItems: 'center' }}>
          {own}
        </View>
      ) : art ? (
        <View testID="hatch-empty-art" pointerEvents="none" style={{ width: A.box.w, height: A.box.h, overflow: 'hidden', marginBottom: t.space.xl }}>
          <View style={artShape(A.back, t.colors.surfaceContainerHigh, 0.55)} />
          <View style={artShape(A.row, t.colors.surfaceContainerHigh)} />
          <View style={[artShape(A.tile, t.colors.primaryContainer), { alignItems: 'center', justifyContent: 'center' }]}>
            <PaperIcon source={icon} size={A.icon} color={t.colors.onPrimaryContainer} />
          </View>
          <View style={artShape(A.line1, t.colors.onSurfaceVariant, 0.22)} />
          <View style={artShape(A.line2, t.colors.primary, 0.4)} />
          <View style={artShape(A.under, t.colors.surfaceContainerHigh, 0.4)} />
        </View>
      ) : icon ? (
        <View style={{ marginBottom: t.space.sm }}>
          <PaperIcon source={icon} size={48} color={t.colors.onSurfaceVariant} />
        </View>
      ) : null}
      <View testID="hatch-empty-text" style={{ alignSelf: 'stretch', alignItems: 'center', gap: t.space.sm }}>
        <Text variant="title" textBreakStrategy="balanced" style={{ textAlign: 'center', fontWeight: '600', letterSpacing: -0.2 }}>
          {title}
        </Text>
        {body ? (
          <Text color="onSurfaceVariant" textBreakStrategy="balanced" style={{ textAlign: 'center', maxWidth: 320 }}>
            {body}
          </Text>
        ) : null}
        {action ? <Button title={action.label} onPress={action.onPress} style={{ marginTop: t.space.md }} /> : null}
      </View>
    </View>
  );
}

/**
 * 2 to 5 choices of one thing: a soft track with a thumb in `primary` that
 * springs to the chosen one (owner 2026-12-10: not Material's outlined row).
 */
export function SegmentedButtons<T extends string>({
  value,
  onValueChange,
  options,
  style,
}: {
  value: T;
  onValueChange: (v: T) => void;
  options: { value: T; label: string; icon?: string }[];
} & Layout) {
  const t = useTheme();
  const h = useHaptics();
  const reduced = useReducedMotion();
  const pad = 4;
  const [w, setW] = React.useState(0);
  const n = Math.max(1, options.length);
  const seg = w > 0 ? (w - pad * 2) / n : 0;
  const at = Math.max(0, options.findIndex((o) => o.value === value));
  const x = useSharedValue(at * seg);
  // Only a new choice springs. The first layout (seg 0 -> its width) places the thumb
  // at once: it used to slide in from the left on every open, during the clip reveal.
  const shown = React.useRef({ at, seg });
  React.useEffect(() => {
    const moved = shown.current.at !== at && shown.current.seg === seg && seg > 0;
    shown.current = { at, seg };
    x.value = moved && !reduced ? withSpring(at * seg, tokens.motion.spring.spatial) : at * seg;
  }, [at, seg]); // eslint-disable-line react-hooks/exhaustive-deps
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return (
    <View
      accessibilityRole="tablist"
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      style={[{ flexDirection: 'row', padding: pad, borderRadius: t.radius.full, backgroundColor: t.colors.surfaceContainerHigh }, style]}
    >
      {seg > 0 ? (
        <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: pad, top: pad, bottom: pad, width: seg, borderRadius: t.radius.full, backgroundColor: t.colors.primary }, thumb]} />
      ) : null}
      {options.map((o, i) => {
        const on = i === at;
        const fg = on && seg > 0 ? t.colors.onPrimary : on ? t.colors.primary : t.colors.onSurfaceVariant;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={o.label}
            onPress={() => {
              if (on) return;
              h.toggle();
              onValueChange(o.value);
            }}
            style={{ flex: 1, minHeight: tokens.touch.min - pad * 2 + 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: t.space.xs, paddingHorizontal: t.space.sm }}
          >
            {o.icon ? <PaperIcon source={o.icon} size={18} color={fg} /> : null}
            <Text variant="label" numberOfLines={2} style={{ textAlign: 'center', color: fg, fontWeight: on ? '600' : '500' }}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * A thick, tactile slider: the filled part in `primary`, the rest a tint of it,
 * a pill handle. Ticks a haptic on each `step`. Drag or tap anywhere on it.
 */
export function Slider({
  value,
  onValueChange,
  min = 0,
  max = 1,
  step = 0,
  style,
}: { value: number; onValueChange: (v: number) => void; min?: number; max?: number; step?: number } & Layout) {
  const t = useTheme();
  const [w, setW] = React.useState(0);
  const span = max - min || 1;
  const frac = Math.max(0, Math.min(1, (value - min) / span));
  const live = React.useRef({ w, min, max, step, span, onValueChange, last: value, x0: 0 });
  live.current = { ...live.current, w, min, max, step, span, onValueChange };
  const pick = (x: number) => {
    const L = live.current;
    if (L.w <= 0) return;
    let v = L.min + Math.max(0, Math.min(1, x / L.w)) * L.span;
    if (L.step > 0) v = L.min + Math.round((v - L.min) / L.step) * L.step;
    v = Math.max(L.min, Math.min(L.max, v));
    if (v === L.last) return;
    if (L.step > 0) playHaptic('toggle');
    L.last = v;
    L.onValueChange(v);
  };
  const pan = React.useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          live.current.x0 = e.nativeEvent.locationX;
          pick(live.current.x0);
        },
        onPanResponderMove: (_e, g) => pick(live.current.x0 + g.dx),
      }),
    [] // eslint-disable-line react-hooks/exhaustive-deps
  );
  React.useEffect(() => {
    live.current.last = value;
  }, [value]);
  const track = 12;
  const handle = { w: 10, h: 36 };
  const nudge = (d: number) => onValueChange(Math.max(min, Math.min(max, value + d * (step || span / 20))));
  return (
    <View
      {...pan.panHandlers}
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      accessibilityRole="adjustable"
      accessibilityValue={{ min, max, now: value }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => nudge(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
      style={[{ height: tokens.touch.min, justifyContent: 'center' }, style]}
    >
      <View pointerEvents="none" style={{ height: track, borderRadius: track / 2, backgroundColor: t.colors.primary + '29', overflow: 'hidden' }}>
        <View style={{ width: `${frac * 100}%`, height: track, backgroundColor: t.colors.primary }} />
      </View>
      {w > 0 ? (
        <View
          pointerEvents="none"
          style={{ position: 'absolute', left: Math.max(0, Math.min(w - handle.w, frac * w - handle.w / 2)), top: (tokens.touch.min - handle.h) / 2, width: handle.w, height: handle.h, borderRadius: handle.w / 2, backgroundColor: t.colors.primary, borderWidth: 2, borderColor: t.colors.surface }}
        />
      ) : null}
    </View>
  );
}

/** `value` 0..1 for a bar; omit it for a spinner. */
export function Progress({ value, style }: { value?: number } & Layout) {
  const t = useTheme();
  if (value == null) return <ActivityIndicator color={t.colors.primary} style={style} />;
  return <ProgressBar progress={Math.max(0, Math.min(1, value))} color={t.colors.primary} style={[{ borderRadius: t.radius.full, height: 4 }, style]} />;
}

export function IconButton({ icon, onPress, accessibilityLabel, variant = 'standard', hatchSource }: { icon: string; onPress: () => void; accessibilityLabel: string; variant?: 'standard' | 'tonal' | 'filled' } & Src) {
  const mode = variant === 'tonal' ? 'contained-tonal' : variant === 'filled' ? 'contained' : undefined;
  const tag = useTag('button', 'IconButton', keyProps({ icon, variant, accessibilityLabel }), hatchSource, { borderRadius: 999 });
  return <PaperIconButton ref={tag as any} icon={icon} mode={mode} onPress={onPress} accessibilityLabel={accessibilityLabel} size={24} />;
}
tagKind(IconButton, 'button');

export function Icon({ name, size = 24, color }: { name: string; size?: number; color?: 'onSurface' | 'onSurfaceVariant' | 'primary' | 'error' }) {
  const t = useTheme();
  return <PaperIcon source={name} size={size} color={t.colors[color ?? 'onSurfaceVariant']} />;
}

/** A modal question with up to two actions. */
export function Dialog({
  visible,
  title,
  body,
  confirm,
  cancel,
  alt,
  onDismiss,
}: {
  visible: boolean;
  title: string;
  body?: string;
  confirm: { label: string; onPress: () => void };
  cancel?: { label: string; onPress: () => void };
  /** A second, quieter choice beside confirm (a text button). */
  alt?: { label: string; onPress: () => void };
  onDismiss: () => void;
}) {
  const t = useTheme();
  useOverlayWhile(visible);
  useBackInModal(visible, onDismiss);
  return (
    <Portal>
      <PaperDialog visible={visible} onDismiss={onDismiss} style={{ borderRadius: t.radius.lg, backgroundColor: t.colors.surfaceContainerHigh }}>
        <PaperDialog.Title style={t.type.headline as object}>{title}</PaperDialog.Title>
        {body ? (
          <PaperDialog.Content>
            <Text color="onSurfaceVariant">{body}</Text>
          </PaperDialog.Content>
        ) : null}
        <PaperDialog.Actions>
          {cancel ? <Button title={cancel.label} variant="text" onPress={cancel.onPress} /> : null}
          {alt ? <Button title={alt.label} variant="text" onPress={alt.onPress} /> : null}
          <Button title={confirm.label} variant="filled" onPress={confirm.onPress} />
        </PaperDialog.Actions>
      </PaperDialog>
    </Portal>
  );
}

/** A short message above the Hatch bar and a Screen's footer. Show it by setting `message`; it calls onDismiss after `duration`. */
/** With an action it stays twice as long: there is something to read and to reach. */
export function Toast({ message, onDismiss, action, duration = action ? 6000 : 3000 }: { message: string | null; onDismiss: () => void; action?: { label: string; onPress: () => void }; duration?: number }) {
  const inset = useHatchBarInset();
  const appId = useAppIdOrNull() ?? '';
  const bottom = Math.max(inset, React.useSyncExternalStore(onOverlay, () => footerHeight(appId)));
  return (
    <Portal>
      <Snackbar visible={!!message} onDismiss={onDismiss} duration={duration} action={action} wrapperStyle={{ bottom }}>
        {message ?? ''}
      </Snackbar>
    </Portal>
  );
}

type HapticSpec = { android: string; expo: string };
/** `born` (INTERACTION 6): the new app's icon lands on home. Used until tokens.haptics has it. */
const EXTRA_HAPTICS: Record<string, HapticSpec> = { born: { android: 'CONTEXT_CLICK', expo: 'impact:light' } };
const HAPTICS: Record<string, HapticSpec> = { ...EXTRA_HAPTICS, ...(tokens.haptics as unknown as Record<string, HapticSpec>) };
export type HapticName = keyof typeof tokens.haptics | 'born';

type Voice = { performHaptic(name: string): boolean };
const voice = requireOptionalNativeModule<Voice>('HatchVoice');

const IMPACT: Record<string, Haptics.ImpactFeedbackStyle> = {
  light: Haptics.ImpactFeedbackStyle.Light,
  medium: Haptics.ImpactFeedbackStyle.Medium,
  heavy: Haptics.ImpactFeedbackStyle.Heavy,
  soft: Haptics.ImpactFeedbackStyle.Soft,
  rigid: Haptics.ImpactFeedbackStyle.Rigid,
};
const NOTIFY: Record<string, Haptics.NotificationFeedbackType> = {
  success: Haptics.NotificationFeedbackType.Success,
  warning: Haptics.NotificationFeedbackType.Warning,
  error: Haptics.NotificationFeedbackType.Error,
};

/** Plays an expo-haptics fallback spec: 'impact:light', 'double:light:90', 'notification:error', 'selection'. */
function playExpo(spec: string) {
  const [kind, a, b] = spec.split(':');
  const ignore = () => {};
  if (kind === 'impact') void Haptics.impactAsync(IMPACT[a] ?? Haptics.ImpactFeedbackStyle.Light).catch(ignore);
  else if (kind === 'double') {
    const style = IMPACT[a] ?? Haptics.ImpactFeedbackStyle.Light;
    void Haptics.impactAsync(style).catch(ignore);
    setTimeout(() => void Haptics.impactAsync(style).catch(ignore), Number(b) || 90);
  } else if (kind === 'notification') void Haptics.notificationAsync(NOTIFY[a] ?? Haptics.NotificationFeedbackType.Error).catch(ignore);
  else void Haptics.selectionAsync().catch(ignore);
}

/** One haptic by meaning (DESIGN 5.7): the Android constant when this phone has it, else expo-haptics. */
let vibrates = true;
/** Host side: ui.json `vibration`. Android's own setting still counts too. */
export const setVibration = (on: boolean) => void (vibrates = on);
export function playHaptic(name: HapticName) {
  if (!vibrates) return;
  const spec = HAPTICS[name];
  if (!spec) return;
  try {
    if (voice?.performHaptic(spec.android)) return;
  } catch {}
  playExpo(spec.expo);
}

/**
 * Haptics by meaning: tap (important presses), toggle (switches), done
 * (finished), error, plus every Hatch bar event in tokens.haptics and `born`.
 */
export function useHaptics(): Record<HapticName, () => void> {
  return React.useMemo(() => {
    const out = {} as Record<HapticName, () => void>;
    for (const n of Object.keys(HAPTICS) as HapticName[]) out[n] = () => playHaptic(n);
    return out;
  }, []);
}
