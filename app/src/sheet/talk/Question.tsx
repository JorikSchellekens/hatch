// Hatch asks before it goes on: the question and its answers over the field. Put away, the field keeps the question
// (bar/say.ts) until it is answered or the change is stopped.
import React from 'react';
import * as engine from '../../engine/client';
import { S } from '../../strings';
import { definePage } from '../page';
import { Buttons, Do, Say } from '../parts';
import { Stack } from './Stack';

export function Answers({ turn }: { turn: engine.Turn }) {
  const ask = turn.choose;
  if (!ask) return null;
  return (
    <>
      <Buttons>
        {ask.options.map((o, i) => <Do key={o.pick} word={o.label} quiet={i > 0} onPress={() => engine.answer(turn, o.pick)} />)}
      </Buttons>
      {/* Not an answer: it ends the whole change, so it stands apart from them. */}
      <Buttons><Do word={S.stopChange} quiet small onPress={() => engine.cancel(turn.requestId)} /></Buttons>
    </>
  );
}

export default definePage<{ turn: engine.Turn }>({
  name: 'question',
  Body: ({ turn }) => (
    <Stack>
      <Say kind="title" accessibilityRole="header">{turn.choose?.question ?? ''}</Say>
      <Answers turn={turn} />
    </Stack>
  ),
});
