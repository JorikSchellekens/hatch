// The usage limit in full: when it ends, and a reminder for then.
import React from 'react';
import { Dialog } from '@hatch/kit';
import * as engine from '../engine/client';
import { S } from '../strings';
import { scheduleLimitBack } from './notify';
import { timeOf } from './view';

export default function LimitDialog({ turn, open, onClose }: { turn: engine.Turn; open: boolean; onClose: () => void }) {
  const until = turn.needs?.resetsAt;
  return (
    <Dialog
      visible={open}
      title={S.limitTitle}
      body={S.limitDetail(timeOf(until) ?? '')}
      confirm={{
        label: S.limitRemind,
        onPress: () => {
          onClose();
          if (until) scheduleLimitBack(until);
          engine.dismiss(turn.requestId);
        },
      }}
      cancel={{
        label: S.limitOk,
        onPress: () => {
          onClose();
          engine.dismiss(turn.requestId);
        },
      }}
      onDismiss={onClose}
    />
  );
}
