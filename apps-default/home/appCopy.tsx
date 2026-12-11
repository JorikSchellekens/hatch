import React from 'react';
import { Modal, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppBar, Button, Text, useTheme } from '@hatch/kit';
import hatch from 'hatch';
import type { CopyTarget } from './appCopyIntent';

const projects = hatch.launcher.appCopies;

// The one-time note, accepted once per phone (review fix 6). COPY: home.copy.note
export const COPY_NOTE = 'You’re making a copy for yourself. Some apps don’t allow this; Hatch refuses apps that check for copies.';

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
  const [noted, setNoted] = React.useState(() => projects.acknowledged());
  // What the change adds to the app (ManifestDiff.kt), waiting for the person's answer.
  const [review, setReview] = React.useState<{ changes: string[]; answer: (yes: boolean) => void } | null>(null);
  const running = React.useRef(false);
  // Guardrails first, before anyone types (phone test 2026-12-11: Revolut was refused only after submit).
  // undefined: still checking; null: Hatch may change it; text: why not.
  const [refused, setRefused] = React.useState<string | null | undefined>(undefined);
  React.useEffect(() => {
    let live = true;
    (projects.refusal ? projects.refusal(target.pkg) : Promise.resolve(null))
      .then((why) => live && setRefused(why ?? null), () => live && setRefused(null));
    return () => { live = false; };
  }, [target.pkg]);

  const confirm = (changes: string[]) =>
    new Promise<boolean>((resolve) => setReview({ changes, answer: (yes) => { setReview(null); resolve(yes); } }));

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
      const result = await projects.edit(target.pkg, request, target.user, (step) => setMessage(status[step]), confirm);
      setAnswer(result.answer);
      setMessage(result.ready
        ? 'Your copy is ready to install.'
        : result.declined ? 'Nothing was built. Your copy stays as it was.' : 'No changes were made.');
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
          <Text variant="headline">Change your copy</Text>
          {refused ? <Text accessibilityLiveRegion="polite" style={{ color: t.colors.attention }}>{refused}</Text> : null}
          <Text>Claude reads the files it needs and Hatch builds your copy on this phone. Your copy takes the app’s place on home; the original stays installed.</Text>
          {!noted ? (
            <View style={{ gap: t.space.sm }}>
              <Text>{COPY_NOTE}</Text>
              <Button title="I understand" variant="tonal" onPress={() => { projects.acknowledge(); setNoted(true); }} />
            </View>
          ) : null}
          <TextInput
            accessibilityLabel="What would you like to change?"
            placeholder="What would you like to change?"
            placeholderTextColor={t.colors.onSurfaceVariant}
            value={prompt}
            onChangeText={setPrompt}
            maxLength={4000}
            editable={!busy && !speaking && !refused}
            multiline
            style={[styles.prompt, {
              backgroundColor: t.colors.surfaceContainer,
              color: t.colors.onSurface,
              borderRadius: t.radius.sm,
              padding: t.space.md,
            }]}
          />
          <Button title="Speak" variant="tonal" icon="microphone-outline" disabled={busy || speaking} onPress={() => void speak()} />
          <Button title="Make the change" disabled={refused !== null || !noted || busy || speaking || !prompt.trim()} onPress={() => void edit()} />
          {review ? (
            <View accessibilityLiveRegion="polite" style={{ gap: t.space.sm, padding: t.space.md, borderRadius: t.radius.sm, backgroundColor: t.colors.surfaceContainer }}>
              <Text variant="title">This change lets your copy:</Text>
              {review.changes.map((line) => <Text key={line}>{`\u2022 ${line}`}</Text>)}
              <Text>Build it with these?</Text>
              <Button title="Build it" onPress={() => review.answer(true)} />
              <Button title="Don’t build" variant="tonal" onPress={() => review.answer(false)} />
            </View>
          ) : null}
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
