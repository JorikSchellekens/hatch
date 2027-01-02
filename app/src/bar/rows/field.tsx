// The field you type in, the same everywhere: on home at every height of the sheet, in an app, over an Android app.
import React from 'react';
import { View } from 'react-native';
import { Text } from '@hatch/kit';
import { emit } from '../../runtime/bus';
import { FieldInput, FieldRow, FIELD_TEXT, Mic, PictureButton, Question, Verb, Yours } from '../../sheet/Field';
import { FIELD } from '../../sheet/motion';
import { go, setSaid } from '../../sheet/state';
import { S } from '../../strings';
import AwayDot from '../AwayDot';
import { withAlpha } from '../withAlpha';
import type { Row } from './Row';
import { styles } from './styles';

export function fieldRow(c: Row) {
  const { t, paper, look, voice, view, onSheet, fieldOpen, searched, words, verb, rest, placeholder, short, dict, typing, input, prefilled, fieldNote, fieldRef, yours, listUp, paged, away, awayShown, visible, limitDot, openTypingKept, openTalks, lead, pick } = c;
  const { oneLine, lines, setLines } = look;
  const open = fieldOpen || !!typing;
  const dot = fieldOpen ? null : limitDot ? (
    <View style={[styles.dot, { backgroundColor: t.colors.attention }]} />
  ) : away && awayShown === 'dot' ? (
    <AwayDot tone={away.tone} visible={visible} accessibilityLabel={away.text} />
  ) : null;
  return (
    <FieldRow
      one={oneLine}
      lead={lead}
      onMark={open ? openTalks : undefined}
      end={
        <>
          {fieldOpen && !paged ? <Yours on={yours} shown={listUp} onPress={() => setSaid({ yours: !yours })} /> : null}
          {verb && !dict.listening ? (
            <Verb word={verb} onPress={dict.send} />
          ) : (
            <>
              {typing && !searched && !dict.listening && pick ? <PictureButton onPress={pick} /> : null}
              {typing ? dict.mic : <Mic onPress={() => void voice.beginListening(false)} />}
            </>
          )}
        </>
      }
    >
      {view.kind === 'typing' ? (
        <FieldInput
          input={input}
          d={dict}
          rest={lines === 1 && !dict.listening ? rest : ''}
          one={oneLine}
          short={dict.listening || fieldNote ? undefined : short}
          placeholder={dict.listening ? S.voiceFieldListening : fieldNote ?? placeholder}
          selected={prefilled}
          onLines={setLines}
          onBlur={() => {
            emit('bar:query', '');
            if (typing === 'point' && !searched.trim()) voice.point.end(false);
          }}
        />
      ) : (
        <View
          ref={fieldRef}
          accessible
          accessibilityRole="button"
          accessibilityLabel={S.barA11y}
          onAccessibilityTap={openTypingKept}
          accessibilityActions={[...(onSheet ? [{ name: 'apps', label: S.sheetApps }] : []), { name: 'talk', label: S.sheetTalk }]}
          onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'apps' ? go(fieldOpen ? 'rest' : 'full') : e.nativeEvent.actionName === 'talk' ? openTalks() : undefined)}
          style={[styles.row, { gap: t.space.sm }]}
        >
          {words ? (
            <Text numberOfLines={fieldOpen ? lines : 1} maxFontSizeMultiplier={FIELD.largest} style={[FIELD_TEXT, { color: paper.ink, flexShrink: 1 }]}>{words}</Text>
          ) : (
            <Question words={fieldNote ?? placeholder} short={fieldNote ? undefined : short} one={oneLine} first={look.fieldW - FIELD.mark - FIELD.height - (listUp ? 90 : 0)} color={withAlpha(paper.ink, 0.8)}>
              {dot}
            </Question>
          )}
          {words ? dot : null}
        </View>
      )}
      {dict.drain}
    </FieldRow>
  );
}
