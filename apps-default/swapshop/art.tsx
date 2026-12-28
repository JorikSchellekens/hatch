// Swapshop's drawings: the striped awning over every shop, and the planks the
// apps stand on (one plank per row of apps, the names on its front edge like
// shelf-edge labels). Views only, no Svg: they draw in the first frame.
// Motion: an app that goes up drops onto the plank and settles with the
// spatial spring; a "Got it" check pops in. Nothing moves on mount (the app
// opens at rest), and nothing moves with reduced motion.
import React from 'react';
import { Image, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSpring, withTiming } from 'react-native-reanimated';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Progress, Text, useTheme } from '@hatch/kit';

/** The shop's awning: a rail and stripes with scalloped ends, full width of the screen. */
export function Awning({ stripes = 7, height = 26, bleed = true }: { stripes?: number; height?: number; bleed?: boolean }) {
  const t = useTheme();
  const c = (i: number) => (i % 2 ? t.colors.primaryContainer : t.colors.primary);
  return (
    <View accessible={false} pointerEvents="none" style={{ marginHorizontal: bleed ? -t.space.lg : 0 }}>
      <View style={{ height: Math.round(height / 3), backgroundColor: t.colors.primary, opacity: 0.85 }} />
      <View style={{ flexDirection: 'row' }}>
        {Array.from({ length: stripes }, (_, i) => (
          <View key={i} style={{ flex: 1 }}>
            <View style={{ height, backgroundColor: c(i) }} />
            <View style={{ width: '100%', aspectRatio: 2, backgroundColor: c(i), borderBottomLeftRadius: 999, borderBottomRightRadius: 999 }} />
          </View>
        ))}
      </View>
    </View>
  );
}

/** One plank: `cells` stand on it, `labels` sit on its front edge, column for column. */
export function Plank({ cells, labels, cols }: { cells: React.ReactNode[]; labels: React.ReactNode[]; cols: number }) {
  const t = useTheme();
  const pad = (xs: React.ReactNode[]) => [...xs, ...Array.from({ length: Math.max(0, cols - xs.length) }, () => null)];
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: t.space.xs }}>
        {pad(cells).map((c, i) => (
          <View key={i} style={{ flex: 1, alignItems: 'center' }}>
            {c}
          </View>
        ))}
      </View>
      <View style={{ height: 6, borderTopLeftRadius: 3, borderTopRightRadius: 3, backgroundColor: t.colors.primary }} />
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: t.space.xs, paddingTop: t.space.sm, paddingBottom: t.space.md, backgroundColor: t.colors.primaryContainer, borderBottomLeftRadius: t.radius.sm, borderBottomRightRadius: t.radius.sm }}>
        {pad(labels).map((l, i) => (
          <View key={i} style={{ flex: 1, alignItems: 'center', paddingHorizontal: 2 }}>
            {l}
          </View>
        ))}
      </View>
      <View style={{ height: 6, marginHorizontal: t.space.md, borderBottomLeftRadius: 6, borderBottomRightRadius: 6, backgroundColor: t.colors.onSurface, opacity: 0.07 }} />
    </View>
  );
}

/** A name on the plank's front edge, in full (it wraps, never "…"). */
export function EdgeLabel({ children, quiet }: { children: string; quiet?: boolean }) {
  const t = useTheme();
  return (
    <Text variant="label" style={{ textAlign: 'center', color: t.colors.onPrimaryContainer, opacity: quiet ? 0.6 : 1 }}>
      {children}
    </Text>
  );
}

export const ICON = 56;
const MARK = '#FFFFFF';

/** An app's icon: the picture when there is one, else its colour with the first letter. */
export function AppFace({ uri, name, color, size = ICON, dim }: { uri: string | null; name: string; color: string | null; size?: number; dim?: boolean }) {
  const t = useTheme();
  const r = Math.round(size * 0.3);
  return (
    <View collapsable={false} style={{ width: size, height: size, opacity: dim ? 0.45 : 1 }}>
      {uri ? (
        <Image source={{ uri }} style={{ width: size, height: size, borderRadius: r }} />
      ) : (
        <View style={{ width: size, height: size, borderRadius: r, backgroundColor: color && /^#[0-9a-fA-F]{6}$/.test(color) ? color : t.colors.primary, alignItems: 'center', justifyContent: 'center' }}>
          {/* White like Hatch's own icon marks: it sits on the app's colour, not on the theme. */}
          <Text variant="title" style={{ color: MARK, fontWeight: '600' }}>
            {name.trim().slice(0, 1).toUpperCase() || '?'}
          </Text>
        </View>
      )}
    </View>
  );
}

/**
 * An app standing on a plank: its soft contact shadow under it, and a badge on
 * its corner. `fresh`: it just went up (drops in). `busy`: still going up (bobs).
 */
export function Standing({
  children,
  badge,
  fresh,
  busy,
  style,
}: {
  children: React.ReactNode;
  badge?: React.ReactNode;
  fresh?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const y = useSharedValue(fresh && !reduced ? -28 : 0);
  const s = useSharedValue(fresh && !reduced ? 0.86 : 1);
  React.useEffect(() => {
    if (reduced) return;
    if (busy) {
      y.value = withRepeat(withTiming(-5, { duration: 520 }), -1, true);
      return;
    }
    y.value = withSpring(0, t.motion.spring.spatial);
    s.value = withSpring(1, t.motion.spring.spatial);
  }, [busy, reduced]);
  const anim = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }, { scale: s.value }] }));
  return (
    <View style={[{ alignItems: 'center', paddingTop: t.space.md }, style]}>
      <View style={{ position: 'absolute', bottom: 0, width: ICON * 0.8, height: 6, borderRadius: 3, backgroundColor: t.colors.onSurface, opacity: 0.12 }} />
      <Animated.View style={[{ marginBottom: 2 }, anim]}>
        {children}
        {badge ? <View style={{ position: 'absolute', top: -6, right: -8 }}>{badge}</View> : null}
      </Animated.View>
    </View>
  );
}

/** "Get": an app on a friend's plank you have not got. */
export function GetTag() {
  const t = useTheme();
  return (
    <View style={{ paddingHorizontal: t.space.sm, paddingVertical: 2, borderRadius: t.radius.full, backgroundColor: t.colors.primary, borderWidth: 2, borderColor: t.colors.surface }}>
      <Text variant="small" style={{ color: t.colors.onPrimary, fontWeight: '700', letterSpacing: 0.3 }}>
        Get
      </Text>
    </View>
  );
}

/** A check: you have it, or it is up. Pops in when it changes after the screen opened. */
export function Check({ pop }: { pop?: boolean }) {
  const t = useTheme();
  const reduced = useReducedMotion();
  const s = useSharedValue(pop && !reduced ? 0.4 : 1);
  React.useEffect(() => {
    if (pop && !reduced) s.value = withSpring(1, t.motion.spring.spatial);
  }, []);
  const anim = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  return (
    <Animated.View style={[{ width: 24, height: 24, borderRadius: 12, backgroundColor: t.colors.primary, borderWidth: 2, borderColor: t.colors.surface, alignItems: 'center', justifyContent: 'center' }, anim]}>
      <MaterialCommunityIcons name="check-bold" size={13} color={t.colors.onPrimary} />
    </Animated.View>
  );
}

/** A small spinner badge while an app is going up. */
export function Busy() {
  const t = useTheme();
  return (
    <View style={{ width: 24, height: 24, borderRadius: 12, backgroundColor: t.colors.surfaceContainerHigh, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ transform: [{ scale: 0.55 }] }}>
        <Progress />
      </View>
    </View>
  );
}

/** An empty spot on a plank: a dashed outline where an app will stand. */
export function Ghost({ height = ICON }: { height?: number }) {
  const t = useTheme();
  return (
    <View style={{ paddingTop: t.space.md, marginBottom: 2 }}>
      <View style={{ width: ICON, height, borderRadius: Math.round(ICON * 0.3), borderWidth: 2, borderStyle: 'dashed', borderColor: t.colors.primary, opacity: 0.35 }} />
    </View>
  );
}
