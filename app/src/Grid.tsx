// A1 launcher-in-an-app: a simple grid of mini-apps. Replaced by the `home`
// mini-app in A4.
import React from 'react';
import { AppState, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Card, Text, tokens, toneOf, useTheme } from '@hatch/kit';
import HatchRuntime from '../../modules/hatch-runtime';
import { S } from './strings';

type Tile = { id: string; name: string; color: string; ready: boolean };

async function loadTiles(): Promise<Tile[]> {
  await HatchRuntime.installDefaults();
  const apps = await HatchRuntime.listApps();
  return apps.map((a) => {
    let m: { name?: string; color?: string } = {};
    try {
      m = a.manifest ? JSON.parse(a.manifest) : {};
    } catch {}
    return { id: a.id, name: m.name ?? a.id, color: m.color ?? tokens.seed, ready: a.hasBundle };
  });
}

function AppTile({ tile }: { tile: Tile }) {
  const t = useTheme();
  const bg = toneOf(tile.color, t.dark ? tokens.icon.darkBgTone : tokens.icon.lightBgTone);
  const fg = toneOf(tile.color, t.dark ? tokens.icon.darkFgTone : tokens.icon.lightFgTone);
  const size = tokens.home.iconSize;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tile.name}
      onPress={() => HatchRuntime.openApp(tile.id, tile.name, tile.color)}
      style={({ pressed }) => [styles.tile, { transform: [{ scale: pressed ? 0.96 : 1 }], opacity: tile.ready ? 1 : 0.5 }]}
    >
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: fg, fontSize: size * tokens.icon.letterScale * 1.4, fontWeight: tokens.icon.letterWeight }}>
          {tile.name.trim().charAt(0).toUpperCase()}
        </Text>
      </View>
      <Text variant="small" numberOfLines={1} style={{ marginTop: tokens.home.labelGap, textAlign: 'center' }}>
        {tile.name}
      </Text>
    </Pressable>
  );
}

export default function Grid() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [access, setAccess] = React.useState(HatchRuntime.hasAllFilesAccess());
  const [tiles, setTiles] = React.useState<Tile[] | null>(null);

  const refresh = React.useCallback(async () => {
    const ok = HatchRuntime.hasAllFilesAccess();
    setAccess(ok);
    if (ok) setTiles(await loadTiles());
  }, []);

  React.useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && refresh());
    return () => sub.remove();
  }, [refresh]);

  return (
    <View style={[styles.fill, { backgroundColor: t.colors.surface, paddingTop: insets.top + t.space.xl }]}>
      <View style={{ paddingHorizontal: t.space.lg, gap: t.space.xs, marginBottom: t.space.xl }}>
        <Text variant="headline">{S.homeTitle}</Text>
        <Text color="onSurfaceVariant">{S.homeBody}</Text>
      </View>
      {!access ? (
        <Card style={{ marginHorizontal: t.space.lg }}>
          <Text variant="title">{S.filesTitle}</Text>
          <Text color="onSurfaceVariant">{S.filesBody}</Text>
          <Button title={S.filesButton} onPress={() => HatchRuntime.requestAllFilesAccess()} style={{ alignSelf: 'flex-start', marginTop: t.space.sm }} />
        </Card>
      ) : (
        <FlatList
          data={tiles ?? []}
          keyExtractor={(x) => x.id}
          numColumns={tokens.home.columns}
          renderItem={({ item }) => <AppTile tile={item} />}
          contentContainerStyle={{ paddingHorizontal: t.space.sm, paddingBottom: insets.bottom + t.space.xl, rowGap: t.space.lg }}
          ListEmptyComponent={tiles ? <Text color="onSurfaceVariant" style={{ padding: t.space.lg }}>{S.emptyApps}</Text> : undefined}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  tile: { flex: 1 / tokens.home.columns, alignItems: 'center', paddingHorizontal: tokens.home.cellPaddingX },
});
