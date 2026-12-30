// Conversations, what was made lately, and what was removed and can come back.
import React from 'react';
import { Image, PixelRatio, Pressable, View } from 'react-native';
import { Button, Text, Wave, useTheme } from '@hatch/kit';
import * as engine from '../../engine/client';
import { S } from '../../strings';
import HatchRuntime from '../../../../modules/hatch-runtime';
import { conversationSub } from '../conversations';
import { clock } from './clock';
import { styles } from './styles';

function RecentAppIcon({ app }: { app: engine.RecentItem }) {
  const [uri, setUri] = React.useState<string | null>(null);
  const size = PixelRatio.getPixelSizeForLayoutSize(40);
  React.useEffect(() => {
    let mounted = true;
    HatchRuntime.appIconAsync(app.appId, size).then(
      (next) => { if (mounted) setUri(next); },
      () => { if (mounted) setUri(null); }
    );
    return () => { mounted = false; };
  }, [app, size]);
  return uri ? <Image source={{ uri }} style={styles.recentIcon} /> : <View style={styles.recentIcon} />;
}

export function Recent({ name, convs, recent, removed, appList, older, onOlder, onForget, open, close }: {
  name: string;
  convs: engine.ConversationItem[] | null;
  recent: engine.RecentItem[] | null;
  removed: engine.RemovedItem[];
  /** One app's own conversations, instead of everybody's. */
  appList: boolean;
  older: boolean;
  onOlder(): void;
  onForget(): void;
  open(c: engine.ConversationItem): void;
  close(): void;
}) {
  const t = useTheme();
  const hasConvs = !!convs && convs.length > 0;
  const now = Date.now();
  const made =
    recent && recent.length === 0 ? (
      hasConvs || removed.length ? null : <Text color="onSurfaceVariant" style={styles.empty}>{S.sheetRecentEmpty}</Text>
    ) : (
      (recent ?? []).map((a) => {
        return (
          <Pressable
            key={a.appId}
            accessibilityRole="button"
            android_ripple={{ color: t.colors.surfaceContainerHighest }}
            onPress={() => {
              close();
              HatchRuntime.openApp(a.appId, a.name, a.color);
            }}
            style={[styles.row, { paddingVertical: t.space.sm, gap: t.space.md }]}
          >
            <RecentAppIcon app={a} />
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1}>{a.name}</Text>
              {a.time ? (
                <Text variant="small" color="onSurfaceVariant" numberOfLines={1}>
                  {clock(a.time)}
                </Text>
              ) : null}
            </View>
          </Pressable>
        );
      })
    );
  return (
    <View>
      {/* Conversations of the last week (hatchd drops older ones): title, then app and when. */}
      {(convs ?? []).map((c) => (
        <Pressable
          key={c.id}
          accessibilityRole="button"
          android_ripple={{ color: t.colors.surfaceContainerHighest }}
          onPress={() => open(c)}
          style={[styles.row, { paddingVertical: t.space.sm, gap: t.space.md, minHeight: 56 }]}
        >
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1}>{c.title || c.name}</Text>
            <Text variant="small" color="onSurfaceVariant" numberOfLines={1}>
              {conversationSub(c, now)}
            </Text>
          </View>
          {c.running ? (
            <View accessible accessibilityLabel={S.sheetRunning}>
              <Wave width={28} height={14} amplitude={2} />
            </View>
          ) : null}
        </Pressable>
      ))}
      {appList && !hasConvs && convs ? <Text color="onSurfaceVariant" style={styles.empty}>{S.sheetNoConversations}</Text> : null}
      {!appList && convs && !older ? (
        <View style={{ alignItems: 'flex-start' }}>
          <Button title={S.sheetOlder} variant="text" onPress={onOlder} />
        </View>
      ) : null}
      {/* Forget everything lives with the conversations it forgets: last, quiet, behind a question. */}
      {appList && convs ? (
        <View style={{ marginTop: t.space.lg, alignItems: 'flex-start' }}>
          <Button title={S.sheetForgetRow(name)} variant="text" onPress={onForget} />
        </View>
      ) : null}
      {!appList && hasConvs && recent && recent.length ? (
        <Text variant="label" color="onSurfaceVariant" style={{ marginTop: t.space.lg, marginBottom: t.space.xs }}>
          {S.sheetRecent}
        </Text>
      ) : null}
      {appList ? null : made}
      {!appList && removed.length ? (
        <>
          <Text variant="label" color="onSurfaceVariant" style={{ marginTop: t.space.lg, marginBottom: t.space.xs }}>
            {S.sheetRemoved}
          </Text>
          {removed.map((a) => (
            <Pressable
              key={`removed-${a.appId}`}
              accessibilityRole="button"
              android_ripple={{ color: t.colors.surfaceContainerHighest }}
              onPress={() => {
                close();
                // Going back to just before the removal brings the app, its chat and its saved things back.
                engine.restoreTo(a.appId, `${a.commit}^`, { from: null, doneText: S.broughtBack(a.name) });
              }}
              style={[styles.row, { paddingVertical: t.space.sm, gap: t.space.md, minHeight: 48 }]}
            >
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1}>{S.bringBack(a.name)}</Text>
                <Text variant="small" color="onSurfaceVariant" numberOfLines={1}>
                  {clock(a.time)}
                </Text>
              </View>
            </Pressable>
          ))}
        </>
      ) : null}
    </View>
  );
}
