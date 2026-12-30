// Listening: tinted pill, mic, "Listening", what to do to finish, and every word heard so far.
// Review: the same words on a grey pill, "Sending..." with a draining line; tap them to change.
import React from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { Icon, IconButton, Text } from '@hatch/kit';
import { S } from '../../strings';
import { voiceLook as VL } from '../voiceLook';
import type { RowOf } from './Row';
import { styles } from './styles';

export function voiceRow({ t, look, voice, view }: RowOf<'listening' | 'review'>) {
  const { colors, ink } = look;
  const { talk, speech, review, hint, wordsScroll, setVoiceWordsH, finishHold, editReview, sendReview } = voice;
  const listeningNow = view.kind === 'listening';
  const cancelNow = talk === 'cancel';
  const words = listeningNow ? speech.partial : review?.text ?? '';
  const accent = listeningNow && !cancelNow ? colors[VL.colors.listeningAccent] : t.colors.onSurfaceVariant;
  const title = listeningNow
    ? cancelNow
      ? VL.copy.cancel
      : VL.copy.listening
    : review?.waiting
      ? VL.copy.finishing
      : review?.auto
        ? VL.copy.sending
        : VL.copy.stopped;
  const right = listeningNow ? (cancelNow ? '' : speech.latched ? VL.copy.tapToSend : VL.copy.letGo) : VL.copy.change;
  const body = (
    <View style={[styles.fill, { paddingVertical: VL.layout.padV }]}>
      <View style={[styles.row, { height: VL.layout.headerHeight, gap: t.space.sm }]}>
        <Icon name={listeningNow ? 'microphone' : 'arrow-up'} size={18} color={listeningNow && !cancelNow ? 'primary' : 'onSurfaceVariant'} />
        <Text variant="label" style={{ color: accent }}>
          {title}
        </Text>
        <View style={styles.fill} />
        <Text variant="label" style={{ color: t.colors.onSurfaceVariant }}>
          {right}
        </Text>
      </View>
      <ScrollView
        ref={wordsScroll}
        style={{ maxHeight: VL.layout.maxLines * VL.layout.lineHeight }}
        scrollEnabled={!listeningNow}
        showsVerticalScrollIndicator={false}
        onContentSizeChange={(_w, hh) => {
          setVoiceWordsH(hh);
          wordsScroll.current?.scrollToEnd({ animated: false });
        }}
      >
        <Text style={{ lineHeight: VL.layout.lineHeight, color: words ? ink : t.colors.onSurfaceVariant }}>{words || (listeningNow ? hint || VL.copy.talkNow : '')}</Text>
      </ScrollView>
    </View>
  );
  return listeningNow ? (
    // A tap here stops listening (the pan sees it as G_STOPTAP); this label is for screen readers.
    <View collapsable={false} accessible accessibilityRole="button" accessibilityLabel={`${VL.copy.listening}. ${speech.latched ? VL.copy.tapToSend : VL.copy.letGo}`} onAccessibilityTap={() => finishHold('tap')} style={[styles.row, styles.fill, { paddingHorizontal: t.space.lg }]}>
      {body}
    </View>
  ) : (
    <View collapsable={false} style={[styles.row, styles.fill, { paddingLeft: t.space.lg }]}>
      <Pressable style={[styles.fill, { alignSelf: 'stretch' }]} onPress={editReview} accessibilityRole="button" accessibilityLabel={VL.copy.reviewA11y}>
        {body}
      </Pressable>
      <IconButton icon="arrow-up" variant="filled" onPress={sendReview} accessibilityLabel={S.barA11ySend} />
    </View>
  );
}
