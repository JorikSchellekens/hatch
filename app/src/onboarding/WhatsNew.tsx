// "See what's new": one card on home, once, for people who set Hatch up
// before the tour existed (their onboarded flag is set, so the tour never
// forced itself on them). Show me opens the tour; Not now puts it away for
// good; either answer is final. Compiled host code, drawn by HomeHost above
// home in Hatch's own fixed look, so a broken or restyled home cannot hide or
// restyle it.
//
// It floats: a full-screen, touch-through overlay with the card just above the
// bar, never part of any layout. Build 222: the kit ThemeProvider wraps its
// children in react-native-paper's PortalHost, a flex: 1 View, so the card's
// provider sat beside home as a flex sibling and took half the screen; the
// owner's home got squashed into the top half. The overlay View is outside the
// provider now, so whatever home looks like (shipped or edited), it keeps all
// of its height.
import React from 'react';
import { AppState, Platform, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Text, ThemeProvider, WaveMark, tokens, useTheme } from '@hatch/kit';
import { answerOffer, offerNow } from './offer';
import { showTour } from './tour';
import { O } from './strings';

const M = tokens.motion;
const B = tokens.bar;

export default function WhatsNew() {
  const [show, setShow] = React.useState(() => offerNow());
  // Answered in another window (MainActivity's tour, a second home instance): put away here too.
  React.useEffect(() => {
    if (!show) return;
    const sub = AppState.addEventListener('change', (a) => {
      if (a === 'active' && !offerNow()) setShow(false);
    });
    return () => sub.remove();
  }, [show]);
  if (!show) return null;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      <ThemeProvider fixed>
        <Card onDone={() => setShow(false)} />
      </ThemeProvider>
    </View>
  );
}

function Card({ onDone }: { onDone: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const p = useSharedValue(0);
  React.useEffect(() => {
    p.value = withDelay(1500, withSpring(1, M.spring.spatial));
  }, [p]);
  const closing = React.useRef(false);
  const close = (open: boolean) => {
    if (closing.current) return; // a second tap while it slides away
    closing.current = true;
    answerOffer();
    p.value = withTiming(0, { duration: M.duration.medium });
    setTimeout(onDone, M.duration.medium);
    if (open) showTour();
  };
  const style = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: 24 * (1 - p.value) }] }));
  // Just above the bar: the bar's reserve (useHatchBarInset) over the navigation inset.
  return (
    <Animated.View pointerEvents="box-none" style={[styles.wrap, { bottom: insets.bottom + B.reserve + t.space.sm, left: t.space.md, right: t.space.md }, style]}>
      <View style={[styles.card, { backgroundColor: t.colors.surfaceContainerHigh, borderRadius: t.radius.lg, padding: t.space.lg, gap: t.space.sm }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.md }}>
          <WaveMark width={30} height={20} />
          <Text variant="title" style={{ flex: 1 }}>
            {O.whatsNewTitle}
          </Text>
        </View>
        <Text color="onSurfaceVariant">{O.whatsNewBody}</Text>
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: t.space.sm }}>
          <Button title={O.whatsNewLater} variant="text" onPress={() => close(false)} />
          <Button title={O.whatsNewShow} onPress={() => close(true)} />
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', zIndex: 10 },
  card: Platform.select({
    android: { elevation: tokens.elevation[3].androidElevation },
    default: { shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  }),
});
