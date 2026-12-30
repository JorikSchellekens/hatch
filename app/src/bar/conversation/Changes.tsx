// The visual history of an app (SPEC 4.4): every change as a card, newest first, under what Hatch learns from it.
import React from 'react';
import { View, useWindowDimensions } from 'react-native';
import { Button, Text, useTheme } from '@hatch/kit';
import type * as engine from '../../engine/client';
import { S } from '../../strings';
import { useHatchUi } from '../../ui/useHatchUi';
import { currentRow, wentBackIn } from '../historyFocus';
import { ChangeCard, removable } from './ChangeCard';
import { Learns } from './Learns';
import { styles } from './styles';

export function Changes({ appId, name, hist, since, waiting, trying, onTry, seeCommit, onListTop, onFound, goBack, remove }: {
  appId: string | null;
  name: string;
  hist: engine.HistoryItem[] | null;
  /** Scroll to the overnight changes made after this time. */
  since?: number;
  waiting: engine.WaitingUpdate | null;
  trying: boolean;
  onTry(appId: string): void;
  /** The change to bring into view. */
  seeCommit: string | null;
  onListTop(y: number): void;
  onFound(y: number): void;
  goBack(commit: string, time: number): void;
  remove(it: engine.HistoryItem): void;
}) {
  const t = useTheme();
  const ui = useHatchUi();
  const { width: winW } = useWindowDimensions();
  const list = hist ?? [];
  const nowAt = currentRow(list.map((x) => ({ commit: x.commit, to: wentBackIn(x.message) })));
  const firstNight = since ? list.findIndex((it) => it.auto && it.time >= since) : -1;
  // ui.json changes.layout (SPEC 3.4): one card per row, or two.
  const grid = ui.changes.layout === 'grid';
  const listW = winW - 2 * t.space.lg; // the sheet's padding
  const cardW = grid ? (listW - t.space.sm) / 2 : listW;
  return (
    <View>
      {appId ? <Learns appId={appId} name={name} /> : null}
      {appId && waiting ? (
        <View style={[styles.waiting, { backgroundColor: t.colors.surfaceContainer, borderRadius: t.radius.md, padding: t.space.md, marginBottom: t.space.md }]}>
          <Text color="onSurfaceVariant">{S.historyUpdateWaiting}</Text>
          {waiting.reason ? (
            <Text variant="small" color="onSurfaceVariant" style={{ marginTop: t.space.xs }} selectable numberOfLines={6}>
              {S.historyUpdateWhy(waiting.reason)}
            </Text>
          ) : null}
          <Button
            title={trying ? S.historyUpdateTrying : S.historyUpdateTry}
            variant="text"
            disabled={trying}
            onPress={() => onTry(appId)}
          />
        </View>
      ) : null}
      {hist && hist.length === 0 ? <Text color="onSurfaceVariant" style={styles.empty}>{S.historyEmpty}</Text> : null}
      <View style={grid ? { flexDirection: 'row', flexWrap: 'wrap', columnGap: t.space.sm } : undefined} onLayout={(e) => onListTop(e.nativeEvent.layout.y)}>
      {list.map((it, i) => (
        <View
          key={it.commit}
          style={grid ? { width: cardW } : undefined}
          onLayout={i === firstNight || (seeCommit && (it.commit.startsWith(seeCommit) || seeCommit.startsWith(it.commit))) ? (e) => onFound(e.nativeEvent.layout.y) : undefined}
        >
          {i === firstNight ? (
            <Text variant="label" style={{ color: t.colors.primary, marginBottom: t.space.sm }}>
              {S.historyLastNight}
            </Text>
          ) : null}
          <ChangeCard
            appId={appId as string}
            item={it}
            prev={list[i + 1] ?? null}
            now={i === nowAt}
            onGoBack={i > 0 && i !== nowAt ? () => goBack(it.commit, it.time) : undefined}
            onRemove={i < list.length - 1 && removable(it.message) ? () => remove(it) : undefined}
            width={cardW}
            pictures={ui.changes.pictures}
          />
        </View>
      ))}
      </View>
    </View>
  );
}
