import React from 'react';
import {
  ScrollView,
  StyleSheet,
  Text as RNText,
  View,
  type StyleProp,
  type TextProps as RNTextProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import {
  Appbar,
  Button as PaperButton,
  Card as PaperCard,
  IconButton,
  List as PaperList,
  TextInput,
} from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tokens } from './tokens';
import { useTheme } from './theme';
import { keyProps, tagKind, useTag, type HatchSource } from './registry';
import { useAppIdOrNull } from './app';
import { reportScreen, reportScroll, reportTap } from './usage';
import { fabAway, hatchBarInset, screenBottom } from './barInset';
import { holdBarAside } from './barAside';
import { holdFooter } from './overlays';
import { KeptInput, KeptScroll } from './keptViews';

/** Set by the host's jsx-dev-runtime: where this element is in the app's source. */
type Src = { hatchSource?: HatchSource };

type Layout = { style?: StyleProp<ViewStyle> };

const HatchBarContext = React.createContext<{ hidden: boolean; room?: number }>({ hidden: false });

/** Set by the host around every mini-app: app.json `"bar": "hidden"` frees the bar's space. */
export function HatchBarProvider({ hidden, room, children }: { hidden: boolean; /** What the bar takes above the navigation bar, where it is not the usual reserve (home's field, which grows with the text). */ room?: number; children: React.ReactNode }) {
  const value = React.useMemo(() => ({ hidden, room }), [hidden, room]);
  return <HatchBarContext.Provider value={value}>{children}</HatchBarContext.Provider>;
}

/**
 * While `on`, the Hatch bar's idle pill fades away (the app shows its own
 * search, like home's drawer field). It comes back when `on` turns false or
 * the component unmounts. Typing, working, done and Undo always show.
 */
export function useHatchBarAside(on: boolean): void {
  const appId = useAppIdOrNull();
  React.useEffect(() => (on && appId ? holdBarAside(appId) : undefined), [on, appId]);
}

/**
 * Space kept free at the bottom for the Hatch bar (DESIGN 5.1): navigation
 * inset + 64 dp, constant while the bar is "auto" so content never jumps.
 * With `"bar": "hidden"` in app.json it is the navigation inset only.
 */
export function useHatchBarInset(): number {
  const insets = useSafeAreaInsets();
  const { hidden, room } = React.useContext(HatchBarContext);
  return hatchBarInset(insets.bottom, hidden, room);
}

export type TextVariant = keyof typeof tokens.type;
export function Text({
  variant = 'body',
  color,
  style,
  hatchSource,
  ...rest
}: RNTextProps & Src & { variant?: TextVariant; color?: 'onSurface' | 'onSurfaceVariant' | 'primary' | 'error' }) {
  const t = useTheme();
  const kids = rest.children;
  const numeric = (typeof kids === 'number' || (typeof kids === 'string' && /^[\s\d.,:%+\-]+$/.test(kids))) && String(kids).trim() !== '';
  const tag = useTag(numeric ? 'number' : 'text', 'Text', { variant, ...keyProps(rest as Record<string, unknown>) }, hatchSource, style);
  return <RNText ref={tag} {...rest} style={[t.type[variant] as TextStyle, { color: t.colors[color ?? 'onSurface'] }, style]} />;
}
tagKind(Text, 'text');

/** A FAB inside a Screen hands itself to the Screen, which floats it above the bar (never inside the scrolling content). */
/** `away`: the person is scrolling down, so the FAB steps out of the content (fabAway). */
type ScreenFloat = { setFab: (node: React.ReactNode | null) => void; fabBottom: number; away: boolean };
/** Set while nothing on the screen can be changed (GroupSwitch): Screen shows this where its `footer` would be, and no FAB. */
export const ReadOnlyContext = React.createContext<React.ReactNode>(null);

const ScreenFloatContext = React.createContext<ScreenFloat | null>(null);
export function useScreenFloat() {
  return React.useContext(ScreenFloatContext);
}

/**
 * Root of every screen. Keeps the Hatch bar's space free at the bottom (its content,
 * scrolling or not), so the last thing on a screen always ends above the bar
 * and its resting line; `top` also pads the status bar (for screens with no
 * AppBar above them). Content scrolled past the bottom passes under the
 * resting line's backdrop (app/src/bar/restScrim.ts), never bare under the line.
 * A `FAB` anywhere inside floats bottom right above the bar, and the content ends
 * above it; it steps away while the person scrolls down and while a kit Dialog is open. `footer`: actions pinned at the bottom, above the bar (a "Save" or
 * "Log spending" button that always shows); the content scrolls above them. In a group the
 * person can only look at, a line that says so takes the footer's place.
 */
export function Screen({
  children,
  scroll = true,
  padded = true,
  top = false,
  footer: actions,
  style,
}: { children?: React.ReactNode; scroll?: boolean; padded?: boolean; top?: boolean; footer?: React.ReactNode } & Layout) {
  const t = useTheme();
  const inset = useHatchBarInset();
  const insetTop = useSafeAreaInsets().top;
  const [fab, setFab] = React.useState<React.ReactNode | null>(null);
  const footer = React.useContext(ReadOnlyContext) ?? actions;
  const [footerH, setFooterH] = React.useState(0);
  const pinned = footer ? footerH : 0;
  const { contentPad, fabBottom } = screenBottom(inset, pinned, fab != null, t.space.lg);
  const [away, setAway] = React.useState(false);
  const lastY = React.useRef(0);
  const float = React.useMemo(() => ({ setFab, fabBottom, away }), [fabBottom, away]);
  // Scroll depth for "What Hatch learns" (SPEC 4.4): the deepest point seen, reported on unmount.
  const appId = useAppIdOrNull();
  React.useEffect(() => (pinned ? holdFooter(appId ?? '', pinned) : undefined), [appId, pinned]);
  const deepest = React.useRef(-1);
  React.useEffect(() => () => {
    if (deepest.current >= 0) reportScroll(appId, deepest.current);
  }, [appId]);
  const onScroll = React.useCallback((e: { nativeEvent: { contentOffset: { y: number }; contentSize: { height: number }; layoutMeasurement: { height: number } } }) => {
    const n = e.nativeEvent;
    const over = n.contentSize.height - n.layoutMeasurement.height;
    const y = n.contentOffset.y;
    setAway((a) => fabAway(a, y, lastY.current, over));
    lastY.current = y;
    if (over <= 8) return;
    deepest.current = Math.max(deepest.current, Math.min(1, n.contentOffset.y / over));
  }, []);
  const inner: ViewStyle = {
    paddingHorizontal: padded ? t.space.lg : 0,
    paddingTop: top ? insetTop : 0,
    paddingBottom: contentPad,
    gap: t.space.md,
  };
  return (
    <ScreenFloatContext.Provider value={float}>
      <View style={[styles.fill, { backgroundColor: t.colors.surface }, style]}>
        {scroll ? (
          <KeptScroll keptType={ScrollView} contentContainerStyle={inner} keyboardShouldPersistTaps="handled" onScroll={onScroll} scrollEventThrottle={100}>
            {children}
          </KeptScroll>
        ) : (
          <View style={[styles.fill, inner]}>{children}</View>
        )}
        {footer ? (
          <View
            onLayout={(e) => setFooterH(Math.round(e.nativeEvent.layout.height))}
            style={{ paddingHorizontal: t.space.lg, paddingTop: t.space.sm, paddingBottom: inset, gap: t.space.sm, backgroundColor: t.colors.surface }}
          >
            {footer}
          </View>
        ) : null}
        {fab}
      </View>
    </ScreenFloatContext.Provider>
  );
}

export function AppBar({
  title,
  onBack,
  actions = [],
}: {
  title: string;
  onBack?: () => void;
  actions?: { icon: string; onPress: () => void; label: string }[];
}) {
  const t = useTheme();
  const appId = useAppIdOrNull();
  // Each AppBar title is a screen for "What Hatch learns" (SPEC 4.4).
  React.useEffect(() => reportScreen(appId, title), [appId, title]);
  return (
    <Appbar.Header style={{ backgroundColor: t.colors.surface }} statusBarHeight={useSafeAreaInsets().top}>
      {onBack ? <Appbar.BackAction onPress={onBack} accessibilityLabel="Back" /> : null}
      <Appbar.Content title={title} titleStyle={[t.type.title as TextStyle, { color: t.colors.onSurface }]} />
      {actions.slice(0, 2).map((a) => (
        <Appbar.Action
          key={a.label}
          icon={a.icon}
          onPress={() => {
            reportTap(appId, `AppBar:${a.label}`, a.label);
            a.onPress();
          }}
          accessibilityLabel={a.label}
        />
      ))}
    </Appbar.Header>
  );
}

const BUTTON_MODE = { filled: 'contained', tonal: 'contained-tonal', text: 'text' } as const;

export function Button({
  title,
  onPress,
  variant = 'filled',
  icon,
  size = 'normal',
  disabled,
  style,
  hatchSource,
}: {
  title: string;
  onPress?: () => void;
  variant?: keyof typeof BUTTON_MODE;
  icon?: string;
  size?: 'normal' | 'large';
  disabled?: boolean;
} & Layout & Src) {
  const t = useTheme();
  const large = size === 'large';
  const tag = useTag('button', 'Button', keyProps({ title, variant, icon, size, disabled }), hatchSource, style);
  return (
    <PaperButton
      ref={tag as any}
      mode={BUTTON_MODE[variant]}
      onPress={onPress}
      icon={icon}
      disabled={disabled}
      accessibilityLabel={title}
      style={[{ borderRadius: t.radius.full, minHeight: tokens.touch.min, justifyContent: 'center' }, style]}
      contentStyle={{ height: large ? 56 : 40 }}
      labelStyle={large ? (t.type.body as TextStyle) : (t.type.label as TextStyle)}
    >
      {title}
    </PaperButton>
  );
}
tagKind(Button, 'button');

export function Card({
  children,
  onPress,
  variant = 'default',
  style,
  hatchSource,
}: { children?: React.ReactNode; onPress?: () => void; variant?: 'default' | 'filled' } & Layout & Src) {
  const t = useTheme();
  const tag = useTag('card', 'Card', { variant }, hatchSource, style ?? { borderRadius: t.radius.md });
  return (
    <PaperCard
      ref={tag as any}
      mode="contained"
      onPress={onPress}
      style={[
        {
          borderRadius: t.radius.md,
          backgroundColor: variant === 'filled' ? t.colors.surfaceContainerHighest : t.colors.surfaceContainerLow,
        },
        style,
      ]}
    >
      <View style={{ padding: t.space.lg, gap: t.space.sm }}>{children}</View>
    </PaperCard>
  );
}
tagKind(Card, 'card');

export function List({ children, style, hatchSource }: { children?: React.ReactNode } & Layout & Src) {
  const t = useTheme();
  const tag = useTag('list', 'List', {}, hatchSource, style ?? { borderRadius: t.radius.md });
  return (
    <View ref={tag as any} collapsable={false} style={[{ backgroundColor: t.colors.surfaceContainerLow, borderRadius: t.radius.md, overflow: 'hidden' }, style]}>
      {children}
    </View>
  );
}
tagKind(List, 'list');

export function ListItem({
  title,
  supporting,
  icon,
  trailing,
  lines = 2,
  onPress,
  hatchSource,
}: {
  title: string;
  supporting?: string;
  icon?: string;
  /** How many lines `supporting` may take. Give an explanation room for all of it. */
  lines?: number;
  trailing?: React.ReactNode;
  onPress?: () => void;
} & Src) {
  const t = useTheme();
  const tag = useTag('row', 'ListItem', keyProps({ title, supporting, icon }), hatchSource);
  return (
    <View ref={tag as any} collapsable={false}>
    <PaperList.Item
      title={title}
      description={supporting}
      onPress={onPress}
      accessibilityLabel={supporting ? `${title}, ${supporting}` : title}
      style={{ minHeight: supporting ? 72 : 56, justifyContent: 'center' }}
      titleStyle={[t.type.body as TextStyle, { color: t.colors.onSurface }]}
      titleNumberOfLines={2}
      descriptionNumberOfLines={lines}
      descriptionStyle={[t.type.label as TextStyle, { fontWeight: '400', color: t.colors.onSurfaceVariant }]}
      left={icon ? (p) => <PaperList.Icon {...p} icon={icon} /> : undefined}
      right={trailing ? () => <View style={[styles.center, { marginLeft: t.space.md }]}>{trailing}</View> : undefined}
    />
    </View>
  );
}
tagKind(ListItem, 'row');

export function TextField({
  label,
  value,
  onChangeText,
  error,
  multiline,
  placeholder,
  keyboardType,
  style,
  hatchSource,
}: {
  label: string;
  value: string;
  onChangeText: (s: string) => void;
  error?: string;
  multiline?: boolean;
  placeholder?: string;
  keyboardType?: 'default' | 'numeric' | 'decimal-pad' | 'email-address' | 'phone-pad';
} & Layout & Src) {
  const t = useTheme();
  const tag = useTag('field', 'TextField', keyProps({ label, placeholder, multiline, keyboardType }), hatchSource, { borderRadius: t.radius.sm });
  return (
    <View ref={tag as any} collapsable={false} style={style}>
      <KeptInput
        keptType={TextInput}
        mode="flat"
        label={label}
        value={value}
        onChangeText={onChangeText}
        error={!!error}
        multiline={multiline}
        placeholder={placeholder}
        keyboardType={keyboardType}
        accessibilityLabel={label}
        style={{ backgroundColor: t.colors.surfaceContainerHighest, borderTopLeftRadius: t.radius.sm, borderTopRightRadius: t.radius.sm }}
      />
      {error ? <Text variant="small" color="error" style={{ marginTop: 4, marginLeft: t.space.lg }}>{error}</Text> : null}
    </View>
  );
}
tagKind(TextField, 'field');

/** A TextField for numbers, with minus / plus steppers. `value` is null when the field is empty. */
export function NumberField({
  label,
  value,
  onChange,
  step = 1,
  min,
  max,
  decimals = 0,
  style,
  hatchSource,
}: {
  label: string;
  value: number | null;
  onChange: (n: number | null) => void;
  step?: number;
  min?: number;
  max?: number;
  decimals?: number;
} & Layout & Src) {
  const t = useTheme();
  const tag = useTag('field', 'NumberField', keyProps({ label, step, min, max, decimals }), hatchSource, { borderRadius: t.radius.sm });
  const [text, setText] = React.useState(value == null ? '' : String(value));
  React.useEffect(() => {
    const parsed = text === '' ? null : Number(text.replace(',', '.'));
    if (parsed !== value) setText(value == null ? '' : String(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const clamp = (n: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));
  const round = (n: number) => Number(n.toFixed(decimals));
  const bump = (d: number) => onChange(clamp(round((value ?? 0) + d)));
  return (
    <View ref={tag as any} collapsable={false} style={[styles.row, { gap: t.space.xs }, style]}>
      <IconButton icon="minus" mode="contained-tonal" onPress={() => bump(-step)} accessibilityLabel={`Less ${label}`} />
      <KeptInput
        keptType={TextInput}
        mode="flat"
        label={label}
        value={text}
        keyboardType={decimals > 0 ? 'decimal-pad' : 'number-pad'}
        accessibilityLabel={label}
        onChangeText={(s: string) => {
          setText(s);
          if (s.trim() === '') return onChange(null);
          const n = Number(s.replace(',', '.'));
          if (Number.isFinite(n)) onChange(clamp(n));
        }}
        style={{
          flex: 1,
          backgroundColor: t.colors.surfaceContainerHighest,
          borderTopLeftRadius: t.radius.sm,
          borderTopRightRadius: t.radius.sm,
          fontVariant: ['tabular-nums'],
        }}
      />
      <IconButton icon="plus" mode="contained-tonal" onPress={() => bump(step)} accessibilityLabel={`More ${label}`} />
    </View>
  );
}

tagKind(NumberField, 'field');

const styles = StyleSheet.create({
  fill: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center' },
  center: { justifyContent: 'center' },
});
