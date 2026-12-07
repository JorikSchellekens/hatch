// "See what's new": one card on home, once, for people who set Hatch up
// before the tour existed (their onboarded flag is set, so the tour never
// forced itself on them). Show me opens the tour; Not now puts it away for
// good. Compiled host code, drawn by HomeHost above home in Hatch's own fixed
// look, so a broken or restyled home cannot hide or restyle it. It slides in
// from the top after home has settled and never takes more than the card.
import React from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withDelay, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Text, ThemeProvider, WaveMark, tokens, useTheme } from '@hatch/kit';
import { setTourOffered, shouldOfferTour } from './store';
import { showTour } from './tour';
import { O } from './strings';

const M = tokens.motion;

export default function WhatsNew() {
  const [show, setShow] = React.useState(shouldOfferTour);
  if (!show) return null;
  return (
    <ThemeProvider fixed>
      <Card onDone={() => setShow(false)} />
    </ThemeProvider>
  );
}

function Card({ onDone }: { onDone: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const p = useSharedValue(0);
  React.useEffect(() => {
    p.value = withDelay(1500, withSpring(1, M.spring.spatial));
  }, [p]);
  const close = (open: boolean) => {
    setTourOffered();
    p.value = withTiming(0, { duration: M.duration.medium });
    setTimeout(onDone, M.duration.medium);
    if (open) showTour();
  };
  const style = useAnimatedStyle(() => ({ opacity: p.value, transform: [{ translateY: -24 * (1 - p.value) }] }));
  return (
    <Animated.View style={[styles.wrap, { top: insets.top + t.space.sm, left: t.space.md, right: t.space.md }, style]}>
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
  card: { elevation: 6 },
});
