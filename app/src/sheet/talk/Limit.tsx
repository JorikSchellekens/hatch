// Claude's usage limit, behind the line that says it: why, when it is over, and a reminder for then.
// Nothing goes on by itself after it, so nothing here says so. The words are kept (bar/keptWords.ts).
import React from 'react';
import { S } from '../../strings';
import { definePage } from '../page';
import { Buttons, Do, Say } from '../parts';
import { useNav } from './nav';
import { Stack } from './Stack';

function Body({ time, onRemind }: { time: string; onRemind(): void }) {
  const nav = useNav();
  return (
    <Stack>
      <Say kind="title" accessibilityRole="header">{S.limitTitle}</Say>
      <Say kind="second" soft>{S.limitDetail(time)}</Say>
      <Buttons><Do word={S.limitRemind} onPress={() => (nav.close(), onRemind())} /></Buttons>
    </Stack>
  );
}

export default definePage<{ time: string; onRemind(): void }>({ name: 'limit', Body });
