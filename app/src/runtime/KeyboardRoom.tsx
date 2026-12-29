// Every mini-app ends above the keyboard while one of its own fields has it, so a field at the bottom
// (a Screen footer, a chat's message line) is seen while typing. The space the app keeps for the Hatch
// bar stays: the bar rides on the keyboard in it.
import React from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useKeyboardInset } from '@hatch/kit';
import { on } from './bus';
import { keyboardRoom, type Room } from './aboveKeyboard';

export default function KeyboardRoom({ appId, children }: { appId: string; children: React.ReactNode }) {
  const nav = useSafeAreaInsets().bottom;
  const [kb, probe] = useKeyboardInset(`app ${appId}`);
  const [barTyping, setBarTyping] = React.useState(false);
  React.useEffect(() => on('bar:typing', (e: { appId: string | null; on: boolean }) => e.appId === appId && setBarTyping(e.on)), [appId]);
  const [resized, setResized] = React.useState(0);
  const tallest = React.useRef(0);
  const was = React.useRef<Room>({ bars: false, room: 0 });
  was.current = keyboardRoom(was.current, { kb, resized, nav, barTyping });
  return (
    <View
      collapsable={false}
      style={{ flex: 1, paddingBottom: was.current.room }}
      onLayout={(e) => {
        const h = e.nativeEvent.layout.height;
        tallest.current = Math.max(tallest.current, h);
        setResized(tallest.current - h);
      }}
    >
      {probe}
      {children}
    </View>
  );
}
