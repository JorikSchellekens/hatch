// The widget picker (home.widgets.*): every widget on the phone, grouped by
// app, with a live preview on Android 12+ (or the preview image), and a search
// field. Tapping one asks Android to bind it, runs its setup screen if it has
// one, then places it on the current page.
import React from 'react';
import { Image, Modal, Pressable, SectionList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import hatch, { type WidgetProvider } from 'hatch';
import { IconButton, Text, TextField, WidgetPreview, useTheme } from '@hatch/kit';

const L = hatch.launcher;

const T = {
  title: 'Widgets', // home.widgets.title
  search: 'Search widgets', // home.widgets.search
  close: 'Close', // safe.menu.close
};

export function WidgetPicker({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (provider: string, user: number) => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [all, setAll] = React.useState<WidgetProvider[] | null>(null);
  const [q, setQ] = React.useState('');

  React.useEffect(() => {
    if (!open) return;
    let live = true;
    L.widgets.providers().then(
      (p) => live && setAll(p),
      () => live && setAll([])
    );
    return () => {
      live = false;
    };
  }, [open]);

  const sections = React.useMemo(() => {
    const needle = q.trim().toLocaleLowerCase();
    const by = new Map<string, WidgetProvider[]>();
    for (const p of all ?? []) {
      if (needle && !`${p.appLabel} ${p.label}`.toLocaleLowerCase().includes(needle)) continue;
      const k = p.appLabel || p.package;
      if (!by.has(k)) by.set(k, []);
      by.get(k)!.push(p);
    }
    return [...by.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([title, data]) => ({ title, data }));
  }, [all, q]);

  return (
    <Modal visible={open} animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={[styles.fill, { backgroundColor: t.colors.surface, paddingTop: insets.top }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: t.space.sm, paddingVertical: t.space.sm }}>
          <IconButton icon="close" onPress={onClose} accessibilityLabel={T.close} />
          <Text variant="title">{T.title}</Text>
        </View>
        <View style={{ paddingHorizontal: t.space.lg, paddingBottom: t.space.sm }}>
          <TextField label={T.search} value={q} onChangeText={setQ} />
        </View>
        <SectionList
          sections={sections}
          keyExtractor={(p) => `${p.provider}#${p.user}`}
          stickySectionHeadersEnabled={false}
          contentContainerStyle={{ paddingBottom: insets.bottom + t.space.xl }}
          renderSectionHeader={({ section }) => (
            <Text variant="label" color="primary" style={{ paddingHorizontal: t.space.lg, paddingTop: t.space.lg, paddingBottom: t.space.xs }}>
              {section.title}
            </Text>
          )}
          renderItem={({ item }) => <Row p={item} onPress={() => onPick(item.provider, item.user)} />}
        />
      </View>
    </Modal>
  );
}

function Row({ p, onPress }: { p: WidgetProvider; onPress: () => void }) {
  const t = useTheme();
  const [img, setImg] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (p.hasPreviewLayout) return;
    let live = true;
    L.widgets.preview(p.provider, p.user, 480).then((u) => live && setImg(u), () => {});
    return () => {
      live = false;
    };
  }, [p.provider, p.user, p.hasPreviewLayout]);
  const w = Math.min(320, Math.max(120, p.minWidth || 160));
  const h = Math.min(200, Math.max(60, p.minHeight || 80));
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={p.label}
      style={({ pressed }) => ({ marginHorizontal: t.space.lg, marginVertical: t.space.xs, padding: t.space.md, borderRadius: t.radius.md, backgroundColor: pressed ? t.colors.surfaceContainerHighest : t.colors.surfaceContainer })}
    >
      <View pointerEvents="none" style={{ alignItems: 'center', justifyContent: 'center', minHeight: 60 }}>
        {p.hasPreviewLayout ? (
          <WidgetPreview provider={p.provider} user={p.user} style={{ width: w, height: h }} />
        ) : img ? (
          <Image source={{ uri: img }} style={{ width: w, height: h }} resizeMode="contain" />
        ) : null}
      </View>
      <Text style={{ marginTop: t.space.sm }}>{p.label}</Text>
      {p.description ? (
        <Text variant="small" color="onSurfaceVariant" numberOfLines={2}>
          {p.description}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
