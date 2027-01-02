// What Hatch says stands in the field's own place, with one thing you can do about it (say.ts).
import React from 'react';
import { Pressable, View } from 'react-native';
import { IconButton } from '@hatch/kit';
import { FieldRow, Verb } from '../../sheet/Field';
import { fit } from '../../sheet/fit';
import { FIELD } from '../../sheet/motion';
import AwayDot from '../AwayDot';
import { StatusRoll } from '../pieces';
import type { Row } from './Row';
import { styles } from './styles';

export function saidRow(c: Row) {
  const { paper, look, saying, act, view, away, lineOn, visible, press, dismissAway } = c;
  if (!saying) return null;
  const news = view.kind === 'idle' && lineOn && away;
  return (
    <FieldRow
      one={look.fieldH}
      end={
        saying.act === 'stop' ? (
          <IconButton icon="stop" onPress={() => act('stop')} accessibilityLabel={saying.word ?? ''} />
        ) : saying.act && saying.word ? (
          <Verb quiet={saying.act === 'undo' || saying.act === 'remind'} word={saying.word} label={c.actLabel} onPress={() => act(saying.act!)} />
        ) : null
      }
    >
      <Pressable
        disabled={!press}
        onPress={press}
        accessible
        accessibilityLiveRegion="polite"
        accessibilityRole={press ? 'button' : 'text'}
        accessibilityLabel={saying.name ? `${saying.name} ${saying.text}` : saying.text}
        accessibilityActions={news ? [{ name: 'dismiss', label: c.dismissLabel }] : undefined}
        onAccessibilityAction={(e) => e.nativeEvent.actionName === 'dismiss' && dismissAway()}
        style={styles.said}
      >
        {news && !saying.name ? <AwayDot tone={away.tone} visible={visible} /> : null}
        <StatusRoll name={saying.name} line={saying.text} color={paper.ink} soft={paper.soft} fitted={c.saidFit} />
      </Pressable>
    </FieldRow>
  );
}

/** While somebody talks, and for the moment before the words go. The words themselves are over it (sheet/talk/Hear.tsx). */
export function voiceRow(c: Row) {
  const { look, paper, voice, view, voiceWord, sendLabel } = c;
  const listening = view.kind === 'listening';
  return (
    <FieldRow one={look.fieldH} end={listening ? null : <Verb word={sendLabel} onPress={voice.sendReview} />}>
      {/* A tap here stops listening (the pan sees it as G_STOPTAP); this is for screen readers. */}
      <View accessible accessibilityRole="button" accessibilityLabel={voiceWord} accessibilityLiveRegion="polite" onAccessibilityTap={() => (listening ? voice.finishHold('tap') : voice.editReview())} style={styles.said}>
        <StatusRoll name={null} line={voiceWord} color={paper.ink} soft={paper.soft} fitted={fit(voiceWord, { width: look.fieldW - FIELD.mark - 14, text: look.text, one: look.oneLine }, { shrink: true })} />
      </View>
    </FieldRow>
  );
}
