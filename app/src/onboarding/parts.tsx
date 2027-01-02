// What only the first minute and invitations are made of. Everything else: sheet/parts.tsx.
import React from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Text } from '@hatch/kit';
import { useSheetInk } from '../sheet/ink';
import { Do, Say } from '../sheet/parts';
import { START, TYPE } from '../sheet/tokens';
import { O } from './strings';

/** The one large question. At large text it grows by less, so it stays two lines. */
export function Question({ children }: { children: string }) {
  const { ink } = useSheetInk();
  const { fontScale } = useWindowDimensions();
  const [size, line] = TYPE.ask;
  const k = (0.4 + 0.6 * Math.max(1, fontScale)) / Math.max(1, fontScale);
  return (
    <Text accessibilityRole="header" textBreakStrategy="balanced" style={{ color: ink, fontSize: size * k, lineHeight: line * k, fontWeight: '600', letterSpacing: -0.65 }}>
      {children}
    </Text>
  );
}

/** Under a title: what it is about. */
export const About = ({ children, live }: { children: React.ReactNode; live?: boolean }) => (
  <View style={styles.about}>
    <Say kind="body" soft accessibilityLiveRegion={live ? 'polite' : undefined}>{children}</Say>
  </View>
);

/** Small and centred, at the end of a step. With `onPress` it is a way on. */
export function Foot({ children, onPress, live }: { children: string; onPress?: () => void; live?: boolean }) {
  const words = <Say kind="second" soft center accessibilityLiveRegion={live ? 'polite' : undefined}>{children}</Say>;
  if (!onPress) return <View style={styles.foot}>{words}</View>;
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.foot, { opacity: pressed ? 0.6 : 1 }]}>{words}</Pressable>;
}

/** Words you can tap at the foot of the question. */
export function Way({ word, onPress }: { word: string; onPress(): void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={{ left: 8, right: 8 }} style={({ pressed }) => [styles.way, { opacity: pressed ? 0.6 : 1 }]}>
      <Say kind="button">{word}</Say>
    </Pressable>
  );
}

/** What was asked for, or what a friend sent, kept in sight while the last things are done. */
export function Asked({ label, text, onChange }: { label: string; text: string; onChange?: () => void }) {
  const { press } = useSheetInk();
  return (
    <View style={[styles.asked, { backgroundColor: press }]}>
      <View accessible accessibilityLabel={`${label}: ${text}`} style={styles.fill}>
        <Say kind="second" soft>{label}</Say>
        <Say lines={3}>{text}</Say>
      </View>
      {onChange ? <View style={styles.change}><Do word={O.change} small quiet onPress={onChange} /></View> : null}
    </View>
  );
}

/** A small lens in the colour of what it stands for. */
export function Lens({ glyph, from, to, size = START.lens }: { glyph: string; from: string; to: string; size?: number }) {
  return (
    <LinearGradient colors={[from, to]} style={[styles.lens, { width: size, height: size, borderRadius: size / 2 }]}>
      <MaterialCommunityIcons name={glyph as never} size={Math.round(size * 0.55)} color="#FFFFFF" />
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  about: { paddingTop: 4, paddingBottom: 10 },
  foot: { minHeight: 48, justifyContent: 'center', paddingTop: 8, paddingBottom: 4, paddingHorizontal: 16 },
  way: { minHeight: 48, justifyContent: 'center' },
  asked: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingLeft: 16, paddingRight: 12, borderRadius: START.asked, marginBottom: 22 },
  change: { flexShrink: 0 },
  lens: { alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.4)' },
});
