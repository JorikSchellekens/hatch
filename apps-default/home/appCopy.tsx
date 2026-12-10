import React from 'react';
import { Modal, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppBar, Button, Text, useTheme } from '@hatch/kit';
import hatch from 'hatch';
import type { CopyTarget } from './appCopyIntent';

const projects = hatch.launcher.appCopies;

const status = {
  opening: 'Opening the app for editing…',
  editing: 'Making your changes…',
  building: 'Getting the copy ready…',
  repairing: 'Fixing a build problem…',
};

export function AppCopy({ target, onClose }: { target: CopyTarget; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [prompt, setPrompt] = React.useState(target.prompt ?? '');
  const [message, setMessage] = React.useState('');
  const [answer, setAnswer] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [ready, setReady] = React.useState(false);
  const [speaking, setSpeaking] = React.useState(false);
  const running = React.useRef(false);

  function close() {
    if (!running.current) onClose();
  }

  async function install() {
    try {
      await projects.install(target.pkg);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Couldn’t open the Android installer.');
    }
  }

  async function edit() {
    const request = prompt.trim();
    if (!request || running.current) return;
    running.current = true;
    setBusy(true);
    setReady(false);
    setAnswer('');
    try {
      const result = await projects.edit(target.pkg, request, target.user, (step) => setMessage(status[step]));
      setAnswer(result.answer);
      setMessage(result.ready ? 'Your copy is ready to install.' : 'No changes were made.');
      if (result.ready) {
        setPrompt('');
        setReady(true);
        await install();
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Couldn’t make the copy. Try again.');
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  async function speak() {
    setSpeaking(true);
    try {
      const heard = await projects.dictate();
      if (heard) setPrompt(heard.slice(0, 4000));
    } catch {
      setMessage('Voice input is unavailable. You can type your request here.');
    } finally {
      setSpeaking(false);
    }
  }

  return (
    <Modal visible animationType="slide" onRequestClose={close}>
      <View style={[styles.fill, { backgroundColor: t.colors.surface, paddingBottom: insets.bottom }]}>
        <AppBar title={target.name} onBack={busy ? undefined : close} />
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: t.space.lg, gap: t.space.md }}>
          <Text variant="headline">Edit a separate copy</Text>
          <Text>Use this for apps you own or have permission to modify. Claude will read the files it needs and Hatch will build a separate app on this phone.</Text>
          <TextInput
            accessibilityLabel="What would you like to change?"
            placeholder="What would you like to change?"
            placeholderTextColor={t.colors.onSurfaceVariant}
            value={prompt}
            onChangeText={setPrompt}
            maxLength={4000}
            editable={!busy && !speaking}
            multiline
            style={[styles.prompt, {
              backgroundColor: t.colors.surfaceContainer,
              color: t.colors.onSurface,
              borderRadius: t.radius.sm,
              padding: t.space.md,
            }]}
          />
          <Button title="Speak" variant="tonal" icon="microphone-outline" disabled={busy || speaking} onPress={() => void speak()} />
          <Button title="Make the change" disabled={busy || speaking || !prompt.trim()} onPress={() => void edit()} />
          {message ? <Text accessibilityLiveRegion="polite">{message}</Text> : null}
          {answer ? <Text>{answer}</Text> : null}
          {ready ? <Button title="Install copy" variant="tonal" disabled={busy} onPress={() => void install()} /> : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  prompt: { minHeight: 108, fontSize: 16, textAlignVertical: 'top' },
});
