// The finger on the open sheet, whatever stands on it: down from the top of what is there takes the sheet
// along, up from Half takes it to Full, everything else belongs to what is under the finger.
import React from 'react';
import { useSharedValue } from 'react-native-reanimated';
import { GestureStateManager, usePanGesture, type PanGesture } from 'react-native-gesture-handler';
import { barGlass } from '../glass/barGlass';
import { LEAVE, TAKE, verdict } from './motion';
import { aim, drag, drop, fieldTop, grab, heightNow, sheetMotion, sheetTop, useSheetHeight } from './state';

/** For a scroll view on the sheet: `simultaneousWith` this. */
export const SheetPan = React.createContext<PanGesture | null>(null);
export const useSheetPan = () => React.useContext(SheetPan) as PanGesture;

export function useOpenPan(): PanGesture {
  const stands = useSheetHeight();
  const m = sheetMotion();
  const { pill } = barGlass();
  const touch = useSharedValue({ x: 0, y: 0, t: 0, high: 0, moved: 0 });
  return usePanGesture({
    manualActivation: true,
    cancelsJSResponder: true,
    enabled: stands !== 'rest',
    onTouchesDown: (e) => {
      'worklet';
      const f = e.allTouches[0];
      if (!f) return;
      touch.value = { x: f.absoluteX, y: f.absoluteY, t: Date.now(), high: f.absoluteY, moved: 0 };
      // Still on its way: it stops under the finger and follows it.
      if (m.moving.value && Math.abs(sheetTop(m, pill) - (m.height.value === 2 ? m.at.value.full : fieldTop(pill) - m.at.value.half)) > 6) GestureStateManager.activate(e.handlerTag);
    },
    onTouchesMove: (e) => {
      'worklet';
      const f = e.allTouches[0];
      if (!f || m.pull.value) return;
      if (e.numberOfTouches > 1) return GestureStateManager.fail(e.handlerTag);
      const s = touch.value;
      const y = m.height.value === 2 ? m.scroll.value : 0;
      const high = y > 1 ? f.absoluteY : Math.min(s.high, f.absoluteY);
      const moved = Math.max(s.moved, Math.hypot(f.absoluteX - s.x, f.absoluteY - s.y));
      touch.value = { ...s, high, moved };
      const v = verdict({ height: m.height.value === 1 ? 'half' : 'full', scroll: y, dx: f.absoluteX - s.x, dy: f.absoluteY - s.y, down: f.absoluteY - high, held: Date.now() - s.t, moved });
      if (v === TAKE) GestureStateManager.activate(e.handlerTag);
      else if (v === LEAVE) GestureStateManager.fail(e.handlerTag);
    },
    onActivate: (e) => {
      'worklet';
      const up = e.absoluteY < touch.value.y;
      grab(m, pill, e.absoluteY, m.height.value === 2 ? 'close' : up ? 'mid' : 'closeHalf');
    },
    onUpdate: (e) => {
      'worklet';
      drag(m, e.absoluteY);
    },
    onDeactivate: (e) => {
      'worklet';
      drop(m, pill, e.absoluteY, e.velocityY);
    },
    onFinalize: () => {
      'worklet';
      // Taken away half way (a call, another finger): back to where it was.
      if (m.pull.value) aim(m, pill, heightNow(m));
    },
  });
}
