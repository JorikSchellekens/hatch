// A turn in the pill: working, done, an error with Try again, and anything said in one line.
import React from 'react';
import { Pressable, View } from 'react-native';
import { Chip, IconButton, Text, tokens } from '@hatch/kit';
import * as engine from '../../engine/client';
import { S } from '../../strings';
import { allowNow } from '../allow';
import { DrawnCheck, StatusRoll } from '../pieces';
import { rulesNative } from '../useTurnFlow';
import type { RowOf } from './Row';
import { styles } from './styles';

const B = tokens.bar;

export function workingRow({ t, look, appId, view, line, clip, openSheet }: RowOf<'working'>) {
  const { ink } = look;
  return (
    <View collapsable={false} style={[styles.row, styles.fill, { paddingLeft: t.space.lg, gap: t.space.sm }]}>
      {view.turn.isNew && view.turn.name ? (
        <View style={[styles.tile, { backgroundColor: t.colors.primaryContainer }]}>
          <Text variant="label" style={{ color: t.colors.onPrimaryContainer }}>
            {view.turn.name.slice(0, 1).toUpperCase()}
          </Text>
        </View>
      ) : null}
      {/* Tap while Working: watch it live in the sheet (INTERACTION 4.11). */}
      {/* The bar's own gesture takes the press here: a tap opens the sheet, a hold talks. */}
      <View style={[styles.fill, { alignSelf: 'stretch', justifyContent: 'center' }]} accessible accessibilityRole="button" onAccessibilityTap={() => openSheet(appId === null ? 'recent' : 'chat')}>
        <StatusRoll line={clip(line)} color={ink} />
      </View>
      {view.turn.kind === 'undo' || view.turn.kind === 'goBack' || view.turn.kind === 'action' ? <View style={{ width: t.space.lg }} /> : <IconButton icon="stop" onPress={() => engine.cancel(view.requestId)} accessibilityLabel={S.stop} />}
    </View>
  );
}

export function doneRow({ t, h, look, view, line, clip }: RowOf<'done'>) {
  const { ink, twoLine } = look;
  return (
    <View collapsable={false} style={[styles.row, styles.fill, { paddingHorizontal: t.space.lg, gap: t.space.sm }]}>
      <DrawnCheck color={t.colors.primary} />
      {/* In the same place as Working's line, so the last status rolls into it. */}
      <View style={[styles.fill, { alignSelf: 'stretch' }]}>
        <StatusRoll line={twoLine ? (line.length > 2 * B.statusMaxChars ? line.slice(0, 2 * B.statusMaxChars - 1) + '…' : line) : clip(line)} color={ink} lines={twoLine ? 2 : 1} />
      </View>
      {view.allow ? (
        <Chip
          label={S.barAllow}
          onPress={() => {
            h.tap();
            if (view.allow) allowNow(rulesNative, view.allow);
          }}
        />
      ) : null}
    </View>
  );
}

export function errorRow({ t, look, view, line, retry }: RowOf<'error'>) {
  const { ink, twoLine } = look;
  // Tap the words to change them; Try again sends them as they were.
  const tn = view.turn;
  const canRetry = view.retry;
  return (
    <View collapsable={false} style={[styles.row, styles.fill, { paddingLeft: t.space.lg, paddingRight: canRetry ? t.space.sm : t.space.lg, gap: t.space.sm }]}>
      <Pressable
        style={[styles.fill, { alignSelf: 'stretch' }]}
        onPress={canRetry ? () => retry(tn, 'reword') : undefined}
        accessibilityRole={canRetry ? 'button' : undefined}
        accessibilityHint={canRetry ? S.barErrorEditA11y : undefined}
      >
        <StatusRoll line={line} color={ink} align={canRetry ? 'left' : 'center'} lines={twoLine ? 2 : 1} />
      </Pressable>
      {canRetry ? <Chip label={S.barTryAgain} onPress={() => retry(tn, canRetry)} /> : null}
    </View>
  );
}

/** Needs you, a note, a question: the words, and a press where there is something to do. */
export function messageRow({ t, look, view, line }: RowOf<'needs' | 'note' | 'flash' | 'choosing'>) {
  const { ink, twoLine } = look;
  const press = view.kind === 'needs' || view.kind === 'note' ? view.onPress : undefined;
  return (
    <Pressable style={[styles.fill, { paddingHorizontal: t.space.lg, alignSelf: 'stretch' }]} onPress={press} accessibilityRole={press ? 'button' : undefined}>
      <StatusRoll line={line} color={ink} align="center" lines={twoLine ? 2 : 1} />
    </Pressable>
  );
}
