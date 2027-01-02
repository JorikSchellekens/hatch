// The finger on the bar: tap types, hold talks, up while talking points at things, sideways cancels,
// and a swipe up opens the app's place (INTERACTION 4.4, 4.10). One pan whose callbacks are worklets.
import React from 'react';
import { PanResponder } from 'react-native';
import { useReducedMotion, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { usePanGesture } from 'react-native-gesture-handler';
import { tokens } from '@hatch/kit';
import * as engine from '../engine/client';
import { barTouched } from '../glass/barGlass';
import { SLOP, SPRINGS, spring } from '../sheet/motion';
import type { Lift } from '../sheet/talk/Panel';
import { isDismissFling } from './awayLine';
import { pressEnded, reasonFromGesture } from './hold';
import { G_CANCEL, G_LIFT, G_LISTEN, G_NONE, G_PENDING, G_POINT, G_STOPTAP, G_SWIPE, type Talk } from './useTalk';
import type { BarView } from './view';

const B = tokens.bar;
const M = tokens.motion;

export function usePress({ appId, voice, view, enabled: panOn, onWall, onSheet, canPoint, hitSlop, awayCanGo, pillTop, pillMid, wake, tap, watch, dismissAway, openUp, lift, putDown }: {
  appId: string | null;
  voice: Talk;
  view: BarView;
  enabled: boolean;
  onWall: boolean;
  onSheet: boolean;
  canPoint: boolean;
  /** What stands at the end of the bar keeps its own press. */
  hitSlop: { right: number } | undefined;
  /** The idle pill has a line or dot about another app that a swipe can put away. */
  awayCanGo: boolean;
  pillTop: SharedValue<number>;
  pillMid: SharedValue<number>;
  /** The small mark is the bar too: it opens into the field under the finger. */
  wake(): void;
  tap(): void;
  /** A touch on the bar while Hatch works. */
  watch(): void;
  dismissAway(): void;
  /** Swiped up where there is no sheet: what this bar opens. */
  openUp(): void;
  /** In an app that is its place, and it follows the finger (sheet/talk/Panel.tsx). */
  lift: Lift | null;
  putDown(): void;
}) {
  const { gMode, holdOn, finger, point, checkPress, jsPoint, jsCancel, finishHold, talkRef, holdEnd } = voice;
  // What the bar shows now, for gesture callbacks that outlive this render.
  const viewKind = React.useRef(view.kind);
  viewKind.current = view.kind;
  /** The press began on the Working bar: a tap there watches it live, a hold still talks. */
  const pressOnWorking = React.useRef(false);
  const jsBegin = () => {
    if (onWall) barTouched();
    pressOnWorking.current = viewKind.current === 'working';
    wake();
    engine.warm(appId);
    checkPress(false);
  };

  const jsEnd = (mode: number, cancel: boolean) => {
    if (mode === G_STOPTAP) {
      finishHold('tap');
      return;
    }
    if (mode === G_PENDING) {
      // The finger lifted before listening began: typing, however late this runs (never the mic).
      if (pressEnded(talkRef.current !== null || holdEnd.current.active) === 'type') {
        if (pressOnWorking.current) watch();
        else tap();
      }
      else finishHold('release');
      return;
    }
    if (mode === G_LIFT || mode === G_SWIPE || mode === G_NONE) return;
    finishHold(reasonFromGesture(cancel));
  };
  const jsSwipe = () => openUp();
  const jsDown = () => putDown();
  const calm = useReducedMotion();
  const [open, reach, held] = [lift?.open ?? null, lift?.reach ?? null, lift?.held ?? null];
  const jsDismissAway = () => dismissAway();
  /** The idle pill has a working-away line or dot a swipe can put away (UI-thread copy). */
  const awayOn = useSharedValue(false);
  React.useEffect(() => {
    awayOn.value = awayCanGo;
  }, [awayCanGo, awayOn]);

  const cancelFlag = useSharedValue(false);
  const letGo = () => {
    'worklet';
    finger.down.value = withTiming(0, { duration: M.duration.short });
  };
  const pan = usePanGesture({
    minDistance: 0,
    enabled: panOn,
    hitSlop,
    onBegin: (e) => {
      'worklet';
      if (holdOn.value) {
        // Listening already (latched, or a hold that lost its finger): this touch stops it.
        gMode.value = G_STOPTAP;
        return;
      }
      gMode.value = G_PENDING;
      cancelFlag.value = false;
      finger.x.value = e.x;
      finger.y.value = e.y;
      finger.down.value = withTiming(1, { duration: M.duration.short });
      scheduleOnRN(jsBegin);
    },
    onUpdate: (e) => {
      'worklet';
      const m = gMode.value;
      if (m === G_PENDING) {
        if (onSheet && Math.abs(e.translationY) > SLOP && Math.abs(e.translationY) > Math.abs(e.translationX)) {
          // Up or down: the sheet has it (FieldDrag).
          gMode.value = G_SWIPE;
          letGo();
        } else if (e.translationY < -SLOP * 2 && -e.translationY > Math.abs(e.translationX)) {
          gMode.value = open ? G_LIFT : G_SWIPE;
          if (held) held.value = true;
          letGo();
          scheduleOnRN(jsSwipe);
        } else if (awayOn.value && isDismissFling(e.translationX, e.translationY, B.cancelDragDistance)) {
          // Working away: slide the pill sideways or down to put the line away (never stuck).
          gMode.value = G_SWIPE;
          letGo();
          scheduleOnRN(jsDismissAway);
        }
        return;
      }
      if (m === G_LIFT && open && reach) {
        open.value = Math.min(1, Math.max(0, (-e.translationY - SLOP * 2) / reach.value));
        return;
      }
      if (m === G_LISTEN || m === G_CANCEL || m === G_POINT) {
        if (m !== G_POINT && canPoint && e.absoluteY < pillTop.value - tokens.point.enterAbove) {
          gMode.value = G_POINT;
          letGo();
          scheduleOnRN(jsPoint);
        }
        let cancel: boolean;
        if (gMode.value === G_POINT) {
          const over = point.move(e.absoluteX, e.absoluteY);
          cancel = !over || e.absoluteY > pillMid.value;
        } else cancel = Math.abs(e.translationX) > B.cancelDragDistance;
        if (cancel !== cancelFlag.value) {
          cancelFlag.value = cancel;
          if (gMode.value !== G_POINT) gMode.value = cancel ? G_CANCEL : G_LISTEN;
          scheduleOnRN(jsCancel, cancel);
        }
      }
    },
    onDeactivate: (e) => {
      'worklet';
      if (gMode.value !== G_LIFT || !open || !held) return;
      held.value = false;
      const stays = open.value - e.velocityY / 1300 > 0.32;
      open.value = withSpring(stays ? 1 : 0, spring(...SPRINGS.open, calm));
      if (!stays) scheduleOnRN(jsDown);
    },
    onFinalize: () => {
      'worklet';
      const m = gMode.value;
      gMode.value = G_NONE;
      if (held?.value) {
        // Taken away half way (a call, another window): down again.
        held.value = false;
        if (open) open.value = withSpring(0, spring(...SPRINGS.open, calm));
        scheduleOnRN(jsDown);
      }
      if (m !== G_STOPTAP) letGo();
      scheduleOnRN(jsEnd, m, cancelFlag.value);
    },
  });

  // Swipe up on an expanded bar (Working, Done...): the same as from the field.
  const swipe = React.useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_e, g) => g.dy < -12 && Math.abs(g.dy) > Math.abs(g.dx) * 1.5,
        onPanResponderRelease: (_e, g) => {
          if (g.dy < -30 || g.vy < -0.5) openUp();
        },
        onPanResponderTerminationRequest: () => true,
      }),
    [openUp]
  );
  return { pan, swipe };
}
