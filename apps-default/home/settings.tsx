// Home settings (long-press empty space, Home settings): grid, icons,
// notification dots, hidden apps, and making Hatch the home app.
import React from 'react';
import { AppState, Modal, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import hatch, { type InstalledApp } from 'hatch';
import { Button, Chip, IconButton, ListItem, Section, SegmentedButtons, Switch, Text, useTheme } from '@hatch/kit';
import type { Layout } from './layout';

const L = hatch.launcher;

const T = {
  title: 'Home screen', // settings.home
  grid: 'Grid', // settings.home.grid
  dots: 'Notification dots', // settings.home.dots
  hidden: 'Hidden apps', // settings.home.hidden
  hiddenEmpty: 'No hidden apps.', // settings.home.hiddenEmpty
  close: 'Close', // safe.menu.close
  makeDefault: 'Use Hatch as your home screen', // PLACEHOLDER
  makeDefaultBody: 'Then Home always comes back here.', // PLACEHOLDER
  dotsBody: 'Shows a dot on apps with something new.', // PLACEHOLDER
  dotsRestricted: 'If Android says it is restricted: open App info, tap the three dots at the top, then "Allow restricted settings". Then turn it on here again.', // PLACEHOLDER
  openAppInfo: 'Open App info', // PLACEHOLDER
  labels: 'Names under icons', // PLACEHOLDER
  themed: 'Themed icons', // PLACEHOLDER
  shape: 'Icon shape', // PLACEHOLDER
  pack: 'Icon pack', // PLACEHOLDER
  packNone: 'None', // PLACEHOLDER
  addNew: 'Add new apps to home screen', // PLACEHOLDER
  glance: 'Date and alarm at the top', // PLACEHOLDER
  lock: 'Double tap to lock', // PLACEHOLDER
  lockBody: 'Turn on Hatch in Accessibility. Hatch only uses it to lock the screen.', // PLACEHOLDER
  show: 'Show', // PLACEHOLDER
};

const SHAPES: { key: string; label: string }[] = [
  { key: 'system', label: 'Phone default' }, // PLACEHOLDER
  { key: 'circle', label: 'Circle' }, // PLACEHOLDER
  { key: 'squircle', label: 'Squircle' }, // PLACEHOLDER
  { key: 'rounded', label: 'Rounded square' }, // PLACEHOLDER
  { key: 'teardrop', label: 'Teardrop' }, // PLACEHOLDER
];

export function HomeSettings({ open, onClose, layout, setLayout, apps }: { open: boolean; onClose: () => void; layout: Layout; setLayout: (fn: (l: Layout) => Layout) => void; apps: InstalledApp[] }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [isHome, setIsHome] = React.useState(() => L.system.isDefaultHome());
  const [dots, setDots] = React.useState(() => L.notifications.hasAccess());
  const [lock, setLock] = React.useState(() => L.system.hasAccessibility());
  const [packs, setPacks] = React.useState<{ package: string; label: string }[]>([]);
  const [askedDots, setAskedDots] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    L.iconPacks.list().then(setPacks, () => {});
    // Back from a Settings screen: read the switches again.
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      setIsHome(L.system.isDefaultHome());
      setDots(L.notifications.hasAccess());
      setLock(L.system.hasAccessibility());
    });
    return () => sub.remove();
  }, [open]);

  const grid = (patch: Partial<Layout['grid']>) => setLayout((l) => ({ ...l, grid: { ...l.grid, ...patch } }));
  const hidden = layout.hidden.map((k) => apps.find((a) => a.key === k)).filter((a): a is InstalledApp => !!a);

  return (
    <Modal visible={open} animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, backgroundColor: t.colors.surface, paddingTop: insets.top }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: t.space.sm, paddingVertical: t.space.sm }}>
          <IconButton icon="close" onPress={onClose} accessibilityLabel={T.close} />
          <Text variant="title">{T.title}</Text>
        </View>
        <ScrollView contentContainerStyle={{ paddingHorizontal: t.space.lg, paddingBottom: insets.bottom + t.space.xxl, gap: t.space.xl }}>
          {!isHome ? (
            <Section>
              <Text variant="title">{T.makeDefault}</Text>
              <Text color="onSurfaceVariant">{T.makeDefaultBody}</Text>
              <Button title={T.makeDefault} onPress={() => L.system.openHomePicker()} style={{ alignSelf: 'flex-start', marginTop: t.space.sm }} />
            </Section>
          ) : null}

          <Section title={T.grid}>
            <SegmentedButtons
              value={String(layout.grid.columns) as '4' | '5'}
              onValueChange={(v) => grid({ columns: Number(v), rows: Number(v) + 1 })}
              options={[
                { value: '4', label: '4 x 5' },
                { value: '5', label: '5 x 6' },
              ]}
            />
            <ListItem title={T.labels} trailing={<Switch value={layout.grid.labels} onValueChange={(v) => grid({ labels: v })} />} />
            <ListItem title={T.glance} trailing={<Switch value={layout.glance} onValueChange={(v) => setLayout((l) => ({ ...l, glance: v }))} />} />
            <ListItem title={T.addNew} trailing={<Switch value={layout.addNewApps} onValueChange={(v) => setLayout((l) => ({ ...l, addNewApps: v }))} />} />
          </Section>

          <Section title={T.shape}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
              {SHAPES.map((s) => (
                <Chip key={s.key} label={s.label} selected={layout.grid.shape === s.key} onPress={() => grid({ shape: s.key })} />
              ))}
            </View>
            <ListItem title={T.themed} trailing={<Switch value={layout.grid.themedIcons} onValueChange={(v) => grid({ themedIcons: v })} />} />
            {packs.length ? (
              <>
                <Text variant="label" color="onSurfaceVariant" style={{ marginTop: t.space.sm }}>
                  {T.pack}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
                  <Chip label={T.packNone} selected={!layout.grid.iconPack} onPress={() => grid({ iconPack: null })} />
                  {packs.map((p) => (
                    <Chip key={p.package} label={p.label} selected={layout.grid.iconPack === p.package} onPress={() => grid({ iconPack: p.package })} />
                  ))}
                </View>
              </>
            ) : null}
          </Section>

          <Section title={T.dots}>
            <ListItem
              title={T.dots}
              supporting={T.dotsBody}
              trailing={
                <Switch
                  value={dots}
                  onValueChange={() => {
                    setAskedDots(true);
                    L.notifications.openAccess();
                  }}
                />
              }
            />
            {askedDots && !dots ? (
              <View style={{ gap: t.space.sm }}>
                <Text color="onSurfaceVariant">{T.dotsRestricted}</Text>
                <Button title={T.openAppInfo} variant="tonal" onPress={() => L.notifications.openHatchAppInfo()} style={{ alignSelf: 'flex-start' }} />
              </View>
            ) : null}
            <ListItem title={T.lock} supporting={T.lockBody} trailing={<Switch value={lock} onValueChange={() => L.system.openAccessibilitySettings()} />} />
          </Section>

          <Section title={T.hidden}>
            {hidden.length === 0 ? <Text color="onSurfaceVariant">{T.hiddenEmpty}</Text> : null}
            {hidden.map((a) => (
              <ListItem
                key={a.key}
                title={a.label}
                trailing={<Button title={T.show} variant="text" onPress={() => setLayout((l) => ({ ...l, hidden: l.hidden.filter((k) => k !== a.key) }))} />}
              />
            ))}
          </Section>
        </ScrollView>
      </View>
    </Modal>
  );
}
