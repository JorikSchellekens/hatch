// The Hatch bubble's JS side (native Bubble.kt), mounted once by the home host:
// - what each change to an Android app is doing goes to the bubble (bubbleState.ts):
//   the ring, needs you, error, Done with Undo;
// - Undo in the bubble's Done runs the same Undo as the bar's (engine.undo);
// - the app under the bubble counts as on screen (engine.appVisible), so its
//   ready line clears and its Done counts as seen, as for a Hatch app;
// - the bubble's colours and words follow the theme and COPY.md.
// It runs in the home screen's instance, where the changes run as turns
// (androidTurn.ts) and where the bubble's sheet (BubbleSheet.tsx) mounts.
import React from 'react';
import { useTheme } from '@hatch/kit';
import HatchLauncher from '../../../modules/hatch-launcher';
import * as engine from '../engine/client';
import { hook as hookAndroidTurns } from '../runtime/androidTurn';
import { S } from '../strings';
import { bubbleChanges, bubbleTurns, type BubbleTurn } from './bubbleState';

let installed = false;

function install() {
  const N = HatchLauncher;
  if (installed || !N) return;
  installed = true;
  hookAndroidTurns();
  let sent = new Map<string, BubbleTurn>();
  const push = () => {
    const now = bubbleTurns(engine.getState().turns, engine.canUndoAndroid());
    for (const [pkg, b] of bubbleChanges(sent, now)) {
      try {
        N.bubbleTurn(pkg, b.phase, b.requestId, b.undo);
      } catch {}
    }
    sent = now;
  };
  engine.subscribe(push);
  push();
  N.addListener('onBubbleUndo', (e) => {
    const turn = engine.getState().turns.find((t) => t.requestId === e.requestId);
    if (turn) engine.undo(turn);
  });
  let front: string | null = null;
  N.addListener('onBubbleFront', (e) => {
    const next = e.pkg ? engine.androidAppId(e.pkg) : null;
    if (next === front) return;
    if (front) engine.appVisible(front, false);
    front = next;
    if (next) engine.appVisible(next, true);
  });
}

/** Renders nothing: installs the bridge once and keeps the bubble's look in step with the theme. */
export default function BubbleBridge() {
  const t = useTheme();
  React.useEffect(install, []);
  const c = t.colors as Record<string, string>;
  const look = {
    surface: c.surfaceContainerHigh,
    onSurface: c.onSurface,
    outline: c.outline,
    primary: c.primary,
    secondary: c.secondary,
    tertiary: c.tertiary,
    attention: c.attention,
    error: c.error,
    label: S.barIdleHome,
    done: S.done,
    undo: S.undo,
    working: S.bubbleWorking,
    needs: S.bubbleNeeds,
  };
  const key = JSON.stringify(look);
  React.useEffect(() => {
    try {
      HatchLauncher?.bubbleLook(JSON.parse(key));
    } catch {}
  }, [key]);
  return null;
}
