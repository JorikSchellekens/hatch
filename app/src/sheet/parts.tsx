// What pages are made of (design/next/SYSTEM.md 5, 10; numbers from design/next/tokens.json, held to them by
// runtime/test/page.test.ts). Ink comes from the sheet, so it reads on dark and light glass and on the solid sheet.
import React from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Icon, Text } from '@hatch/kit';
import { S } from '../strings';
import { useSheetInk } from './ink';
import { useSheetHeight } from './state';
import { pressedIs } from './focus';
import { NavContext, useNav } from './talk/nav';
import { PAGE, TYPE } from './tokens';

const weight = { text: '400', name: '500', strong: '600' } as const;
type Kind = keyof typeof TYPE;
/** Text on the sheet. `soft`: the second ink. */
export function Say({ kind = 'row', soft, tone, center, lines, children, ...rest }: { kind?: Kind; soft?: boolean; tone?: 'remove'; center?: boolean; lines?: number; children: React.ReactNode } & Pick<React.ComponentProps<typeof Text>, 'selectable' | 'accessibilityRole' | 'accessibilityLiveRegion'>) {
  const { ink, soft: second, remove } = useSheetInk();
  const [fontSize, lineHeight, w] = TYPE[kind];
  return (
    <Text numberOfLines={lines} textBreakStrategy={kind === 'title' ? 'balanced' : undefined} {...rest} style={{ color: tone ? remove : soft ? second : ink, fontSize, lineHeight, fontWeight: weight[w], textAlign: center ? 'center' : undefined }}>
      {children}
    </Text>
  );
}

/** Text so large that a button or a value no longer fits beside the words: it goes under them (as the app list does, motion.ts tiles). */
export const useLarge = () => useWindowDimensions().fontScale >= 1.6;

/** What a page is about, under its title. It can change into what went wrong: TalkBack reads it then. */
export const Intro = ({ children }: { children: React.ReactNode }) => (
  <View style={styles.intro}>
    <Say kind="body" soft accessibilityLiveRegion="polite">{children}</Say>
  </View>
);

/** The top of a page: its title, the way back on a deeper one, and one thing at the end. */
export function Head({ title, end }: { title: string; end?: React.ReactNode }) {
  const { ink } = useSheetInk();
  const nav = useNav();
  const deep = nav.stack.length > 1;
  const ref = React.useRef<React.ComponentRef<typeof View>>(null);
  // TalkBack goes into the page with it, once the sheet can be read.
  const own = React.useContext(NavContext) !== null;
  const readable = useSheetHeight() !== 'rest' || own;
  React.useEffect(() => {
    if (readable && ref.current) AccessibilityInfo.sendAccessibilityEvent(ref.current, 'focus');
  }, [readable]);
  return (
    <View style={styles.head}>
      {deep ? (
        <Pressable accessibilityRole="button" accessibilityLabel={S.back} hitSlop={4} onPress={() => nav.back()} style={styles.back}>
          <Icon name="chevron-left" size={30} color={ink as never} />
        </Pressable>
      ) : null}
      <View ref={ref} accessible accessibilityRole="header" style={styles.fill}>
        <Say kind="title" lines={2}>{title}</Say>
      </View>
      {end}
    </View>
  );
}

/** A line of a page: words, a second line, and what is at its end. `go`: it leads one level deeper. */
export function Line({ title, second, value, lead, end, go, off, remove, onPress, role = 'button', checked }: { title: string; second?: string; /** What it is now, beside the title: a name or two. */ value?: string | null; lead?: React.ReactNode; end?: React.ReactNode; go?: boolean; /** Pale, and not for pressing. */ off?: boolean; /** It takes something away. */ remove?: boolean; onPress?: () => void; role?: 'button' | 'switch' | 'radio'; checked?: boolean }) {
  const { ink, press } = useSheetInk();
  const large = useLarge();
  const ref = React.useRef<React.ComponentRef<typeof View>>(null);
  return (
    <Pressable
      ref={ref}
      disabled={!onPress || off}
      accessibilityRole={onPress ? role : undefined}
      accessibilityState={role === 'button' ? { disabled: off } : { checked, disabled: off }}
      accessible={!!onPress}
      onPress={onPress && (() => (pressedIs(ref), onPress()))}
      style={({ pressed }) => [styles.line, large && styles.largeLine, { backgroundColor: pressed ? press : 'transparent', opacity: off ? 0.5 : 1 }]}
    >
      {lead}
      <View style={styles.fill}>
        <Say tone={remove ? 'remove' : undefined}>{title}</Say>
        {value && large ? <Say kind="second" soft lines={2}>{value}</Say> : null}
        {second ? <Say kind="second" soft>{second}</Say> : null}
      </View>
      {value && !large ? <View style={styles.value}><Say kind="end" soft lines={1}>{value}</Say></View> : null}
      {end ? <View style={styles.end}>{end}</View> : null}
      {go ? <View style={styles.go}><Icon name="chevron-right" size={20} color={ink as never} /></View> : null}
    </Pressable>
  );
}

export function SwitchLine({ on, onChange, ...line }: { title: string; second?: string; lead?: React.ReactNode; on: boolean; onChange(on: boolean): void }) {
  const { button, onButton, quiet } = useSheetInk();
  return (
    <Line
      {...line}
      role="switch"
      checked={on}
      onPress={() => onChange(!on)}
      end={
        <View style={[styles.track, { backgroundColor: on ? button : quiet }]}>
          <View style={[styles.knob, { backgroundColor: on ? onButton : '#fff', transform: [{ translateX: on ? 20 : 0 }] }]} />
        </View>
      }
    />
  );
}

/** One button says what happens. `quiet`: the other thing you could do. `remove`: it takes something away. */
export function Do({ word, onPress, quiet, remove, small }: { word: string; onPress(): void; quiet?: boolean; remove?: boolean; small?: boolean }) {
  const paper = useSheetInk();
  const { fontScale } = useWindowDimensions();
  const [fontSize, lineHeight] = TYPE.button;
  const still = quiet || remove;
  const ref = React.useRef<React.ComponentRef<typeof View>>(null);
  return (
    <Pressable
      ref={ref}
      accessibilityRole="button"
      onPress={() => (pressedIs(ref), onPress())}
      hitSlop={small ? 5 : 0}
      style={({ pressed }) => [styles.button, { minHeight: (small ? PAGE.smallButton : PAGE.button) * (0.5 + 0.5 * Math.max(1, fontScale)), backgroundColor: still ? paper.quiet : paper.button, opacity: pressed ? 0.72 : 1 }]}
    >
      <Text style={{ color: remove ? paper.remove : still ? paper.ink : paper.onButton, fontSize, lineHeight, fontWeight: '600' }}>{word}</Text>
    </Pressable>
  );
}
/** Buttons side by side; they wrap when the words are large. */
export const Buttons = ({ children }: { children: React.ReactNode }) => <View style={styles.buttons}>{children}</View>;
/** Space between two groups, with a quiet word over the next. */
export const Group = ({ title, children }: { title?: string; children: React.ReactNode }) => (
  <View style={styles.group}>
    {title ? <Say kind="second" soft accessibilityRole="header">{title}</Say> : null}
    {children}
  </View>
);

const styles = StyleSheet.create({
  fill: { flex: 1 },
  intro: { marginTop: -2, paddingBottom: 10 }, // 4 under the title; Head leaves 6
  head: { flexDirection: 'row', alignItems: 'center', minHeight: 36, gap: 8, marginBottom: 6 },
  back: { width: 40, height: 40, marginLeft: -14, marginRight: -8, alignItems: 'center', justifyContent: 'center' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: PAGE.row, paddingVertical: 8, marginHorizontal: -10, paddingHorizontal: 10, borderRadius: PAGE.pressed },
  largeLine: { paddingVertical: 14 },
  go: { marginLeft: -6, opacity: 0.55 },
  end: { maxWidth: '58%' },
  value: { flexShrink: 1, maxWidth: '55%' },
  track: { width: 46, height: 26, borderRadius: 13, padding: 3 },
  knob: { width: 20, height: 20, borderRadius: 10 },
  button: { flexGrow: 1, borderRadius: 24, paddingHorizontal: 18, paddingVertical: 6, alignItems: 'center', justifyContent: 'center' },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 10, paddingBottom: 8 },
  group: { paddingTop: 16 },
});
