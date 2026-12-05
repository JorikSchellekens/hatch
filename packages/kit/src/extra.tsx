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
import { tokens } from './tokens';
import { useTheme } from './theme';
import { Text, Button, useHatchBarInset } from './components';

type Layout = { style?: StyleProp<ViewStyle> };

export function Switch({ value, onValueChange, disabled }: { value: boolean; onValueChange: (v: boolean) => void; disabled?: boolean }) {
  const h = useHaptics();
  return (
    <PaperSwitch
      value={value}
      disabled={disabled}
      onValueChange={(v) => {
        h.toggle();
        onValueChange(v);
      }}
    />
  );
}

/** The one floating main action, bottom right, kept clear of the Hatch bar. */
export function FAB({ icon, label, onPress, accessibilityLabel }: { icon: string; label?: string; onPress: () => void; accessibilityLabel?: string }) {
  const t = useTheme();
  const bottom = useHatchBarInset();
  return (
    <PaperFAB
      icon={icon}
      label={label}
      onPress={onPress}
      accessibilityLabel={accessibilityLabel ?? label}
      style={{ position: 'absolute', right: t.space.lg, bottom: bottom + t.space.lg, backgroundColor: t.colors.primaryContainer }}
      color={t.colors.onPrimaryContainer}
    />
  );
}

export function Chip({ label, selected, icon, onPress, style }: { label: string; selected?: boolean; icon?: string; onPress?: () => void } & Layout) {
  const t = useTheme();
  return (
    <PaperChip
      selected={selected}
      icon={icon}
      onPress={onPress}
      showSelectedOverlay
      style={[{ backgroundColor: selected ? t.colors.secondaryContainer : t.colors.surfaceContainerLow, borderRadius: t.radius.sm }, style]}
    >
      {label}
    </PaperChip>
  );
}

export function Divider({ style }: Layout) {
  return <PaperDivider style={style} />;
}

export function Badge({ value, visible = true }: { value?: number | string; visible?: boolean }) {
  return <PaperBadge visible={visible}>{value}</PaperBadge>;
}

export function Avatar({ label, icon, size = 40 }: { label?: string; icon?: string; size?: number }) {
  if (icon) return <PaperAvatar.Icon icon={icon} size={size} />;
  return <PaperAvatar.Text label={(label ?? '?').slice(0, 2).toUpperCase()} size={size} />;
}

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

/** What goes here and how to add the first one. */
export function EmptyState({ icon, title, body, action }: { icon?: string; title: string; body?: string; action?: { label: string; onPress: () => void } }) {
  const t = useTheme();
  return (
    <View style={{ alignItems: 'center', justifyContent: 'center', padding: t.space.xl, gap: t.space.sm }}>
      {icon ? <PaperIcon source={icon} size={48} color={t.colors.onSurfaceVariant} /> : null}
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

export function IconButton({ icon, onPress, accessibilityLabel, variant = 'standard' }: { icon: string; onPress: () => void; accessibilityLabel: string; variant?: 'standard' | 'tonal' | 'filled' }) {
  const mode = variant === 'tonal' ? 'contained-tonal' : variant === 'filled' ? 'contained' : undefined;
  return <PaperIconButton icon={icon} mode={mode} onPress={onPress} accessibilityLabel={accessibilityLabel} size={24} />;
}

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
  onDismiss,
}: {
  visible: boolean;
  title: string;
  body?: string;
  confirm: { label: string; onPress: () => void };
  cancel?: { label: string; onPress: () => void };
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

type HapticName = 'tap' | 'toggle' | 'done' | 'error';

/** Haptics by meaning: tap (important presses), toggle (switches), done (finished), error. */
export function useHaptics(): Record<HapticName, () => void> {
  return React.useMemo(
    () => ({
      tap: () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}),
      toggle: () => void Haptics.selectionAsync().catch(() => {}),
      done: () => {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        setTimeout(() => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}), 90);
      },
      error: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {}),
    }),
    []
  );
}
