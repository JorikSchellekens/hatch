// Hatch asks which: the question and its answers over the bar.
import React from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import Animated from 'react-native-reanimated';
import { Button, Chip, Text, tokens } from '@hatch/kit';
import * as engine from '../../engine/client';
import { S } from '../../strings';
import type { RowOf } from './Row';
import { styles } from './styles';

const B = tokens.bar;

export function Choices({ t, look, view }: RowOf<'choosing'>) {
  const { height } = useWindowDimensions();
  const { wordsStyle } = look;
  return (
    <>
      {view.question.length > B.statusMaxChars ? (
        // What a change to an Android app adds can be longer than the pill: all of it, before the answer.
        <ScrollView style={{ flexGrow: 0, maxHeight: height * 0.4, marginBottom: B.chipsGap, borderRadius: t.radius.lg, backgroundColor: t.colors.surfaceContainerHigh }} contentContainerStyle={{ padding: t.space.md }}>
          <Text>{view.question}</Text>
        </ScrollView>
      ) : null}
      {/* On a card as wide as the bar: the answers never lie across the dock's icons, and long ones wrap. */}
      <Animated.View style={[{ alignSelf: 'stretch', marginBottom: B.chipsGap, paddingTop: t.space.lg, borderRadius: t.radius.lg, backgroundColor: t.colors.surfaceContainerHigh }, wordsStyle]}>
        <View style={[styles.row, styles.center, { flexWrap: 'wrap', gap: t.space.sm, paddingHorizontal: t.space.lg }]}>
          {view.options.map((o) => (
            <Chip key={o.pick} label={o.label} onPress={() => engine.answer(view.turn, o.pick)} />
          ))}
        </View>
        {/* Not an answer: it ends the whole change, so it sits apart from them and is quiet. */}
        <Button title={S.stopChange} variant="text" onPress={() => engine.cancel(view.turn.requestId)} style={{ alignSelf: 'center', marginVertical: t.space.xs }} />
      </Animated.View>
    </>
  );
}
