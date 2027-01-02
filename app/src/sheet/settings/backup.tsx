// Backup (SPEC 13) on the sheet. The work is native (HatchBackup); what is said is the kit's backupWords. Restoring
// is a page for each question, so Back leads out of it at any time before it starts.
import React from 'react';
import { ActivityIndicator, AppState, Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { requireOptionalNativeModule } from 'expo';
import { codeOf, useBackup, type Kind, type Look, type SetInfo } from '../../../../packages/kit/src/backup';
import { amount, day, failure, when, WORDS as T, without } from '../../../../packages/kit/src/backupWords';
import { onEngineEvent, waitingGroups } from '../../../../packages/kit/src/records';
import { useSheetInk } from '../ink';
import { deeper, definePage } from '../page';
import { Buttons, Do, Group, Head, Line, Say } from '../parts';
import { useRead } from './use';
import { W } from './words';

type Native = NonNullable<ReturnType<typeof useBackup>>[0];
const native = () => requireOptionalNativeModule<Native>('HatchBackup');
const Soft = ({ children }: { children: React.ReactNode }) => <Say kind="second" soft>{children}</Say>;

/** What the line that leads here says at its end. Null: this build has no backup. */
export function useBackupNow(): string | null {
  const b = useBackup();
  if (!b) return null;
  const s = b[1];
  return !s.on ? W.off : s.running ? T.running : s.lastAt ? when(s.lastAt) : T.none;
}

/** The two places a backup can go, or come from. */
const Places = ({ to, onPick }: { to: boolean; onPick: (k: Kind) => void }) => (
  <>
    <Line title={T.folder} second={to ? T.folderTo : T.folderFrom} go onPress={() => onPick('folder')} />
    <Line title={T.file} second={to ? T.fileTo : T.fileFrom} go onPress={() => onPick('file')} />
  </>
);

function Code({ code }: { code: string }) {
  const [copied, setCopied] = React.useState(false);
  return (
    <>
      <Say kind="answer" center selectable>{code}</Say>
      <Buttons>
        <Do quiet word={copied ? T.copied : T.copy} onPress={() => void Clipboard.setStringAsync(code).then(() => setCopied(true), () => {})} />
        <Do quiet word={T.share} onPress={() => void Share.share({ message: T.shareText(code) }).catch(() => {})} />
      </Buttons>
    </>
  );
}

function Waiting() {
  const [list, again] = useRead(() => waitingGroups.list(), []);
  React.useEffect(() => onEngineEvent((e) => ((e.type as string) === 'waiting' ? again() : undefined)), [again]);
  if (!list.length) return null;
  return (
    <Group>
      <Soft>{T.waiting}</Soft>
      {list.map((g) => <Line key={g.id} title={g.name} end={<Do small quiet word={T.again} onPress={() => void waitingGroups.startAgain(g.id).then(again, () => {})} />} />)}
    </Group>
  );
}

function Body() {
  const b = useBackup();
  const [asks, setAsks] = React.useState<'place' | 'code' | 'off' | 'undo' | null>(null);
  const [note, setNote] = React.useState<string | null>(null);
  /** A code nobody has kept yet: backup starts once they have. */
  const [fresh, setFresh] = React.useState<string | null>(null);
  const [copies, setCopies] = React.useState<{ size: number; only: { id: string; name: string }[] } | null>(null);
  if (!b) return <Head title={W.backup} />;
  const [n, s] = b;
  const wrong = (e: unknown) => setNote(failure(codeOf(e)));
  const pick = (kind: Kind) => {
    setNote(null);
    n.choose(kind).then((code) => {
      if (!code) return;
      setAsks(null);
      if (!s.on) setFresh(code); // when it is on already the code stays the same
    }, wrong);
  };
  const waits = s.restored === 'in' || s.restored === 'out';
  return (
    <>
      <Head title={W.backup} />
      <Soft>{W.backupBody}</Soft>
      {note ? <Say kind="second">{note}</Say> : null}
      {s.on && s.failed && !s.running ? <Say kind="second">{[failure(s.failed, 'backup', s.kind), ...(s.failed === 'NO_ROOM' && s.copies ? [T.copiesRoom(amount(s.copies))] : [])].join(' ')}</Say> : null}
      {fresh ? (
        <Group>
          <Say>{T.codeTitle}</Say>
          <Soft>{T.codeBody}</Soft>
          <Code code={fresh} />
          <Buttons>
            <Do word={T.kept} onPress={() => (n.turnOn(), setFresh(null))} />
          </Buttons>
        </Group>
      ) : s.on ? (
        <>
          <Line title={W.last} second={[...(s.checkedAt ? [T.checked(when(s.checkedAt))] : []), ...(s.lastAt && !s.running ? without(s) : [])].join('\n') || undefined} end={<Soft>{s.running ? T.running : s.lastAt ? when(s.lastAt) : T.none}</Soft>} />
          <Line title={W.where} second={`${T.where(s.place)}. ${W.whereBody}`} onPress={() => setAsks(asks === 'place' ? null : 'place')} />
          {asks === 'place' ? <Places to onPick={pick} /> : null}
          <Line title={W.code} second={W.codeBody} end={<Do small quiet word={asks === 'code' ? W.hide : W.show} onPress={() => setAsks(asks === 'code' ? null : 'code')} />} />
          {asks === 'code' ? <Code code={n.code() ?? ''} /> : null}
          <Line title={T.restore} go onPress={() => deeper(restore, {})} />
          {asks === 'off' ? <Soft>{W.offBody}</Soft> : null}
          <Buttons>
            <Do word={T.now} quiet onPress={() => !s.running && n.now()} />
            <Do word={T.off} remove={asks === 'off'} quiet onPress={() => (asks === 'off' ? (n.turnOff(), setAsks(null)) : setAsks('off'))} />
          </Buttons>
        </>
      ) : (
        <>
          {asks === 'place' ? (
            <Group>
              <Soft>{T.placeBody}</Soft>
              <Places to onPick={pick} />
            </Group>
          ) : (
            <Buttons>
              <Do word={T.on} onPress={() => setAsks('place')} />
            </Buttons>
          )}
          <Line title={T.restore} go onPress={() => deeper(restore, {})} />
        </>
      )}
      {waits ? (
        <Group>
          <Say kind="second">{s.restored === 'in' ? T.waitsIn : T.waitsOut}</Say>
          {s.needs === 'NO_ACCESS' || s.needs === 'NO_ROOM' ? <Soft>{s.needs === 'NO_ROOM' ? [T.waitsRoom, ...(s.copies ? [T.copiesRoomWaits(amount(s.copies))] : [])].join(' ') : T.waitsAccess}</Soft> : null}
          <Buttons>
            <Do word={T.waitsRetry} onPress={() => void n.retryRestore().catch(wrong)} />
            <Do quiet word={T.waitsCancel} onPress={() => void n.forgetRestore().catch(wrong)} />
          </Buttons>
        </Group>
      ) : null}
      {s.signOut.length ? <Say kind="second">{T.signOut(s.signOut)}</Say> : null}
      {s.restored === 'failed' || s.restored === 'stays' || s.lost.length ? (
        <Group>
          {s.restored === 'failed' || s.restored === 'stays' ? <Say kind="second">{s.restored === 'stays' ? T.stays : T.restoreFailed}</Say> : null}
          {s.lost.length ? <Say kind="second">{T.lost(s.lost)}</Say> : null}
          <Buttons>
            <Do quiet word={T.ok} onPress={() => void n.forgetRestore().catch(wrong)} />
          </Buttons>
        </Group>
      ) : null}
      {s.restored === 'done' ? (
        <Group>
          <Soft>{asks === 'undo' ? T.undoBody : T.restored(s.restoredFrom ? when(s.restoredFrom) : '', day(s.undoUntil ?? Date.now()))}</Soft>
          <Buttons>
            <Do quiet remove={asks === 'undo'} word={T.undo} onPress={() => (asks === 'undo' ? (setAsks(null), void n.undoRestore().catch(wrong)) : setAsks('undo'))} />
          </Buttons>
        </Group>
      ) : null}
      {s.copies && !waits ? (
        <Group>
          <Soft>{copies ? [...(copies.only.length ? [T.copiesOnly(copies.only.map((a) => a.name))] : []), T.copiesBody].join(' ') : T.copies(amount(s.copies), s.copiesUntil ? day(s.copiesUntil) : '')}</Soft>
          <Buttons>
            {copies ? (
              <Do remove word={T.copiesConfirm} onPress={() => (setCopies(null), void n.deleteCopies(copies.only.map((a) => a.id)).then(() => setNote(null), wrong))} />
            ) : (
              <Do quiet word={T.copiesDelete} onPress={() => void n.copies().then((c) => setCopies(JSON.parse(c)), wrong)} />
            )}
          </Buttons>
        </Group>
      ) : null}
      <Waiting />
    </>
  );
}
export const backup = definePage<object>({ name: 'set.backup', Body });

// ---- restore --------------------------------------------------------------------------------------------
type Runtime = { hasAllFilesAccess(): boolean; requestAllFilesAccess(): void };
const files = () => requireOptionalNativeModule<Runtime>('HatchRuntime')?.hasAllFilesAccess() ?? true;
const why = (e: unknown) => failure(codeOf(e), 'restore');
const phoneOf = (s: { phone: string }) => s.phone || T.aPhone;

export const restore = definePage<{ sets?: SetInfo[] }>({
  name: 'set.restore',
  Body: ({ sets }) => {
    const [may, setMay] = React.useState(files);
    const [note, setNote] = React.useState<string | null>(null);
    React.useEffect(() => {
      const sub = AppState.addEventListener('change', (a) => a === 'active' && setMay(files()));
      return () => sub.remove();
    }, []);
    const pick = (kind: Kind) => {
      setNote(null);
      native()?.restorePick(kind).then((r) => {
        if (!r) return;
        const found = JSON.parse(r) as SetInfo[];
        if (found.length === 1) deeper(theCode, { set: found[0] });
        else deeper(restore, { sets: found });
      }, (e) => setNote(why(e)));
    };
    return (
      <>
        <Head title={T.restore} />
        {!may ? (
          <>
            <Soft>{T.filesBody}</Soft>
            <Buttons>
              <Do word={T.filesButton} onPress={() => requireOptionalNativeModule<Runtime>('HatchRuntime')?.requestAllFilesAccess()} />
            </Buttons>
          </>
        ) : sets ? (
          <>
            <Soft>{T.phones}</Soft>
            {sets.map((s) => <Line key={s.set} title={phoneOf(s)} second={when(s.at)} go onPress={() => deeper(theCode, { set: s })} />)}
          </>
        ) : (
          <>
            <Soft>{note ?? T.pickBody}</Soft>
            <Places to={false} onPick={pick} />
          </>
        )}
      </>
    );
  },
});

const lookAt = (set: SetInfo, code: string) =>
  void native()?.restoreLook(set.set, code).then((r) => deeper(sure, { look: JSON.parse(r) as Look, code }), (e) => deeper(theCode, { set, note: why(e) }));
const theCode = definePage<{ set: SetInfo; note?: string }>({
  name: 'set.restore.code',
  field: ({ set }) => ({ placeholder: T.enterLabel, verb: T.next, say: (code) => lookAt(set, code) }),
  Body: ({ set, note }) => {
    // Android may have brought the code along from the old phone (Backup.kt).
    const [known] = React.useState(() => native()?.code() ?? null);
    return (
      <>
        <Head title={T.restore} />
        <Say kind="second" soft accessibilityLiveRegion="polite">{note ?? T.enterBody(phoneOf(set), when(set.at))}</Say>
        {known ? <Line title={known} second={W.code} go onPress={() => lookAt(set, known)} /> : null}
      </>
    );
  },
});

const sure = definePage<{ look: Look; code: string }>({
  name: 'set.restore.sure',
  Body: ({ look, code }) => {
    const { ink } = useSheetInk();
    const b = useBackup();
    const [on, setOn] = React.useState(false);
    const [note, setNote] = React.useState<string | null>(null);
    const replaces = look.here.used;
    const go = () => {
      setOn(true);
      setNote(null);
      // Hatch starts again when it worked.
      native()?.restore(look.set, look.name, code).catch((e) => (setNote(why(e)), setOn(false)));
    };
    return (
      <>
        <Head title={T.restore} />
        <Line title={phoneOf(look)} second={`${when(look.at)}, ${T.apps(look.apps.length, look.apps.filter((a) => a.received).length)}`} end={on ? <ActivityIndicator color={ink} /> : null} />
        {look.older ? <Soft>{T.older}</Soft> : null}
        <Say kind="second" accessibilityLiveRegion="polite">{on ? T.working(b?.[1].progress ?? 0) : note ?? (replaces ? T.replaces(look.here.apps) : T.fresh)}</Say>
        {on ? null : (
          <>
            <Soft>{T.yours}</Soft>
            <Buttons>
              <Do word={replaces ? T.replace : T.go} onPress={go} />
            </Buttons>
          </>
        )}
      </>
    );
  },
});
