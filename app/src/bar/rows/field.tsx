// The field you type in, the same everywhere: on home at every height of the sheet, in an app, over an Android app.
import React from 'react';
import { View } from 'react-native';
import { Text } from '@hatch/kit';
import { emit } from '../../runtime/bus';
import { FieldInput, FieldRow, FIELD_TEXT, Mic, PictureButton, Verb, Yours } from '../../sheet/Field';
import { go, setSaid } from '../../sheet/state';
import { S } from '../../strings';
import AwayDot from '../AwayDot';
import { withAlpha } from '../withAlpha';
import type { Row } from './Row';
import { styles } from './styles';

export function fieldRow(c: Row) {
  const { t, paper, look, voice, view, onSheet, fieldOpen, searched, words, verb, rest, placeholder, dict, typing, input, prefilled, fieldNote, fieldRef, yours, listUp, away, awayShown, visible, limitDot, openTypingKept, openTalks, lead, pick } = c;
  const { oneLine, lines, setLines } = look;
  const open = fieldOpen || !!typing;
  return (
    <FieldRow
      one={oneLine}
      lead={lead}
      onMark={open ? openTalks : undefined}
      end={
        <>
          {fieldOpen ? <Yours on={yours} shown={listUp} onPress={() => setSaid({ yours: !yours })} /> : null}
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
          {/* Large text: the question gets a little smaller before it is cut. Your own words never do. */}
          <Text numberOfLines={fieldOpen ? lines : 1} adjustsFontSizeToFit={!words} minimumFontScale={0.7} style={[FIELD_TEXT, { color: words ? paper.ink : withAlpha(paper.ink, 0.8), flexShrink: 1 }]}>
            {words || fieldNote || placeholder}
          </Text>
          {fieldOpen ? null : limitDot ? (
            <View style={[styles.dot, { backgroundColor: t.colors.attention }]} />
          ) : away && awayShown === 'dot' ? (
            <AwayDot tone={away.tone} visible={visible} accessibilityLabel={away.text} />
          ) : null}
        </View>
      )}
      {dict.drain}
    </FieldRow>
  );
}
