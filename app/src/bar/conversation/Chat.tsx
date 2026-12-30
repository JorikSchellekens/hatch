// A conversation: its turns on a rail, the running one live.
import React from 'react';
import { View } from 'react-native';
import { Divider, Text, useTheme } from '@hatch/kit';
import * as engine from '../../engine/client';
import { S } from '../../strings';
import { failLine } from '../conversations';
import { currentRow } from '../historyFocus';
import { clock } from './clock';
import { styles } from './styles';
import { Turn } from './Turn';

export function Chat({ appId, chat, live, wentBackTo, goBack, seeChange, sendReply }: {
  appId: string | null;
  chat: engine.ChatItem[] | null;
  live: engine.Turn | null;
  /** The commit just gone back to: later turns dim. */
  wentBackTo: string | null;
  goBack(commit: string, time: number): void;
  seeChange(commit: string): void;
  sendReply(words: string): void;
}) {
  const t = useTheme();
  const items = chat ?? [];
  const liveInLog = live ? items.some((x) => x.kind === 'turn' && x.requestId === live.requestId) : false;
  const turns = items.filter((x) => x.kind === 'turn');
  const changes = items.filter((x) => x.kind === 'restore' || (x.kind === 'turn' && x.commit)).reverse();
  const nowItem = changes[currentRow(changes.map((x) => (x.kind === 'restore' ? { commit: x.commit, to: x.to } : { commit: x.kind === 'turn' ? x.commit ?? null : null, to: null })))];
  const backIdx = wentBackTo ? items.findIndex((x) => x.kind === 'turn' && x.commit === wentBackTo) : -1;
  return (
    <View>
      {/* The timeline rail. */}
      {items.length || live ? <View style={[styles.rail, { backgroundColor: t.colors.outlineVariant }]} /> : null}
      {items.length === 0 && !live ? <Text color="onSurfaceVariant" style={styles.empty}>{S.sheetEmpty}</Text> : null}
      {items.map((it, i) => {
        if (it.kind === 'newConversation') return <Divider key={`n${i}`} style={{ marginVertical: t.space.md }} />;
        if (it.kind === 'restore') {
          return (
            <Text key={`r${i}`} variant="label" color="onSurfaceVariant" style={{ marginVertical: t.space.sm }}>
              {S.sheetWentBack(clock(it.t))}
            </Text>
          );
        }
        const isLive = live && it.requestId === live.requestId;
        const failed = isLive ? null : failLine(it);
        return (
          <Turn
            key={it.requestId ?? `t${i}`}
            appId={appId}
            commit={it.commit ?? null}
            now={!live && it === nowItem}
            dim={backIdx >= 0 && i > backIdx}
            time={it.t}
            prompt={it.prompt}
            steps={isLive ? live.steps : it.steps}
            answer={isLive ? live.answer : it.answer}
            failed={failed}
            detail={!isLive && it.status === 'error' ? it.error ?? null : null}
            // Try again on the newest turn only: the same words, in this same conversation.
            onRetry={failed && it === turns[turns.length - 1] && !live ? () => sendReply(it.prompt) : undefined}
            running={!!isLive}
            onStop={isLive ? () => engine.cancel(live.requestId) : undefined}
            asking={isLive ? live : undefined}
            onGoBack={it.commit && it !== nowItem ? () => goBack(it.commit as string, it.t) : undefined}
            onSee={it.commit ? () => seeChange(it.commit as string) : undefined}
          />
        );
      })}
      {live && !liveInLog ? (
        <Turn appId={appId} commit={null} time={live.t} prompt={live.text} steps={live.steps} answer={live.answer} running onStop={() => engine.cancel(live.requestId)} asking={live} />
      ) : null}
    </View>
  );
}
