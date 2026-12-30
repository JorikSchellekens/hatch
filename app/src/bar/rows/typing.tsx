// The field where the bar is a pill: in an app, and on a home that keeps a list of its own.
import React from 'react';
import { TextInput, View } from 'react-native';
import { emit } from '../../runtime/bus';
import { S } from '../../strings';
import { FieldTrail } from '../Dictate';
import { withAlpha } from '../restScrim';
import type { Row } from './Row';
import { styles } from './styles';

export function typingRow({ t, look, voice, appId, typing, text, input, dict, prefilled, fieldNote }: Row) {
  const { clear } = look;
  const { point } = voice;
  return (
    <View collapsable={false} style={[styles.row, { flex: 1, paddingLeft: t.space.lg }]}>
      <TextInput
        ref={input}
        value={dict.value}
        onChangeText={dict.onChangeText}
        onPressIn={dict.hold}
        onBlur={() => {
          emit('bar:query', '');
          if (typing === 'point' && !text.trim()) point.end(false);
        }}
        placeholder={dict.listening ? S.voiceFieldListening : fieldNote ?? (typing === 'point' ? S.placeholderPointAt : appId === null ? S.barPlaceholderHome : S.barPlaceholderApp)}
        placeholderTextColor={clear ? withAlpha(t.colors.onSurface, 0.9) : t.colors.onSurfaceVariant}
        style={[t.type.body as object, { flex: 1, color: t.colors.onSurface }]}
        returnKeyType="send"
        onSubmitEditing={dict.send}
        autoFocus
        // Kept words come back selected: typing replaces them, send sends them.
        selectTextOnFocus={prefilled}
        blurOnSubmit
      />
      <FieldTrail d={dict} canSend={!!dict.value.trim()} sendLabel={S.barA11ySend} />
      {dict.drain}
    </View>
  );
}
