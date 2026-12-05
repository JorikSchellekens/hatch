import React from 'react';
import { View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { runOnUI, scheduleOnRN } from 'react-native-worklets';
import { AppBar, Button, Card, Screen, Text, useTheme, tokens } from '@hatch/kit';
import hatch from 'hatch';

// A custom worklet. On the UI runtime the global _WORKLET flag is true, so the
// result proves where it ran: 1042 = UI thread, 42 = JS thread.
function doubleOnUI(x: number) {
  'worklet';
  return x * 2 + ((globalThis as any)._WORKLET ? 1000 : 0);
}

export default function Hello() {
  const t = useTheme();
  const [count, setCount] = React.useState(0);
  const [workletResult, setWorkletResult] = React.useState<string>('not run yet');
  const scale = useSharedValue(1);
  const boxStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  const info = hatch.device.info();

  const report = (r: number) => {
    const msg = r === 1042 ? `ran on the UI thread (${r})` : `did not run on the UI thread (${r})`;
    setWorkletResult(msg);
    console.log(`worklet-probe: ${msg}`);
  };

  React.useEffect(() => {
    console.log(`hello opened in app ${hatch.app.id}`);
    runOnUI(() => {
      'worklet';
      scheduleOnRN(report, doubleOnUI(21));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <View style={{ flex: 1 }}>
      <AppBar title="Hello" />
      <Screen>
        <Card>
          <Text variant="title">Hi there</Text>
          <Text color="onSurfaceVariant">
            This little app runs inside Hatch on a {info.manufacturer} {info.model}.
          </Text>
        </Card>
        <Card>
          <Text variant="title">Tapped {count} times</Text>
          <Button title="Tap me" onPress={() => {
            setCount((c) => c + 1);
            scale.value = withSpring(1.25, tokens.motion.spring.spatial, () => {
              'worklet';
              scale.value = withSpring(1, tokens.motion.spring.spatial);
            });
          }} />
          <View style={{ alignItems: 'center', padding: t.space.xl }}>
            <Animated.View
              style={[{ width: 72, height: 72, borderRadius: t.radius.md, backgroundColor: t.colors.primaryContainer }, boxStyle]}
            />
          </View>
        </Card>
        <Card>
          <Text variant="label" color="onSurfaceVariant">Worklet check</Text>
          <Text>{workletResult}</Text>
        </Card>
      </Screen>
    </View>
  );
}
