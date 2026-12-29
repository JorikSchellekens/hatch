// Home settings (long-press empty space, Home settings): grid, icons,
// notification dots, hidden apps, sharing your home screen, and making Hatch
// the home app.
import React from 'react';
import { AppState, Modal, ScrollView, Share, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import hatch, { type InstalledApp } from 'hatch';
import { Button, Chip, BackupSection, ConnectionSection, DevicesSection, IconButton, List, ListItem, Section, SegmentedButtons, Switch, Text, useTheme } from '@hatch/kit';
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
  developer: 'Developer', // settings.developer
  engine: 'How Hatch runs', // settings.developer.engine
  engineV2: 'By itself', // settings.developer.engine.v2
  engineTermux: 'With Termux', // settings.developer.engine.termux
  engineFellBack: 'With Termux (Hatch could not run by itself on this phone)', // settings.developer.engine.fellBack
  fallbackTitle: "Hatch can't run by itself here yet", // settings.developer.fallback.title
  fallbackBody: 'It uses Termux instead, and tries again after an update or a restart of the phone. When that works, you sign in to Claude once more. Your apps and their data stay.', // settings.developer.fallback.body
  fallbackSend: 'Share the reason', // settings.developer.fallback.send
  claude: (v: string) => `Claude Code ${v}`, // settings.developer.claude
  licences: 'Open source licences', // settings.licences
  licencesBody: 'The open source parts of Hatch', // settings.licences.body
  source: (s: string) => `Source: ${s}`, // settings.licences.source
  improve: 'Improve my apps overnight', // settings.improve
  improveBody: 'While your phone charges at night, Hatch makes one small change to an app you use a lot. You can undo it in the morning.', // settings.improve.body
  automations: 'Automations', // settings.automations
  automationsCount: (on: number, all: number) => (all ? `${on} of ${all} on` : 'None yet'), // settings.automations.count
  automationsBody: 'See and switch them in the Automations app. To add one, say it in the Hatch bar.', // settings.automations.body
  share: 'Share your home screen', // settings.home.share
  shareBody: "Sends how your home screen looks and works, the bar's look, and where your apps sit. They choose whether to try it.", // settings.home.share.body
  shareLink: 'Share', // home.menu.share
  shareFile: 'Share as file', // home.menu.shareFile
  bubble: 'Hatch bubble', // settings.bubble
  bubbleBody: "A small bubble over your Android apps. Tap it to change the app you're in.", // settings.bubble.body
  bubbleExplainTitle: 'The Hatch bubble', // settings.bubble.explain.title
  bubbleExplain:
    "Hatch shows a small bubble over the Android app you're using. Tap it and say what should change. Hold it to hide it on that app. It never shows on your lock screen, during calls, over full-screen video, or on apps Hatch won't change, like banking apps.", // settings.bubble.explain.body
  bubbleAsks:
    "Android asks you for two things first, in its Settings: Display over other apps, so the bubble can show, and Usage access, so Hatch knows which app you're in. Hatch only learns which app is open, never what is on the screen.", // settings.bubble.explain.asks
  bubbleOk: 'Turn it on', // settings.bubble.explain.ok
  notNow: 'Not now', // common.notNow
  bubbleOverlay: 'Allow Display over other apps', // settings.bubble.overlay
  bubbleOverlayBody: 'So the bubble can show over your apps. Find Hatch and turn it on.', // settings.bubble.overlay.body
  bubbleUsage: 'Allow Usage access', // settings.bubble.usage
  bubbleUsageBody: "So Hatch knows which app you're in. Find Hatch and turn it on.", // settings.bubble.usage.body
  bubbleHidden: (n: number) => `Hidden on ${n} ${n === 1 ? 'app' : 'apps'}. Tap to show it on every app again.`, // settings.bubble.hidden
  assistant: 'Use Hatch as your assistant', // settings.assistant
  assistantBody: "Choose Hatch under Digital assistant app. Your phone's assistant gesture then opens the Hatch bar for the app you have open.", // settings.assistant.body
  setup: 'What Hatch may do', // setup.title
  setupBody: 'Notifications, updates, the rescue button and more', // setup.line
};

type Automation = { id: string; name: string; on: boolean; when: string };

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
  const [engine, setEngine] = React.useState(() => L.engine.info());
  const [licences, setLicences] = React.useState(false);
  const [overnight, setOvernight] = React.useState<boolean | null>(null);
  const [autos, setAutos] = React.useState<Automation[] | null>(null);
  // Every app, copies and the originals behind them included (apps.list({ all: true })).
  const [copies, setCopies] = React.useState<InstalledApp[]>([]);
  const [bubble, setBubble] = React.useState(() => L.bubble.status());
  const [explaining, setExplaining] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    L.iconPacks.list().then(setPacks, () => {});
    L.miniApps.improveOvernight().then(setOvernight, () => {});
    L.miniApps.automations().then(setAutos, () => {});
    L.apps.list({ all: true }).then((all) => setCopies(all.filter((a) => a.copyOf && !a.work)), () => {});
    // Back from a Settings screen: read the switches again.
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      setIsHome(L.system.isDefaultHome());
      setDots(L.notifications.hasAccess());
      setLock(L.system.hasAccessibility());
      setEngine(L.engine.info());
      setBubble(L.bubble.status());
    });
    setEngine(L.engine.info());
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

          <Section>
            <List>
            <ListItem
              title={T.bubble}
              lines={8}
              supporting={T.bubbleBody}
              trailing={
                <Switch
                  value={bubble.on || explaining}
                  onValueChange={(v) => {
                    if (v && !bubble.explained) return setExplaining(true);
                    setExplaining(false);
                    setBubble(L.bubble.setOn(v));
                  }}
                />
              }
            />
            {explaining ? (
              // Once, before it is on: what it does and what Android asks for (nothing is on quietly).
              <View style={{ gap: t.space.sm, padding: t.space.lg, paddingTop: 0 }}>
                <Text variant="title">{T.bubbleExplainTitle}</Text>
                <Text color="onSurfaceVariant">{T.bubbleExplain}</Text>
                <Text color="onSurfaceVariant">{T.bubbleAsks}</Text>
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: t.space.sm }}>
                  <Button title={T.notNow} variant="text" onPress={() => setExplaining(false)} />
                  <Button
                    title={T.bubbleOk}
                    onPress={() => {
                      setExplaining(false);
                      setBubble(L.bubble.setOn(true));
                    }}
                  />
                </View>
              </View>
            ) : null}
            {bubble.on && !bubble.canDraw ? <ListItem title={T.bubbleOverlay} lines={8} supporting={T.bubbleOverlayBody} onPress={() => L.bubble.overlaySettings()} /> : null}
            {bubble.on && !bubble.usage ? <ListItem title={T.bubbleUsage} lines={8} supporting={T.bubbleUsageBody} onPress={() => L.bubble.usageSettings()} /> : null}
            {bubble.on && bubble.hidden.length ? (
              <ListItem
                title={T.bubbleHidden(bubble.hidden.length)}
                onPress={() => {
                  L.bubble.showEverywhere();
                  setBubble(L.bubble.status());
                }}
              />
            ) : null}
            <ListItem title={T.assistant} lines={8} supporting={T.assistantBody} onPress={() => L.system.openSettings('android.settings.MANAGE_DEFAULT_APPS_SETTINGS')} />
            </List>
          </Section>

          {copies.length ? (
            <Section>
              <Text variant="title">App copies</Text>{/* settings.copies */}
              <List>
              {copies.map((c) => (
                <ListItem
                  key={c.key}
                  title={apps.find((a) => a.package === c.copyOf)?.label ?? c.label}
                  supporting={c.active === false
                    ? 'Not in use. Tap to remove it.' // settings.copies.inactive
                    : 'Your copy is in use. Tap to go back to the original.'} // settings.copies.active
                  onPress={() => {
                    const done = () => L.apps.uninstall(c.package, c.user);
                    if (c.active === false) done();
                    else L.appCopies.revert(c.copyOf!).then(done, () => {});
                    setCopies((list) => list.filter((x) => x.key !== c.key));
                  }}
                />
              ))}
              </List>
            </Section>
          ) : null}

          {overnight !== null ? (
            <Section>
              <List>
              <ListItem
                title={T.improve}
                lines={8}
                supporting={T.improveBody}
                trailing={
                  <Switch
                    value={overnight}
                    onValueChange={(v) => {
                      setOvernight(v);
                      L.miniApps.setImproveOvernight(v).then(setOvernight, () => {});
                    }}
                  />
                }
              />
              </List>
            </Section>
          ) : null}

          {autos !== null ? (
            <Section>
              <List>
              <ListItem
                title={T.automations}
                lines={8}
                supporting={`${T.automationsCount(autos.filter((a) => a.on).length, autos.length)}. ${T.automationsBody}`}
                icon="lightning-bolt-outline"
                onPress={() => {
                  onClose();
                  hatch.app.openApp('automations');
                }}
              />
              </List>
            </Section>
          ) : null}

          <DevicesSection />

          <ConnectionSection />

          <BackupSection />

          <Section title={T.grid}>
            <SegmentedButtons
              value={String(layout.grid.columns) as '4' | '5'}
              onValueChange={(v) => grid({ columns: Number(v), rows: Number(v) + 1 })}
              options={[
                { value: '4', label: '4 x 5' },
                { value: '5', label: '5 x 6' },
              ]}
            />
            <List>
            <ListItem title={T.labels} trailing={<Switch value={layout.grid.labels} onValueChange={(v) => grid({ labels: v })} />} />
            <ListItem title={T.glance} trailing={<Switch value={layout.glance} onValueChange={(v) => setLayout((l) => ({ ...l, glance: v }))} />} />
            <ListItem title={T.addNew} trailing={<Switch value={layout.addNewApps} onValueChange={(v) => setLayout((l) => ({ ...l, addNewApps: v }))} />} />
            </List>
          </Section>

          <Section title={T.shape}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
              {SHAPES.map((s) => (
                <Chip key={s.key} label={s.label} selected={layout.grid.shape === s.key} onPress={() => grid({ shape: s.key })} />
              ))}
            </View>
            <List>
            <ListItem title={T.themed} trailing={<Switch value={layout.grid.themedIcons} onValueChange={(v) => grid({ themedIcons: v })} />} />
            </List>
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
            <List>
            <ListItem
              title={T.dots}
              lines={8}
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
              <View style={{ gap: t.space.sm, padding: t.space.lg, paddingTop: 0 }}>
                <Text color="onSurfaceVariant">{T.dotsRestricted}</Text>
                <Button title={T.openAppInfo} variant="tonal" onPress={() => L.notifications.openHatchAppInfo()} style={{ alignSelf: 'flex-start' }} />
              </View>
            ) : null}
            <ListItem title={T.lock} lines={8} supporting={lock ? undefined : T.lockBody} trailing={<Switch value={lock} onValueChange={() => L.system.openAccessibilitySettings()} />} />
            </List>
          </Section>

          <Section title={T.hidden}>
            {hidden.length === 0 ? <Text color="onSurfaceVariant">{T.hiddenEmpty}</Text> : null}
            {hidden.length ? <List>
            {hidden.map((a) => (
              <ListItem
                key={a.key}
                title={a.label}
                trailing={<Button title={T.show} variant="text" onPress={() => setLayout((l) => ({ ...l, hidden: l.hidden.filter((k) => k !== a.key) }))} />}
              />
            ))}
            </List> : null}
          </Section>

          {/* Home is shared like any app (SPEC 6.5): the other phone asks before using it. */}
          <Section title={T.share}>
            <Text color="onSurfaceVariant">{T.shareBody}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm, marginTop: t.space.sm }}>
              <Button title={T.shareLink} variant="tonal" onPress={() => void hatch.share.shareLink('home').catch(() => 'failed')} />
              <Button title={T.shareFile} variant="tonal" onPress={() => void hatch.share.shareFile('home').catch(() => {})} />
            </View>
          </Section>

          {/* Hatch's own list, compiled into the APK (SPEC 5). */}
          <List>
          <ListItem
            title={T.setup}
            lines={8}
            supporting={T.setupBody}
            icon="shield-check-outline"
            onPress={() => {
              if (L.system.showSetup?.()) onClose();
            }}
          />
          </List>

          <Section title={T.developer}>
            <List>
            <ListItem
              title={T.engine}
              supporting={[engine.engine === 'v2' ? T.engineV2 : engine.fellBack && !engine.fallback ? T.engineFellBack : T.engineTermux, engine.claudeVersion ? T.claude(engine.claudeVersion) : null].filter(Boolean).join(' · ')}
            />
            {engine.fallback ? (
              <View style={{ paddingHorizontal: t.space.lg, paddingVertical: t.space.sm, gap: t.space.sm }}>
                <Text>{T.fallbackTitle}</Text>
                <Text variant="label" color="onSurfaceVariant" style={{ fontWeight: '400' }}>{T.fallbackBody}</Text>
                <Text variant="small" color="onSurfaceVariant" selectable>{engine.fallback}</Text>
                <Button title={T.fallbackSend} variant="tonal" style={{ alignSelf: 'flex-start' }} onPress={() => void Share.share({ message: engine.fallback ?? '' }).catch(() => {})} />
              </View>
            ) : null}
            <ListItem title={T.licences} lines={8} supporting={T.licencesBody} onPress={() => setLicences(true)} />
            </List>
          </Section>
        </ScrollView>
      </View>
      <Licences open={licences} onClose={() => setLicences(false)} />
    </Modal>
  );
}

/** Open source licences of the engine's bundled binaries (GPL source offer for Git and Bash). */
function Licences({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const data = React.useMemo(() => (open ? L.engine.licences() : null), [open]);
  return (
    <Modal visible={open} animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, backgroundColor: t.colors.surface, paddingTop: insets.top }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: t.space.sm, paddingVertical: t.space.sm }}>
          <IconButton icon="arrow-left" onPress={onClose} accessibilityLabel={T.close} />
          <Text variant="title">{T.licences}</Text>
        </View>
        <ScrollView contentContainerStyle={{ paddingHorizontal: t.space.lg, paddingBottom: insets.bottom + t.space.xxl, gap: t.space.lg }}>
          {data ? <Text color="onSurfaceVariant">{data.notice}</Text> : null}
          {(data?.components ?? []).map((c) => (
            <View key={c.name} style={{ gap: 2 }}>
              <Text variant="label">{`${c.name} ${c.version}`}</Text>
              <Text variant="small" color="onSurfaceVariant">{c.licence}</Text>
              <Text variant="small" color="onSurfaceVariant" selectable>{T.source(c.source)}</Text>
              <Text variant="small" color="onSurfaceVariant">{c.binary}</Text>
            </View>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}
