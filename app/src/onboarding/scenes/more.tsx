// The later scenes: rules (When / If / Do, then the phone does it), the rescue
// (a Quick Settings tile that always gets home back), yours (what stays on the
// phone), and the home screen step's picture.
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Button, Text, tokens, useHaptics, useTheme } from '@hatch/kit';
import { RULE_EXAMPLES, type RuleExample } from '../flow';
import { O } from '../strings';
import { S } from '../../strings';
import { AppTile, Beckon, PhoneFrame, Rise } from './bits';
import { HELLO_GLYPHS } from './intro';

const M = tokens.motion;

// ---- Rules ------------------------------------------------------------------------

const RULE_GLYPHS: Record<RuleExample, { when: string; do: string; app: string }> = {
  ride: { when: 'car-outline', do: 'play-circle-outline', app: 'music-note' },
  spend: { when: 'bank-outline', do: 'bell-ring-outline', app: 'wallet-outline' },
  water: { when: 'clock-outline', do: 'bell-ring-outline', app: 'cup-water' },
};

export function RulesStage({ footer }: { footer?: React.ReactNode }) {
  const t = useTheme();
  const h = useHaptics();
  const [pick, setPick] = React.useState<RuleExample>(RULE_EXAMPLES[0]);
  const [touched, setTouched] = React.useState(false);
  // Until the person picks one, the examples take turns.
  React.useEffect(() => {
    if (touched) return;
    const id = setInterval(() => setPick((p) => RULE_EXAMPLES[(RULE_EXAMPLES.indexOf(p) + 1) % RULE_EXAMPLES.length]), 5200);
    return () => clearInterval(id);
  }, [touched]);
  return (
    <View style={[styles.stage, { gap: t.space.md }]}>
      <View style={styles.chips}>
        {RULE_EXAMPLES.map((r) => {
          const on = r === pick;
          return (
            <Pressable
              key={r}
              onPress={() => {
                h.tap();
                setTouched(true);
                setPick(r);
              }}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              style={({ pressed }) => [
                styles.chip,
                { borderRadius: t.radius.sm, backgroundColor: on ? t.colors.secondaryContainer : t.colors.surfaceContainerHigh, transform: [{ scale: pressed ? 0.96 : 1 }] },
              ]}
            >
              <Text variant="label" style={{ color: on ? t.colors.onSecondaryContainer : t.colors.onSurface }}>
                {O.rules[r].chip}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <RuleCard key={pick} rule={pick} />
      {footer}
    </View>
  );
}

/** One rule: what was said, then When, If and Do click into place, then the phone does it (a notification drops in). */
function RuleCard({ rule }: { rule: RuleExample }) {
  const t = useTheme();
  const r = O.rules[rule];
  const g = RULE_GLYPHS[rule];
  const reduced = useReducedMotion();
  const line = useSharedValue(reduced ? 1 : 0);
  const note = useSharedValue(reduced ? 1 : 0);
  const rows = [
    { label: O.rulesWhen, value: r.when, glyph: g.when },
    ...(r.if ? [{ label: O.rulesIf, value: r.if, glyph: 'filter-variant' }] : []),
    { label: O.rulesDo, value: r.do, glyph: g.do },
  ];
  React.useEffect(() => {
    if (reduced) return;
    line.value = withDelay(380, withTiming(1, { duration: 200 + rows.length * 220, easing: Easing.bezier(...M.easing.emphasized) }));
    note.value = withDelay(500 + rows.length * 240, withSpring(1, M.spring.spatial));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const lineStyle = useAnimatedStyle(() => ({ transform: [{ scaleY: line.value }], opacity: line.value }));
  const noteStyle = useAnimatedStyle(() => ({ opacity: note.value, transform: [{ translateY: -24 * (1 - note.value) }] }));
  return (
    <View style={{ alignSelf: 'stretch', gap: t.space.md }}>
      <Animated.View style={[styles.note, { backgroundColor: t.colors.surfaceContainerHighest, borderRadius: t.radius.md }, noteStyle]}>
        <AppTile glyph={g.app} color={t.colors.primary} size={32} />
        <View style={{ flex: 1 }}>
          <Text variant="small" color="onSurfaceVariant">
            {r.app}
          </Text>
          <Text variant="label" numberOfLines={2}>
            {r.note}
          </Text>
        </View>
      </Animated.View>
      <Rise from={14} scale={0.97}>
        <View style={[styles.rule, { backgroundColor: t.colors.surfaceContainerLow, borderRadius: t.radius.lg, padding: t.space.lg, gap: t.space.md }]}>
          <Text style={{ color: t.colors.primary }}>{`“${r.said}”`}</Text>
          <View>
            <Animated.View style={[styles.spine, { backgroundColor: t.colors.outlineVariant }, lineStyle]} />
            {rows.map((x, i) => (
              <Rise key={x.label} delay={360 + i * 220} from={10} style={styles.ruleRow}>
                <View style={[styles.ruleDot, { backgroundColor: t.colors.secondaryContainer }]}>
                  <MaterialCommunityIcons name={x.glyph as never} size={16} color={t.colors.onSecondaryContainer} />
                </View>
                <Text variant="small" color="onSurfaceVariant" style={styles.ruleLabel}>
                  {x.label}
                </Text>
                <Text variant="label" style={{ flex: 1 }}>
                  {x.value}
                </Text>
              </Rise>
            ))}
          </View>
        </View>
      </Rise>
    </View>
  );
}

/** The optional notification access row under the rule card. */
export function DotsAccessRow({ granted, hint, onAllow }: { granted: boolean; hint: string | null; onAllow: () => void }) {
  const t = useTheme();
  if (granted) {
    return (
      <Rise from={6}>
        <Text variant="label" style={{ color: t.colors.primary, textAlign: 'center' }}>
          {O.rulesDotsDone}
        </Text>
      </Rise>
    );
  }
  return (
    <View style={[styles.access, { backgroundColor: hint ? t.colors.secondaryContainer : t.colors.surfaceContainer, borderRadius: t.radius.md, padding: t.space.md, gap: t.space.md }]}>
      <MaterialCommunityIcons name={hint ? 'information-outline' : 'bell-badge-outline'} size={20} color={hint ? t.colors.onSecondaryContainer : t.colors.onSurfaceVariant} />
      <Text variant="small" style={{ flex: 1, color: hint ? t.colors.onSecondaryContainer : t.colors.onSurfaceVariant }}>
        {hint ?? O.rulesDots}
      </Text>
      {hint ? null : <Button title={O.rulesDotsButton} variant="tonal" onPress={onAllow} />}
    </View>
  );
}

// ---- Rescue -----------------------------------------------------------------------

/** Quick Settings with the Hatch rescue tile. Tap it: the rescue's options come up. */
export function RescueStage() {
  const t = useTheme();
  const h = useHaptics();
  const [open, setOpen] = React.useState(false);
  const tiles = [
    { glyph: 'wifi', label: O.qsTiles[0], on: true },
    { glyph: 'bluetooth', label: O.qsTiles[1], on: false },
    { glyph: 'flashlight', label: O.qsTiles[2], on: false },
  ];
  const TW = 132;
  const TH = 60;
  return (
    <View style={[styles.stage, { gap: t.space.lg }]}>
      <Rise from={-30} scale={0.96}>
        <View style={[styles.qs, { backgroundColor: t.colors.surfaceContainerHigh, borderRadius: t.radius.lg, padding: t.space.md, gap: t.space.sm }]}>
          <View style={[styles.handle, { backgroundColor: t.colors.outlineVariant }]} />
          <View style={styles.qsGrid}>
            {tiles.map((x) => (
              <View key={x.label} style={[styles.qsTile, { width: TW, height: TH, backgroundColor: x.on ? t.colors.primaryContainer : t.colors.surfaceContainerHighest }]}>
                <MaterialCommunityIcons name={x.glyph as never} size={20} color={x.on ? t.colors.onPrimaryContainer : t.colors.onSurfaceVariant} />
                <Text variant="small" style={{ color: x.on ? t.colors.onPrimaryContainer : t.colors.onSurface }}>
                  {x.label}
                </Text>
              </View>
            ))}
            <View>
              {!open ? <Beckon size={{ width: TW, height: TH }} radius={TH / 2} color={t.colors.primary} /> : null}
              <Pressable
                onPress={() => {
                  h.tap();
                  setOpen((o) => !o);
                }}
                accessibilityRole="button"
                accessibilityLabel={O.rescueTile}
                style={({ pressed }) => [
                  styles.qsTile,
                  { width: TW, height: TH, backgroundColor: open ? t.colors.primary : t.colors.surfaceContainerHighest, transform: [{ scale: pressed ? 0.96 : 1 }] },
                ]}
              >
                <MaterialCommunityIcons name="lifebuoy" size={20} color={open ? t.colors.onPrimary : t.colors.primary} />
                <Text variant="small" numberOfLines={1} style={{ color: open ? t.colors.onPrimary : t.colors.onSurface, flexShrink: 1 }}>
                  {O.rescueTile}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Rise>
      <View style={{ alignSelf: 'stretch', minHeight: 168 }}>
        {open ? (
          <View style={{ gap: t.space.sm }}>
            {[S.rescueUndo, S.rescueResetHome, S.rescueAndroidHome].map((label, i) => (
              <Rise key={label} delay={i * 90} from={14}>
                <View style={[styles.option, { backgroundColor: i === 0 ? t.colors.primary : t.colors.secondaryContainer }]}>
                  <Text variant="label" style={{ color: i === 0 ? t.colors.onPrimary : t.colors.onSecondaryContainer }}>
                    {label}
                  </Text>
                </View>
              </Rise>
            ))}
          </View>
        ) : (
          <Rise delay={500} from={6}>
            <Text variant="label" color="onSurfaceVariant" style={{ textAlign: 'center' }}>
              {O.rescueTapTile}
            </Text>
          </Rise>
        )}
      </View>
    </View>
  );
}

// ---- Yours ------------------------------------------------------------------------

export function YoursStage({ onBackup }: { onBackup?: () => void }) {
  const t = useTheme();
  const facts = [
    { glyph: 'cellphone-lock', text: O.yoursData },
    { glyph: 'shield-check-outline', text: O.yoursAsk },
    { glyph: 'link-variant', text: O.yoursSend },
    { glyph: 'update', text: O.yoursUpdates },
  ];
  return (
    <View style={[styles.stage, { gap: t.space.sm }]}>
      {facts.map((f, i) => (
        <Rise key={f.glyph} delay={120 + i * 110} from={18} style={{ alignSelf: 'stretch' }}>
          <View style={[styles.fact, { backgroundColor: t.colors.surfaceContainerLow, borderRadius: t.radius.md, padding: t.space.md, gap: t.space.md }]}>
            <View style={[styles.factTile, { backgroundColor: t.colors.primaryContainer }]}>
              <MaterialCommunityIcons name={f.glyph as never} size={22} color={t.colors.onPrimaryContainer} />
            </View>
            <Text style={{ flex: 1 }}>{f.text}</Text>
          </View>
        </Rise>
      ))}
      {/* Not under the dots: that place is for "Not now" on the other steps. */}
      {onBackup ? (
        <View style={{ alignItems: 'center', marginTop: t.space.sm }}>
          <Text variant="small" color="onSurfaceVariant" style={{ textAlign: 'center' }}>
            {O.yoursBackupWhat}
          </Text>
          <Button title={O.yoursBackup} variant="text" onPress={onBackup} />
        </View>
      ) : null}
    </View>
  );
}

// ---- Home screen step -------------------------------------------------------------

/** A phone whose home screen fills in: icons pop in, the dock, the bar at the bottom. */
export function HomeStage() {
  const t = useTheme();
  const colors = [t.colors.primary, t.colors.tertiary, t.colors.secondary];
  const extra = ['calendar-blank-outline', 'camera-outline', 'map-outline', 'music-note-outline', 'message-outline'];
  return (
    <View style={styles.stage}>
      <Rise from={30} scale={0.94}>
        <PhoneFrame width={200} height={300}>
          <View style={styles.homeGrid}>
            {HELLO_GLYPHS.map((g, i) => (
              <Rise key={g} delay={300 + i * 90} from={10} scale={0.4}>
                <AppTile glyph={g} color={colors[i]} size={38} />
              </Rise>
            ))}
            {extra.map((g, i) => (
              <Rise key={g} delay={560 + i * 70} from={10} scale={0.4}>
                <View style={[styles.sysIcon, { backgroundColor: t.colors.surfaceContainerHighest }]}>
                  <MaterialCommunityIcons name={g as never} size={18} color={t.colors.onSurfaceVariant} />
                </View>
              </Rise>
            ))}
          </View>
          <Rise delay={900} from={8} style={[styles.homeBar, { backgroundColor: t.colors.surfaceContainerHigh }]}>
            <Text variant="small">{S.barIdleHome}</Text>
          </Rise>
        </PhoneFrame>
      </Rise>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 },
  chip: { minHeight: 40, paddingHorizontal: 14, justifyContent: 'center' },
  note: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, elevation: 3 },
  rule: { alignSelf: 'stretch' },
  spine: { position: 'absolute', left: 15, top: 16, bottom: 16, width: 2, borderRadius: 1, transformOrigin: 'top' },
  ruleRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40 },
  ruleDot: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  ruleLabel: { width: 34 },
  access: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  qs: { alignItems: 'center', elevation: 4 },
  handle: { width: 32, height: 4, borderRadius: 2, marginBottom: 4 },
  qsGrid: { flexDirection: 'row', flexWrap: 'wrap', width: 132 * 2 + 8, gap: 8 },
  qsTile: { borderRadius: 30, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 },
  option: { minHeight: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  fact: { flexDirection: 'row', alignItems: 'center' },
  factTile: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  homeGrid: { flexDirection: 'row', flexWrap: 'wrap', padding: 16, gap: 14, justifyContent: 'flex-start' },
  sysIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  homeBar: { position: 'absolute', left: 40, right: 40, bottom: 16, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
});
