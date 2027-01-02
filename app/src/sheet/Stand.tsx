// The sheet itself: its ground, the finger on it, its handle, and the edge where what stands on it ends at
// the field. The glass under it is GlassStage's, or SolidSheet's where there is none; the field at its foot is
// the Hatch bar. How it moves is state.ts and motion.ts. What stands on it is given: AppGrid.tsx, PageSlot.tsx.
import React from 'react';
import { Pressable, StatusBar, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion } from 'react-native-reanimated';
import { GestureDetector } from 'react-native-gesture-handler';
import { useTheme } from '@hatch/kit';
import HatchLauncher from '../../../modules/hatch-launcher';
import { barGlass, useGlassOn } from '../glass/barGlass';
import { S } from '../strings';
import { useSheetInk } from './ink';
import { SHEET } from './motion';
import { useStays } from './page';
import { SheetPan, useOpenPan } from './pan';
import SolidSheet from './SolidSheet';
import { fieldTop, go, putAway, sheetMotion, sheetTop, useSheetHeight } from './state';

/** `over`: what is not cut off at the sheet's sides (the letters at the edge). */
export default function Stand({ children, over }: { children: React.ReactNode; over?: React.ReactNode }) {
  const theme = useTheme();
  const { ink } = useSheetInk();
  const { width, height } = useWindowDimensions();
  const glass = useGlassOn();
  const stands = useSheetHeight();
  const calm = useReducedMotion();
  const m = sheetMotion();
  const { pill } = barGlass();
  const pan = useOpenPan();
  React.useEffect(() => {
    m.calm.value = calm;
  }, [m, calm]);
  const stay = useStays();
  React.useEffect(() => {
    m.stays.value = stay;
  }, [m, stay]);
  // An app opened over it: home is as it was when they come back.
  React.useEffect(() => {
    const subs = [HatchLauncher?.addListener('onHomeGone', putAway), HatchLauncher?.addListener('onHomePressed', () => go('rest'))];
    return () => subs.forEach((s) => s?.remove());
  }, []);
  // What stands on it ends where the field begins. Two moves instead of a height, so nothing is laid out again.
  const cut = useAnimatedStyle(() => ({ transform: [{ translateY: fieldTop(pill) + 2 - height }] }), [height]);
  const uncut = useAnimatedStyle(() => ({ transform: [{ translateY: height - fieldTop(pill) - 2 }] }), [height]);
  const panel = useAnimatedStyle(() => ({ transform: [{ translateY: sheetTop(m, pill) }] }));
  const handle = useAnimatedStyle(() => ({ transform: [{ translateY: sheetTop(m, pill) + 5 + 1.5 * Math.min(1, m.open.value) }, { scaleX: 1 + 0.45 * (m.pull.value ? 1 : 0) }] }));
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {stands === 'full' ? <StatusBar barStyle={theme.dark ? 'light-content' : 'dark-content'} /> : null}
      {glass ? null : <SolidSheet />}
      {stands === 'rest' || stay ? null : <Pressable style={StyleSheet.absoluteFill} onPress={() => go('rest')} accessibilityLabel={S.sheetCloseApps} accessibilityRole="button" />}
      <View pointerEvents={stands === 'rest' ? 'none' : 'box-none'} style={StyleSheet.absoluteFill} importantForAccessibility={stands === 'rest' ? 'no-hide-descendants' : 'auto'} accessibilityViewIsModal={stands !== 'rest'}>
        <Animated.View pointerEvents="box-none" style={[styles.cut, { height }, cut]}>
          <Animated.View pointerEvents="box-none" style={[{ height }, uncut]}>
            {/* The sheet's own ground: touches between icons are the sheet's, not home's. */}
            <SheetPan.Provider value={pan}>
              <GestureDetector gesture={pan}>
                <Animated.View collapsable={false} style={[styles.panel, { height }, panel]}>{children}</Animated.View>
              </GestureDetector>
            </SheetPan.Provider>
          </Animated.View>
        </Animated.View>
      </View>
      {stay ? null : <Animated.View pointerEvents="none" style={[styles.handle, { left: width / 2 - 15, backgroundColor: ink }, handle]} />}
      {over}
    </View>
  );
}

const styles = StyleSheet.create({
  cut: { position: 'absolute', left: SHEET.side, right: SHEET.side, top: 0, overflow: 'hidden' },
  panel: { position: 'absolute', left: -SHEET.side, right: -SHEET.side, top: 0 },
  handle: { position: 'absolute', top: 0, width: 30, height: 4, borderRadius: 2, opacity: 0.34 },
});
