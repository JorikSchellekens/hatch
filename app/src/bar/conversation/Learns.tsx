import React from 'react';
import { View } from 'react-native';
import { Button, Divider, Switch, Text, useTheme } from '@hatch/kit';
import * as engine from '../../engine/client';
import { S } from '../../strings';
import { clearUsage, setRecording } from '../../runtime/usage';
import { styles } from './styles';

/**
 * What Hatch learns from this app (SPEC 4.4): the per-app switch, what is kept
 * (the same digest an improve prompt would carry) and Clear.
 */
export function Learns({ appId, name }: { appId: string; name: string }) {
  const t = useTheme();
  const [data, setData] = React.useState<engine.Learns | null>(null);
  const [cleared, setCleared] = React.useState(false);
  React.useEffect(() => {
    engine.learns(appId).then((r) => r && setData(r));
  }, [appId]);
  const enabled = data?.enabled ?? true;
  return (
    <View style={{ marginTop: t.space.sm, marginBottom: t.space.lg, padding: t.space.md, gap: t.space.sm, borderRadius: t.radius.md, backgroundColor: t.colors.surfaceContainerHighest }}>
      <View style={[styles.row, { gap: t.space.md }]}>
        <View style={{ flex: 1 }}>
          <Text>{S.learnsImprove}</Text>
          <Text variant="small" color="onSurfaceVariant">{S.learnsImproveBody(name)}</Text>
        </View>
        <Switch
          value={enabled}
          onValueChange={(v) => {
            setData((d) => ({ lines: d?.lines ?? [], enabled: v }));
            setRecording(appId, v);
            engine.improveSet(appId, v).then((r) => r && setData(r));
          }}
        />
      </View>
      <Divider />
      <Text variant="label">{S.learnsTitle}</Text>
      <Text variant="small" color="onSurfaceVariant">{S.learnsBody}</Text>
      {data && data.lines.length ? (
        data.lines.map((l, i) => (
          <Text key={i} variant="small">
            {l}
          </Text>
        ))
      ) : data ? (
        <Text variant="small" color="onSurfaceVariant">{cleared ? S.learnsCleared : S.learnsEmpty(name)}</Text>
      ) : null}
      {data && data.lines.length ? (
        <View style={{ alignSelf: 'flex-start' }}>
          <Button
            title={S.learnsClear}
            variant="text"
            onPress={() => {
              clearUsage(appId);
              setCleared(true);
              engine.learnsClear(appId).then((r) => r && setData(r));
            }}
          />
        </View>
      ) : null}
    </View>
  );
}
