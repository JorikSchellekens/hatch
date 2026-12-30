// The field of home's sheet (SPEC 3.5), at every height, and what Hatch says in its place.
import React from 'react';
import { View } from 'react-native';
import { IconButton, Text } from '@hatch/kit';
import * as engine from '../../engine/client';
import { emit } from '../../runtime/bus';
import { FieldInput, FieldRow, FIELD_TEXT, Mic, Verb, Yours } from '../../sheet/Field';
import { go, setSaid } from '../../sheet/state';
import { S } from '../../strings';
import { allowNow } from '../allow';
import AwayDot from '../AwayDot';
import { StatusRoll } from '../pieces';
import { withAlpha } from '../restScrim';
import { rulesNative } from '../useTurnFlow';
import { undoChip } from './idle';
import type { Row, RowOf } from './Row';
import { styles } from './styles';

export function fieldRow(c: Row) {
  const { t, ui, paper, look, voice, view, fieldOpen, searched, found, placeholder, dict, typing, input, prefilled, fieldNote, yours, listUp, signFirst, signingIn, undoFor, away, awayShown, visible, limitDot, openTypingKept, openSheet } = c;
  const { oneLine, lines, setLines } = look;
  const conversation = () => openSheet('recent');
  const drained = undoFor && !fieldOpen;
  // The field, at every height of the sheet. At rest it is the bar; the wave mark opens what was asked.
  const words = fieldOpen || !found?.apps.length ? searched : '';
  return (
    <FieldRow
      one={oneLine}
      onMark={fieldOpen ? conversation : undefined}
      end={
        drained ? undoChip(c) : (
          <>
            {fieldOpen ? <Yours on={yours} shown={listUp} onPress={() => setSaid({ yours: !yours })} /> : null}
            {fieldOpen && searched && found?.verb && !dict.listening ? <Verb word={signFirst && found.verb !== S.verbOpen ? (signingIn ? S.verbSigningIn : S.verbSignIn) : found.verb} onPress={dict.send} /> : typing ? dict.mic : <Mic onPress={() => void voice.beginListening(false)} />}
          </>
        )
      }
    >
      {view.kind === 'typing' ? (
        <FieldInput
          input={input}
          d={dict}
          rest={lines === 1 && !dict.listening ? found?.rest ?? '' : ''}
          placeholder={dict.listening ? S.voiceFieldListening : fieldNote ?? placeholder}
          selected={prefilled}
          onLines={setLines}
          onBlur={() => emit('bar:query', '')}
        />
      ) : (
        <View
          accessible
          accessibilityRole="button"
          accessibilityLabel={S.barA11y}
          onAccessibilityTap={openTypingKept}
          accessibilityActions={[{ name: 'apps', label: S.sheetApps }, { name: 'talk', label: S.sheetTalk }]}
          onAccessibilityAction={(e) => (e.nativeEvent.actionName === 'apps' ? go(fieldOpen ? 'rest' : 'full') : e.nativeEvent.actionName === 'talk' ? conversation() : undefined)}
          style={[styles.row, { gap: t.space.sm }]}
        >
          <Text numberOfLines={fieldOpen ? lines : 1} style={[FIELD_TEXT, { color: words ? paper.ink : withAlpha(paper.ink, 0.8), flexShrink: 1 }]}>
            {words || (fieldOpen ? placeholder : ui.bar.idleLabel)}
          </Text>
          {fieldOpen ? null : limitDot ? (
            <View style={[styles.dot, { backgroundColor: t.colors.attention }]} />
          ) : away && awayShown === 'dot' && !undoFor ? (
            <AwayDot tone={away.tone} visible={visible} accessibilityLabel={away.text} />
          ) : null}
        </View>
      )}
      {dict.drain}
    </FieldRow>
  );
}

/** What Hatch says stands in the field's own place, with one thing you can do about it. */
export function saidRow(c: RowOf<'working' | 'done' | 'flash'>) {
  const { paper, look, view, line, clip, stopShown, openSheet } = c;
  const { oneLine, twoLine } = look;
  const conversation = () => openSheet('recent');
  return (
    <FieldRow
      one={oneLine}
      end={
        view.kind === 'working' && stopShown ? (
          <IconButton icon="stop" onPress={() => engine.cancel(view.kind === 'working' ? view.requestId : '')} accessibilityLabel={S.stop} />
        ) : view.kind === 'done' && view.allow ? (
          <Verb word={S.barAllow} onPress={() => view.kind === 'done' && view.allow && allowNow(rulesNative, view.allow)} />
        ) : null
      }
    >
      <View accessible accessibilityLiveRegion="polite" accessibilityRole={view.kind === 'working' ? 'button' : 'text'} onAccessibilityTap={view.kind === 'working' ? conversation : undefined} style={{ alignSelf: 'stretch', flex: 1, justifyContent: 'center' }}>
        <StatusRoll line={twoLine ? line : clip(line)} color={paper.ink} align="left" lines={twoLine ? 2 : 1} />
      </View>
    </FieldRow>
  );
}
