// "What Hatch may do" (SPEC 5): every Android setting Hatch itself uses, what it is for and
// whether it is on, one tap each. Home asks for each at the moment it matters (asks.ts); this
// is where to find them afterwards. Opened from Hatch's settings and the rescue (open.ts).
// Compiled, in Hatch's fixed look, in MainActivity.
import React from 'react';
import { AppState, BackHandler, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, List, ListItem, Text, ThemeProvider, useTheme } from '@hatch/kit';
import { useEngine } from '../engine/useEngine';
import ScreenStatusBar from '../ui/ScreenStatusBar';
import { answerAsk } from './store';
import { ALL_ASKS, type AskId } from './asks';
import { PERMS, ask, isOn, openBackupSettings, type PermId } from './permissions';
import { O } from './strings';

/** Always in Hatch's own look, whatever theme.json says. */
export default function SetupScreen(props: { onClose(): void; onSignIn(): void }) {
  return (
    <ThemeProvider fixed>
      <Rows {...props} />
    </ThemeProvider>
  );
}

function Rows({ onClose, onSignIn }: { onClose(): void; onSignIn(): void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { loggedIn } = useEngine();
  const [on, setOn] = React.useState<Partial<Record<PermId, boolean>> | null>(null);
  const [hint, setHint] = React.useState<{ id: PermId; text: string } | null>(null);

  const read = React.useCallback(async () => {
    const all = await Promise.all(PERMS.map(async (p) => [p.id, await isOn(p.id)] as const));
    setOn(Object.fromEntries(all));
  }, []);
  React.useEffect(() => {
    void read();
    const subs = [
      AppState.addEventListener('change', (a) => a === 'active' && void read()),
      BackHandler.addEventListener('hardwareBackPress', () => {
        onClose();
        return true;
      }),
    ];
    return () => subs.forEach((s) => s.remove());
  }, [read, onClose]);

  const press = async (id: PermId) => {
    // Seen to here: home does not bring it up as well.
    if ((ALL_ASKS as readonly string[]).includes(id)) answerAsk(id as AskId);
    await ask(id, (text) => setHint(text ? { id, text } : null));
    await read();
  };

  return (
    <View style={{ flex: 1, backgroundColor: t.colors.surface }}>
      <ScreenStatusBar />
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + t.space.xl, paddingBottom: insets.bottom + t.space.xl, paddingHorizontal: t.space.lg, gap: t.space.lg }}>
        <View style={{ gap: t.space.sm, paddingHorizontal: t.space.sm }}>
          <Text variant="headline" accessibilityRole="header">
            {O.setupTitle}
          </Text>
          <Text color="onSurfaceVariant">{O.setupIntro}</Text>
        </View>
        <List>
          {loggedIn === null ? null : (
            <ListItem title={O.claude} icon="creation" supporting={loggedIn ? O.claudeOn : O.claudeOff} onPress={loggedIn ? undefined : onSignIn} />
          )}
          {PERMS.map((p) => (
            <ListItem
              key={p.id}
              title={p.name}
              icon={p.glyph}
              lines={6}
              supporting={hint?.id === p.id ? hint.text : p.why}
              trailing={
                <Text variant="label" color={on?.[p.id] ? 'primary' : 'onSurfaceVariant'}>
                  {on ? (on[p.id] ? O.setupOn : O.setupOff) : ''}
                </Text>
              }
              onPress={() => void press(p.id)}
            />
          ))}
          <ListItem title={O.backup} icon="google" lines={6} supporting={O.backupWhy} onPress={() => void openBackupSettings()} />
        </List>
        <Button title={O.setupClose} variant="text" onPress={onClose} style={{ alignSelf: 'center' }} />
      </ScrollView>
    </View>
  );
}
