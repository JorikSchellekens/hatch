// "Change it" for an ordinary Android app (design/COPY_UX_AUDIT.md gaps 2, 5, 8).
// A small sheet, not a form to wait on: it asks "What should change?", starts
// the change as a normal turn (hatch.launcher.appCopies.change) and closes at
// once. From then on the Hatch bar shows it working, asks if the change adds
// permissions, and ends in Done with Undo; the icon carries the ring.
// - Hatch won't change some apps (banking, apps that check for copies): that
//   shows the moment the sheet opens, before anyone types.
// - The first change to each app shows one honest note first, until it is
//   accepted: the app's own version starts fresh, Android asks once, the
//   original stays.
import React from 'react';
import { Keyboard, Modal, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, IconButton, Text, useTheme } from '@hatch/kit';
import hatch from 'hatch';
import type { CopyTarget } from './appCopyIntent';

const projects = hatch.launcher.appCopies;

export const T = {
  firstTitle: (name: string) => `Changing ${name}`, // copy.first.title
  firstBody: (name: string) =>
    `Hatch makes your own version of ${name} on this phone. It starts fresh, so you'll sign in again. Android asks once to install it. The original stays, and you can go back to it any time.`, // copy.first.body
  firstOk: 'Change it', // copy.first.ok
  refusedTitle: (name: string) => `Hatch can't change ${name}`, // copy.refused.title
  placeholder: 'What should change?', // bar.placeholder.app
  send: 'Send', // bar.send
  speak: 'Speak', // bar.mic
  close: 'Close', // common.close
  ok: 'OK', // common.ok
  noVoice: 'Voice input is unavailable. You can type here.', // copy.voice.unavailable
};

/**
 * The bar's "change X to ...": starts the change at once when the words are
 * there, the note was seen and Hatch may change the app. 'ask': open the sheet.
 */
export async function startCopyChange(target: CopyTarget): Promise<'started' | 'ask'> {
  const text = target.prompt?.trim();
  if (!text || !projects.change || !projects.acknowledged(target.pkg)) return 'ask';
  const refused = await projects.refusal?.(target.pkg).catch(() => null);
  if (refused) return 'ask';
  projects.change(target.pkg, target.name, text, target.user);
  return 'started';
}

export function AppCopy({ target, onClose }: { target: CopyTarget; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [prompt, setPrompt] = React.useState(target.prompt ?? '');
  const [noted, setNoted] = React.useState(() => projects.acknowledged(target.pkg));
  const [note, setNote] = React.useState<string | null>(null);
  const [speaking, setSpeaking] = React.useState(false);
  // Above the keyboard. Not KeyboardAvoidingView: in this Modal over home (edge to edge) it left
  // the sheet under the keys (phone test, build 264). As the Hatch bar does: the keyboard's
  // height, plus the navigation bar Android leaves out of it, minus what the window already
  // shrank by for it.
  const kb = useKeyboardHeight(insets.bottom);
  const [tallest, setTallest] = React.useState(0);
  const [height, setHeight] = React.useState(0);
  const lift = kb > 0 ? Math.max(0, kb - Math.max(0, tallest - height)) : 0;
  // Guardrails first, before anyone types (phone test 2026-12-11: Revolut was refused only after submit).
  // undefined: still checking; null: Hatch may change it; text: why not.
  const [refused, setRefused] = React.useState<string | null | undefined>(undefined);
  React.useEffect(() => {
    let live = true;
    (projects.refusal ? projects.refusal(target.pkg) : Promise.resolve(null)).then(
      (why) => live && setRefused(why ?? null),
      () => live && setRefused(null)
    );
    return () => {
      live = false;
    };
  }, [target.pkg]);

  function send() {
    const text = prompt.trim();
    if (!text || refused !== null) return;
    try {
      projects.change(target.pkg, target.name, text, target.user);
      onClose();
    } catch (error) {
      setNote(error instanceof Error ? error.message : String(error));
    }
  }

  async function speak() {
    setSpeaking(true);
    try {
      const heard = await projects.dictate();
      if (heard) setPrompt(heard.slice(0, 4000));
    } catch {
      setNote(T.noVoice);
    } finally {
      setSpeaking(false);
    }
  }

  let body: React.ReactNode;
  if (refused) {
    body = (
      <>
        <Text variant="title">{T.refusedTitle(target.name)}</Text>
        <Text color="onSurfaceVariant">{refused}</Text>
        <Button title={T.ok} onPress={onClose} />
      </>
    );
  } else if (!noted) {
    body = (
      <>
        <Text variant="title">{T.firstTitle(target.name)}</Text>
        <Text color="onSurfaceVariant">{T.firstBody(target.name)}</Text>
        <Button
          title={T.firstOk}
          disabled={refused === undefined}
          onPress={() => {
            projects.acknowledge(target.pkg);
            setNoted(true);
          }}
        />
      </>
    );
  } else {
    body = (
      <>
        <Text variant="title">{target.name}</Text>
        <View style={[styles.field, { backgroundColor: t.colors.surfaceContainer, borderRadius: t.radius.lg }]}>
          <TextInput
            accessibilityLabel={T.placeholder}
            placeholder={T.placeholder}
            placeholderTextColor={t.colors.onSurfaceVariant}
            value={prompt}
            onChangeText={setPrompt}
            maxLength={4000}
            editable={!speaking && refused === null}
            autoFocus
            multiline
            style={[styles.input, { color: t.colors.onSurface, padding: t.space.md }]}
          />
          <IconButton icon="microphone-outline" accessibilityLabel={T.speak} onPress={() => void speak()} />
          <IconButton icon="arrow-up" variant="filled" accessibilityLabel={T.send} onPress={send} />
        </View>
        {note ? (
          <Text accessibilityLiveRegion="polite" color="onSurfaceVariant">
            {note}
          </Text>
        ) : null}
      </>
    );
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityLabel={T.close} style={[StyleSheet.absoluteFill, styles.scrim]} onPress={onClose} />
      <View
        style={styles.bottom}
        pointerEvents="box-none"
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          setHeight(h);
          setTallest((m) => Math.max(m, h));
        }}
      >
        <View
          style={{
            backgroundColor: t.colors.surfaceContainerHigh,
            borderTopLeftRadius: t.radius.lg,
            borderTopRightRadius: t.radius.lg,
            padding: t.space.lg,
            paddingBottom: (lift > 0 ? 0 : insets.bottom) + t.space.lg,
            marginBottom: lift,
            gap: t.space.md,
          }}
        >
          {body}
        </View>
      </View>
    </Modal>
  );
}

/** The keyboard's height (0 when hidden); Android reports it without the navigation bar under it. */
function useKeyboardHeight(navBar: number): number {
  const [kb, setKb] = React.useState(0);
  const nav = React.useRef(navBar);
  nav.current = Platform.OS === 'android' ? navBar : 0;
  React.useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (e) => setKb(e.endCoordinates.height + nav.current));
    const change = Keyboard.addListener('keyboardDidChangeFrame', (e) => {
      if (e.endCoordinates.height > 0) setKb(e.endCoordinates.height + nav.current);
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setKb(0));
    return () => {
      show.remove();
      change.remove();
      hide.remove();
    };
  }, []);
  return kb;
}

const styles = StyleSheet.create({
  scrim: { backgroundColor: '#00000052' },
  bottom: { flex: 1, justifyContent: 'flex-end' },
  field: { flexDirection: 'row', alignItems: 'flex-end' },
  input: { flex: 1, minHeight: 48, maxHeight: 160, fontSize: 16, textAlignVertical: 'top' },
});
