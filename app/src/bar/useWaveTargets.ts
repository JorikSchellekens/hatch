// What the wave does in each state. The frame loop does the rest on the UI thread (BarWave.tsx).
import React from 'react';
import { tokens } from '@hatch/kit';
import type * as engine from '../engine/client';
import { useWaveLoop, type WaveCtl } from './BarWave';
import type { BarView } from './view';

export function useWaveTargets({ ctl, view, finish, visible, limitTurn }: { ctl: WaveCtl; view: BarView; finish: unknown; visible: boolean; limitTurn: engine.Turn | null }) {
  React.useEffect(() => {
    const k = view.kind;
    ctl.listen.value = k === 'listening' ? 1 : 0;
    ctl.breathe.value = k === 'working' ? 1 : 0;
    ctl.tauA.value = 200;
    if (k === 'listening') {
      ctl.mode.value = 1;
      ctl.alphaT.value = 1;
      ctl.dir.value = 1;
    } else if (k === 'working') {
      ctl.mode.value = 1;
      ctl.At.value = finish ? 0 : tokens.wave.working.A;
      ctl.tauA.value = finish ? 90 : 200;
      ctl.alphaT.value = finish ? 0 : 1;
      ctl.dir.value = view.turn.reverse ? -1 : 1;
    } else if (k === 'choosing') {
      ctl.mode.value = 1;
      ctl.At.value = tokens.wave.choosing.A;
      ctl.alphaT.value = tokens.wave.choosing.alpha;
    } else if (k === 'done') {
      ctl.mode.value = 1;
      ctl.At.value = 0;
      ctl.alphaT.value = 0;
    } else if (k === 'needs' && view.limit) {
      ctl.mode.value = 2;
    } else {
      ctl.mode.value = 0;
      ctl.At.value = 0;
    }
  }, [view.kind, finish, (view as { turn?: engine.Turn }).turn?.reverse, (view as { limit?: boolean }).limit]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (view.kind === 'working') ctl.kicks.value = view.turn.kicks;
  }, [view.kind === 'working' ? view.turn.kicks : -1]); // eslint-disable-line react-hooks/exhaustive-deps
  React.useEffect(() => {
    if (view.kind !== 'done') return;
    ctl.sweepDir.value = view.reverse ? -1 : 1;
    ctl.sweepColor.value = view.reverse ? 1 : 0;
    ctl.sweepReq.value += 1;
  }, [view.kind]); // eslint-disable-line react-hooks/exhaustive-deps
  // Usage limit: the dots fill with the time passed (checked every few seconds; the breathing is on the UI thread).
  React.useEffect(() => {
    if (!visible || !limitTurn?.needs) return;
    const from = limitTurn.t;
    const to = limitTurn.needs.resetsAt ?? 0;
    const tick = () => {
      ctl.dotsFrac.value = to > from ? Math.min(1, (Date.now() - from) / (to - from)) : 0;
    };
    tick();
    const id = setInterval(tick, 5000);
    return () => clearInterval(id);
  }, [visible, limitTurn?.requestId, limitTurn?.needs?.resetsAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const animates = view.kind === 'listening' || view.kind === 'working' || view.kind === 'choosing' ||
    view.kind === 'done' || (view.kind === 'needs' && view.limit === true);
  useWaveLoop(ctl, visible && animates);
}
