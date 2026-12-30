// One turn of a conversation, on the rail: what was asked, what Claude said and did, and what can be done with it.
import React from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { Appear, Button, Chip, Icon, Text, Wave, useTheme } from '@hatch/kit';
import * as engine from '../../engine/client';
import { S } from '../../strings';
import { hasSnap, snapUri } from '../snaps';
import { RichAnswer } from './Answer';
import { clock } from './clock';
import { styles } from './styles';

export function Turn({
  appId,
  commit,
  now,
  dim,
  time,
  prompt,
  steps,
  answer,
  failed,
  detail,
  onRetry,
  running,
  onStop,
  asking,
  onGoBack,
  onSee,
}: {
  appId: string | null;
  commit: string | null;
  now?: boolean;
  dim?: boolean;
  time: number;
  prompt: string;
  steps: string[];
  answer: string;
  /** It did not finish: one calm line with why (conversations.failLine). */
  failed?: string | null;
  /** The raw reason, under Details (power users). */
  detail?: string | null;
  onRetry?: () => void;
  running?: boolean;
  onStop?: () => void;
  /** The running turn: its question, while it asks one, is answered here too. */
  asking?: engine.Turn;
  onGoBack?: () => void;
  /** The picture: this change in Changes, before and after (never a Go back: that is its own button). */
  onSee?: () => void;
}) {
  const t = useTheme();
  const [open, setOpen] = React.useState(false);
  const pic = appId && commit && hasSnap(appId, commit) ? snapUri(appId, commit) : null;
  const summary = steps.length ? steps[steps.length - 1] : '';
  const ask = asking?.phase === 'choosing' ? asking.choose : null;
  return (
    <View collapsable={false} style={[styles.turn, { marginTop: t.space.lg, opacity: dim ? 0.45 : 1 }]}>
      {/* Rail node: the live wave, or the picture of the app after this turn. */}
      <View style={styles.node}>
        {running ? (
          <View style={[styles.liveNode, { backgroundColor: t.colors.surfaceContainerHigh }]}>
            <Wave width={28} height={16} amplitude={2} />
          </View>
        ) : !commit ? (
          // Nothing changed in this turn (a question, a talk): a quiet dot, not an empty picture frame.
          <View style={[styles.dot, { backgroundColor: now ? t.colors.primary : t.colors.outlineVariant }]} />
        ) : (
          <Pressable
            disabled={!onSee}
            onPress={onSee}
            accessibilityRole={onSee ? 'button' : undefined}
            accessibilityLabel={onSee ? S.sheetSeeChange : undefined}
            style={[
              styles.pic,
              {
                borderColor: now ? t.colors.primary : t.colors.outlineVariant,
                backgroundColor: t.colors.surfaceContainerHighest,
                boxShadow: now ? `0 0 0 3px ${t.colors.primary}40` : undefined,
              } as object,
            ]}
          >
            {pic ? <Image source={{ uri: pic }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
          </Pressable>
        )}
        {now ? (
          <Text variant="small" style={{ color: t.colors.primary, marginTop: 2 }}>
            {S.sheetNow}
          </Text>
        ) : null}
      </View>
      <View style={{ flex: 1, gap: t.space.xs }}>
        <View style={{ alignSelf: 'flex-end', maxWidth: '90%', backgroundColor: t.colors.primaryContainer, borderRadius: t.radius.md, paddingHorizontal: t.space.md, paddingVertical: t.space.sm }}>
          <Text selectable style={{ color: t.colors.onPrimaryContainer }}>{prompt}</Text>
        </View>
        {answer ? <RichAnswer text={answer} /> : null}
        {failed ? <Text color="onSurfaceVariant">{failed}</Text> : null}
        {running ? (
          steps.map((line, i) => (
            <Appear key={i} style={[styles.row, { gap: t.space.sm }]}>
              {i === steps.length - 1 ? <Wave width={16} height={12} amplitude={1.5} /> : <Icon name="check" size={16} color="primary" />}
              <Text variant="label" color="onSurfaceVariant" style={{ flex: 1 }}>
                {line}
              </Text>
            </Appear>
          ))
        ) : summary || detail ? (
          <Pressable onPress={() => setOpen((v) => !v)} accessibilityRole="button" style={[styles.row, { gap: t.space.xs }]}>
            <Text variant="label" color="onSurfaceVariant" numberOfLines={1} style={{ flex: 1 }}>
              {!summary ? S.sheetDetails : steps.length > 1 ? steps.slice(1).join(' · ') : summary}
            </Text>
            <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} />
          </Pressable>
        ) : null}
        {open && !running
          ? steps.map((line, i) => (
              <View key={i} style={[styles.row, { gap: t.space.sm }]}>
                <Icon name="check" size={16} color="primary" />
                <Text variant="label" color="onSurfaceVariant" style={{ flex: 1 }}>
                  {line}
                </Text>
              </View>
            ))
          : null}
        {open && !running && detail ? (
          <Text variant="small" color="onSurfaceVariant" selectable numberOfLines={8} style={{ fontFamily: 'monospace' }}>
            {detail}
          </Text>
        ) : null}
        {ask ? (
          <View style={{ gap: t.space.sm, marginTop: t.space.sm }}>
            <Text>{ask.question}</Text>
            <View style={[styles.row, { justifyContent: 'flex-start', flexWrap: 'wrap', gap: t.space.sm }]}>
              {ask.options.map((o) => (
                <Chip key={o.pick} label={o.label} onPress={() => asking && engine.answer(asking, o.pick)} />
              ))}
            </View>
          </View>
        ) : null}
        <View style={[styles.row, { justifyContent: 'flex-start', gap: t.space.sm }]}>
          {running && onStop ? <Button title={ask ? S.stopChange : S.stop} variant={ask ? 'text' : 'tonal'} onPress={onStop} /> : null}
          {onRetry ? <Button title={S.sheetTryAgain} variant="tonal" onPress={onRetry} /> : null}
          {!running ? (
            <Text variant="small" color="onSurfaceVariant">
              {clock(time)}
            </Text>
          ) : null}
          {onGoBack ? <Button title={S.sheetGoBack} variant="text" onPress={onGoBack} /> : null}
        </View>
      </View>
    </View>
  );
}
