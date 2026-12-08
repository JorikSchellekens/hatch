// More kit components (SPEC 6.3), all on react-native-paper, themed by the
// kit's ThemeProvider. Names and props are documented in sdk/kit.d.ts.
import React from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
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
  SegmentedButtons as PaperSegmented,
  Snackbar,
  Switch as PaperSwitch,
} from 'react-native-paper';
import RNSlider from '@react-native-community/slider';
import * as Haptics from 'expo-haptics';
import { requireOptionalNativeModule } from 'expo';
import { tokens } from './tokens';
import { useTheme } from './theme';
import { Text, Button, useHatchBarInset, useScreenFloat } from './components';
import { keyProps, tagKind, useTag, type HatchSource } from './registry';
import { EMPTY_ART } from './emptyArt';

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
  const press = React.useRef(onPress);
  press.current = onPress;
  const setFab = screen?.setFab;
  React.useEffect(() => {
    if (!setFab) return;
    setFab(<FabView key="fab" icon={icon} label={label} accessibilityLabel={accessibilityLabel} hatchSource={hatchSource} onPress={() => press.current()} />);
    return () => setFab(null);
    // hatchSource is fixed for an element; onPress goes through the ref.
  }, [setFab, icon, label, accessibilityLabel]); // eslint-disable-line react-hooks/exhaustive-deps
  if (setFab) return null;
  return <FabView icon={icon} label={label} accessibilityLabel={accessibilityLabel} hatchSource={hatchSource} onPress={onPress} />;
}

function FabView({ icon, label, onPress, accessibilityLabel, hatchSource }: FabProps) {
  const t = useTheme();
  const inset = useHatchBarInset();
  const bottom = useScreenFloat()?.fabBottom ?? inset + t.space.lg;
  const tag = useTag('button', 'FAB', keyProps({ icon, label }), hatchSource, { borderRadius: t.radius.md });
  return (
    <PaperFAB
      ref={tag as any}
      icon={icon}
      label={label}
      onPress={onPress}
      accessibilityLabel={accessibilityLabel ?? label}
      style={{ position: 'absolute', right: t.space.lg, bottom, backgroundColor: t.colors.primaryContainer }}
      color={t.colors.onPrimaryContainer}
    />
  );
}
tagKind(FAB, 'button');

export function Chip({ label, selected, icon, onPress, style, hatchSource }: { label: string; selected?: boolean; icon?: string; onPress?: () => void } & Layout & Src) {
  const t = useTheme();
  const tag = useTag('button', 'Chip', keyProps({ label, selected, icon }), hatchSource, { borderRadius: t.radius.sm });
  return (
    <View ref={tag as any} collapsable={false}>
    <PaperChip
      selected={selected}
      icon={icon}
      onPress={onPress}
      showSelectedOverlay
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
        <Text variant="label" color="primary" style={{ marginLeft: t.space.xs }}>
          {title}
        </Text>
      ) : null}
      {children}
    </View>
  );
}

/**
 * What goes here and how to add the first one. With an `icon` it is drawn as a
 * small illustration: the icon on a tinted disc with two accent dots
 * (`plain` for just the icon).
 */
export function EmptyState({ icon, title, body, action, plain }: { icon?: string; title: string; body?: string; action?: { label: string; onPress: () => void }; plain?: boolean }) {
  const t = useTheme();
  const art = icon && !plain;
  const A = EMPTY_ART;
  // Two stacked blocks, never overlapping: the illustration in its own clipped
  // box (every shape placed by explicit insets inside it), then the words in
  // normal flow under it with a clear gap. Nothing is drawn behind the text
  // (owner report 2026-12-06: a line looked like strikethrough).
  return (
    <View style={{ alignItems: 'center', justifyContent: 'center', padding: t.space.xl, paddingTop: art ? t.space.xxl : t.space.xl }}>
      {art ? (
        <View testID="hatch-empty-art" pointerEvents="none" style={{ width: A.box.w, height: A.box.h, overflow: 'hidden', marginBottom: t.space.lg }}>
          <View style={{ position: 'absolute', left: A.halo.x, top: A.halo.y, width: A.halo.d, height: A.halo.d, borderRadius: A.halo.d / 2, backgroundColor: t.colors.primaryContainer, opacity: 0.55 }} />
          <View style={{ position: 'absolute', left: A.disc.x, top: A.disc.y, width: A.disc.d, height: A.disc.d, borderRadius: A.disc.d / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: t.colors.primaryContainer }}>
            <PaperIcon source={icon} size={A.icon} color={t.colors.onPrimaryContainer} />
          </View>
          <View style={{ position: 'absolute', left: A.dot1.x, top: A.dot1.y, width: A.dot1.d, height: A.dot1.d, borderRadius: A.dot1.d / 2, backgroundColor: t.colors.tertiaryContainer }} />
          <View style={{ position: 'absolute', left: A.dot2.x, top: A.dot2.y, width: A.dot2.d, height: A.dot2.d, borderRadius: A.dot2.d / 2, backgroundColor: t.colors.secondary, opacity: 0.5 }} />
        </View>
      ) : icon ? (
        <View style={{ marginBottom: t.space.sm }}>
          <PaperIcon source={icon} size={48} color={t.colors.onSurfaceVariant} />
        </View>
      ) : null}
      <View testID="hatch-empty-text" style={{ alignSelf: 'stretch', alignItems: 'center', gap: t.space.sm }}>
        <Text variant="title" style={{ textAlign: 'center' }}>
          {title}
        </Text>
        {body ? (
          <Text color="onSurfaceVariant" style={{ textAlign: 'center' }}>
            {body}
          </Text>
        ) : null}
        {action ? <Button title={action.label} onPress={action.onPress} variant="tonal" style={{ marginTop: t.space.sm }} /> : null}
      </View>
    </View>
  );
}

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
  const h = useHaptics();
  return (
    <PaperSegmented
      value={value}
      onValueChange={(v) => {
        h.toggle();
        onValueChange(v as T);
      }}
      buttons={options.map((o) => ({ value: o.value, label: o.label, icon: o.icon, style: { minHeight: tokens.touch.min, justifyContent: 'center' } }))}
      style={style}
    />
  );
}

export function Slider({
  value,
  onValueChange,
  min = 0,
  max = 1,
  step = 0,
  style,
}: { value: number; onValueChange: (v: number) => void; min?: number; max?: number; step?: number } & Layout) {
  const t = useTheme();
  return (
    <RNSlider
      value={value}
      onValueChange={onValueChange}
      minimumValue={min}
      maximumValue={max}
      step={step}
      minimumTrackTintColor={t.colors.primary}
      maximumTrackTintColor={t.colors.surfaceContainerHighest}
      thumbTintColor={t.colors.primary}
      style={[{ height: tokens.touch.min }, style]}
    />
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
  return (
    <Portal>
      <PaperDialog visible={visible} onDismiss={onDismiss} style={{ borderRadius: t.radius.lg, backgroundColor: t.colors.surfaceContainerHigh }}>
        <PaperDialog.Title>{title}</PaperDialog.Title>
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

/** A short message above the Hatch bar. Show it by setting `message`; it calls onDismiss after `duration`. */
export function Toast({ message, onDismiss, action, duration = 3000 }: { message: string | null; onDismiss: () => void; action?: { label: string; onPress: () => void }; duration?: number }) {
  const bottom = useHatchBarInset();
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
export function playHaptic(name: HapticName) {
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
