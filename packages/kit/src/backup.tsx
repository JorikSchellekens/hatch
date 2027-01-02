// Backup and restore (SPEC 13), for Hatch's own screens: a section in home
// settings, and "Restore from a backup" with everything behind it, which first
// run shows too. The work is native (HatchBackup, Backup.kt); apps from other
// people are refused there.
import React from 'react';
import { ActivityIndicator, AppState, Platform, ScrollView, Share, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { requireOptionalNativeModule } from 'expo';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, List, ListItem, Text, TextField } from './components';
import { Dialog, IconButton, Section } from './extra';
import { Modal } from './modal';
import { onEngineEvent, waitingGroups } from './records';
import { amount, day, failure, when, WORDS, without } from './backupWords';
import { useTheme } from './theme';

export type Kind = 'folder' | 'file';
type Status = {
  available: boolean;
  on: boolean;
  kind: Kind | null;
  /** The picked folder's or file's name. */
  place: string | null;
  lastAt: number | null;
  failed: string | null;
  /** What the last backup is without: files that couldn't be read, files in it as they were before, apps with a store that can't be copied. */
  missing: number;
  older: number;
  apart: string[];
  /** Since when all of the last backup was read back at least once. */
  checkedAt: number | null;
  /** What a restore that could not be done yet waits for, and apps from other people that could not be signed out after one. */
  needs: string | null;
  signOut: string[];
  running: boolean;
  hasCode: boolean;
  /** The last restore: "done" while it can still be taken back, "failed" when nothing was changed. */
  restored: string | null;
  restoredFrom: number | null;
  /** What something else deleted that a restore, or taking one back, needed. */
  lost: string[];
  /** Bytes of what restores moved aside, and until when the oldest copy stays. */
  copies: number | null;
  copiesUntil: number | null;
  /** Until when the last restore can be taken back. */
  undoUntil: number | null;
  progress?: number;
};
type Copies = { size: number; only: { id: string; name: string }[] };
export type SetInfo = { set: string; phone: string; at: number };
export type Look = { set: string; name: string; at: number; phone: string; apps: { id: string; name: string; received?: boolean }[]; older: boolean; here: { apps: number; used: boolean } };
type Native = {
  status(): Status;
  code(): string | null;
  choose(kind: Kind): Promise<string | null>;
  turnOn(): void;
  turnOff(): void;
  now(): void;
  restorePick(kind: Kind): Promise<string | null>;
  restoreLook(set: string, code: string): Promise<string>;
  restore(set: string, name: string, code: string): Promise<void>;
  restoreCancel(): Promise<void>;
  undoRestore(): Promise<void>;
  retryRestore(): Promise<void>;
  forgetRestore(): Promise<void>;
  /** JSON: {size, only: [{id, name}]}. */
  copies(): Promise<string>;
  deleteCopies(known: string[]): Promise<void>;
  addListener(event: 'onChange', fn: (s: Partial<Status>) => void): { remove(): void };
};
type Runtime = { hasAllFilesAccess(): boolean; requestAllFilesAccess(): void };

const native = () => requireOptionalNativeModule<Native>('HatchBackup');
const runtime = () => requireOptionalNativeModule<Runtime>('HatchRuntime');
const T = WORDS;
export const codeOf = (e: unknown) => String((e as { code?: string })?.code ?? '').replace('ERR_BACKUP_', '');

/** null: not in this build, or not for this app. */
export function useBackup(): [Native, Status] | null {
  const n = React.useMemo(native, []);
  const [s, set] = React.useState<Status | null>(() => {
    try {
      const v = n?.status() ?? null;
      return v?.available ? v : null;
    } catch {
      return null;
    }
  });
  React.useEffect(() => {
    if (!n || !s) return;
    const sub = n.addListener('onChange', (p) => set((old) => (old ? { ...old, ...p } : old)));
    return () => sub.remove();
  }, [n, !s]); // eslint-disable-line react-hooks/exhaustive-deps
  return n && s ? [n, s] : null;
}

/** The two places a backup can go, or come from. */
function Places({ onPick, busy, folder, file, note }: { onPick: (k: Kind) => void; busy: boolean; folder: string; file: string; note?: string }) {
  return (
    <List>
      <ListItem title={T.folder} lines={8} supporting={folder} icon="folder-outline" onPress={busy ? undefined : () => onPick('folder')} />
      <ListItem title={T.file} lines={8} supporting={note ? `${file} ${note}` : file} icon="cloud-outline" onPress={busy ? undefined : () => onPick('file')} />
    </List>
  );
}

/** The recovery code, large enough to copy by hand, with the ways to keep it. */
function Code({ code }: { code: string }) {
  const t = useTheme();
  const [copied, setCopied] = React.useState(false);
  return (
    <View style={{ gap: t.space.sm }}>
      <View style={{ backgroundColor: t.colors.surfaceContainerHigh, borderRadius: t.radius.md, padding: t.space.lg }}>
        <Text variant="title" selectable accessibilityLabel={code.split('').join(' ')} style={{ textAlign: 'center', fontFamily: Platform.OS === 'web' ? 'monospace' : undefined, fontVariant: ['tabular-nums'] }}>
          {code}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
        <Button title={copied ? T.copied : T.copy} variant="tonal" onPress={() => void Clipboard.setStringAsync(code).then(() => setCopied(true), () => {})} />
        <Button title={T.share} variant="text" onPress={() => void Share.share({ message: T.shareText(code) }).catch(() => {})} />
      </View>
    </View>
  );
}

export function BackupSection() {
  const b = useBackup();
  if (!b) return null;
  return <Backup n={b[0]} s={b[1]} />;
}

function Backup({ n, s }: { n: Native; s: Status }) {
  const t = useTheme();
  const [open, setOpen] = React.useState<'place' | 'code' | null>(null);
  const [code, setCode] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  const [asking, setAsking] = React.useState<'off' | 'undo' | null>(null);
  const [copies, setCopies] = React.useState<Copies | null>(null); // looked at just before they are deleted

  const pick = async (kind: Kind) => {
    setBusy(true);
    setNote(null);
    try {
      const c = await n.choose(kind);
      if (c && s.on) setOpen(null); // the code stays the same
      else if (c) {
        setCode(c);
        setOpen('code');
      }
    } catch (e) {
      setNote(failure(codeOf(e)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title={T.title}>
      {s.on ? (
        <List>
          <ListItem title={s.running ? T.running : s.lastAt ? T.last(when(s.lastAt)) : T.none} lines={4} supporting={s.checkedAt ? `${T.where(s.place)}\n${T.checked(when(s.checkedAt))}` : T.where(s.place)} icon={s.failed && !s.running ? 'alert-circle-outline' : 'cloud-check-outline'} />
        </List>
      ) : (
        <Text color="onSurfaceVariant">{T.body}</Text>
      )}
      {s.on && s.failed && !s.running ? <Text color="error">{[failure(s.failed, 'backup', s.kind), ...(s.failed === 'NO_ROOM' && s.copies ? [T.copiesRoom(amount(s.copies))] : [])].join(' ')}</Text> : null}
      {s.on && s.lastAt && !s.running ? without(s).map((w) => <Text key={w} color="onSurfaceVariant">{w}</Text>) : null}
      {note ? <Text color="error">{note}</Text> : null}

      {open === 'place' ? (
        <>
          <Text color="onSurfaceVariant">{T.placeBody}</Text>
          <Places onPick={(k) => void pick(k)} busy={busy} folder={T.folderTo} file={T.fileTo} />
        </>
      ) : null}
      {open === 'code' && code ? (
        <>
          <Text variant="title">{T.codeTitle}</Text>
          <Text color="onSurfaceVariant">{T.codeBody}</Text>
          <Code code={code} />
          <Button
            title={s.on ? T.done : T.kept}
            onPress={() => {
              if (!s.on) n.turnOn();
              setOpen(null);
              setCode(null);
            }}
            style={{ alignSelf: 'flex-start' }}
          />
        </>
      ) : null}

      {open !== 'code' ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
          {s.on ? (
            <>
              <Button title={T.now} variant="tonal" disabled={s.running} onPress={() => n.now()} />
              <Button
                title={T.showCode}
                variant="text"
                onPress={() => {
                  setCode(n.code());
                  setOpen('code');
                }}
              />
              <Button title={T.change} variant="text" onPress={() => setOpen(open === 'place' ? null : 'place')} />
              <Button title={T.off} variant="text" onPress={() => setAsking('off')} />
            </>
          ) : open === null ? (
            <Button title={T.on} variant="tonal" onPress={() => setOpen('place')} />
          ) : null}
          <RestoreButton />
        </View>
      ) : null}

      {s.restored === 'in' || s.restored === 'out' ? (
        <>
          <Text color="error">{s.restored === 'in' ? T.waitsIn : T.waitsOut}</Text>
          {s.needs === 'NO_ACCESS' || s.needs === 'NO_ROOM' ? <Text color="onSurfaceVariant">{s.needs === 'NO_ROOM' ? [T.waitsRoom, ...(s.copies ? [T.copiesRoomWaits(amount(s.copies))] : [])].join(' ') : T.waitsAccess}</Text> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
            <Button title={T.waitsRetry} variant="tonal" onPress={() => void n.retryRestore().catch(() => {})} />
            <Button title={T.waitsCancel} variant="text" onPress={() => void n.forgetRestore().catch(() => {})} />
          </View>
        </>
      ) : null}
      {s.signOut.length ? <Text color="error">{T.signOut(s.signOut)}</Text> : null}
      {s.restored === 'failed' || s.restored === 'stays' || s.lost.length ? (
        <>
          {s.restored === 'failed' || s.restored === 'stays' ? <Text color="error">{s.restored === 'stays' ? T.stays : T.restoreFailed}</Text> : null}
          {s.lost.length ? <Text color="error">{T.lost(s.lost)}</Text> : null}
          <Button title={T.ok} variant="text" onPress={() => void n.forgetRestore().catch(() => {})} style={{ alignSelf: 'flex-start' }} />
        </>
      ) : null}
      {s.restored === 'done' ? (
        <>
          <Text color="onSurfaceVariant">{T.restored(s.restoredFrom ? when(s.restoredFrom) : '', day(s.undoUntil ?? Date.now()))}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
            <Button title={T.undo} variant="text" onPress={() => setAsking('undo')} />
          </View>
        </>
      ) : null}
      {s.copies && s.restored !== 'in' && s.restored !== 'out' ? (
        <>
          <Text color="onSurfaceVariant">{T.copies(amount(s.copies), s.copiesUntil ? day(s.copiesUntil) : '')}</Text>
          <Button title={T.copiesDelete} variant="text" onPress={() => void n.copies().then((c) => setCopies(JSON.parse(c) as Copies)).catch((e) => setNote(failure(codeOf(e))))} style={{ alignSelf: 'flex-start' }} />
        </>
      ) : null}
      <WaitingGroups />

      <Dialog
        visible={copies !== null}
        title={T.copiesTitle(amount(copies?.size ?? 0))}
        body={[...(copies?.only.length ? [T.copiesOnly(copies.only.map((a) => a.name))] : []), T.copiesBody].join('\n\n')}
        cancel={{ label: T.cancel, onPress: () => setCopies(null) }}
        confirm={{
          label: T.copiesConfirm,
          onPress: () => {
            const known = copies?.only.map((a) => a.id) ?? [];
            setCopies(null);
            n.deleteCopies(known).then(() => setNote(null), (e) => setNote(failure(codeOf(e))));
          },
        }}
        onDismiss={() => setCopies(null)}
      />
      <Dialog
        visible={asking !== null}
        title={asking === 'undo' ? T.undoTitle : T.offTitle}
        body={asking === 'undo' ? T.undoBody : T.offBody}
        cancel={{ label: T.cancel, onPress: () => setAsking(null) }}
        confirm={{
          label: asking === 'undo' ? T.undo : T.off,
          onPress: () => {
            setAsking(null);
            if (asking === 'off') n.turnOff();
            else n.undoRestore().catch((e) => setNote(failure(codeOf(e))));
          },
        }}
        onDismiss={() => setAsking(null)}
      />
    </Section>
  );
}

/** Groups this phone is not back in yet after a restore. */
function WaitingGroups() {
  const [list, setList] = React.useState<{ id: string; name: string }[]>([]);
  const [tick, setTick] = React.useState(0);
  React.useEffect(() => onEngineEvent((e) => ((e.type as string) === 'waiting' ? setTick((x) => x + 1) : undefined)), []);
  React.useEffect(() => {
    let live = true;
    waitingGroups.list().then((g) => live && setList(g), () => {});
    return () => {
      live = false;
    };
  }, [tick]);
  if (!list.length) return null;
  return (
    <>
      <Text color="onSurfaceVariant">{T.waiting}</Text>
      <List>
        {list.map((g) => (
          <ListItem key={g.id} title={g.name} trailing={<Button title={T.again} variant="text" onPress={() => void waitingGroups.startAgain(g.id).then(() => setTick((x) => x + 1), () => {})} />} />
        ))}
      </List>
    </>
  );
}

type Step = { at: 'files' } | { at: 'pick' } | { at: 'phones'; sets: SetInfo[] } | { at: 'code'; set: SetInfo } | { at: 'sure'; look: Look } | { at: 'working' };

/** `first`: on the first screen, where there may be nothing yet to take the place of. `button`: drawn by the caller. */
export function RestoreButton({ title = T.restore, first = false, button }: { title?: string; first?: boolean; button?: (open: () => void) => React.ReactNode }) {
  const b = useBackup();
  const [open, setOpen] = React.useState(false);
  if (!b) return null;
  return (
    <>
      {button ? button(() => setOpen(true)) : <Button title={title} variant="text" onPress={() => setOpen(true)} />}
      {open ? <Restore n={b[0]} first={first} copies={b[1].copies} progress={b[1].progress} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function Restore({ n, first, copies, progress, onClose }: { n: Native; first: boolean; copies: number | null; progress?: number; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const files = () => runtime()?.hasAllFilesAccess() ?? true;
  const [step, setStep] = React.useState<Step>(() => (files() ? { at: 'pick' } : { at: 'files' }));
  // Android may have brought the code along (Backup.kt); the person sees it filled in and can change it.
  const [code, setCode] = React.useState(() => n.code() ?? '');
  const [busy, setBusy] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);

  // Back from Android's screen for the folder.
  React.useEffect(() => {
    if (step.at !== 'files') return;
    const sub = AppState.addEventListener('change', (a) => {
      if (a === 'active' && files()) setStep({ at: 'pick' });
    });
    return () => sub.remove();
  }, [step.at]);

  const why = (e: unknown) => [failure(codeOf(e), 'restore'), ...(codeOf(e) === 'NO_ROOM' && copies ? [T.copiesRoom(amount(copies))] : [])].join(' ');
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setNote(null);
    try {
      await fn();
    } catch (e) {
      setNote(why(e));
    } finally {
      setBusy(false);
    }
  };
  const close = () => {
    if (step.at === 'working') return;
    n.restoreCancel().catch(() => {});
    onClose();
  };
  const pick = (kind: Kind) =>
    run(async () => {
      const r = await n.restorePick(kind);
      if (!r) return;
      const sets = JSON.parse(r) as SetInfo[];
      setStep(sets.length === 1 ? { at: 'code', set: sets[0] } : { at: 'phones', sets });
    });
  const look = (set: SetInfo) => run(async () => setStep({ at: 'sure', look: JSON.parse(await n.restoreLook(set.set, code)) as Look }));
  const go = (l: Look) => {
    setStep({ at: 'working' });
    // Hatch starts again when it worked.
    n.restore(l.set, l.name, code).catch((e) => {
      setNote(why(e));
      setStep({ at: 'sure', look: l });
    });
  };

  const replaces = step.at === 'sure' && (!first || step.look.here.used);
  const theirs = step.at === 'sure' ? step.look.apps.filter((a) => a.received).length : 0;
  return (
    <Modal visible animationType="slide" onRequestClose={close} statusBarTranslucent navigationBarTranslucent>
      <View style={{ flex: 1, backgroundColor: t.colors.surface, paddingTop: insets.top }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: t.space.sm, paddingVertical: t.space.sm, minHeight: 64 }}>
          {step.at === 'working' ? null : <IconButton icon="close" onPress={close} accessibilityLabel={T.close} />}
          <Text variant="title" style={{ flex: 1, paddingLeft: step.at === 'working' ? t.space.md : 0 }}>
            {T.restore}
          </Text>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={{ padding: t.space.lg, paddingBottom: insets.bottom + t.space.xxl, gap: t.space.lg }}>
          {step.at === 'files' ? (
            <>
              <Text>{T.filesBody}</Text>
              <Button title={T.filesButton} onPress={() => runtime()?.requestAllFilesAccess()} style={{ alignSelf: 'flex-start' }} />
            </>
          ) : null}
          {step.at === 'pick' ? (
            <>
              <Text>{T.pickBody}</Text>
              <Places onPick={(k) => void pick(k)} busy={busy} folder={T.folderFrom} file={T.fileFrom} />
            </>
          ) : null}
          {step.at === 'phones' ? (
            <>
              <Text>{T.phones}</Text>
              <List>
                {step.sets.map((s) => (
                  <ListItem key={s.set} title={s.phone || T.aPhone} supporting={when(s.at)} icon="cellphone" onPress={() => setStep({ at: 'code', set: s })} />
                ))}
              </List>
            </>
          ) : null}
          {step.at === 'code' ? (
            <>
              <Text>{T.enterBody(step.set.phone || T.aPhone, when(step.set.at))}</Text>
              <TextField label={T.enterLabel} value={code} onChangeText={setCode} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX" />
              <Button title={T.next} disabled={busy || !code.trim()} onPress={() => void look(step.set)} style={{ alignSelf: 'flex-start' }} />
            </>
          ) : null}
          {step.at === 'sure' ? (
            <>
              <List>
                <ListItem title={step.look.phone || T.aPhone} lines={3} supporting={`${when(step.look.at)}\n${T.apps(step.look.apps.length, theirs)}`} icon="cellphone" />
              </List>
              {step.look.older ? <Text color="onSurfaceVariant">{T.older}</Text> : null}
              <Text>{replaces ? T.replaces(step.look.here.apps) : T.fresh}</Text>
              <Text color="onSurfaceVariant">{T.yours}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
                <Button title={replaces ? T.replace : T.go} onPress={() => go(step.look)} />
                {replaces ? <Button title={T.cancel} variant="text" onPress={close} /> : null}
              </View>
            </>
          ) : null}
          {step.at === 'working' ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: t.space.lg }}>
              <ActivityIndicator color={t.colors.primary} />
              <Text style={{ flex: 1 }}>{T.working(progress ?? 0)}</Text>
            </View>
          ) : null}
          {busy ? <ActivityIndicator color={t.colors.primary} style={{ alignSelf: 'flex-start' }} /> : null}
          {note ? <Text color="error">{note}</Text> : null}
        </ScrollView>
      </View>
    </Modal>
  );
}
