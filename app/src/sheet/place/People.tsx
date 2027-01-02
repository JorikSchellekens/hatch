// Who has it together with you, what each can do, and how somebody comes in or goes (SPEC 6.10, design/SHARING.md).
// The rules are the engine's: who started a group changes or removes people and stops any link; who can use it lets
// others in; who can only look sees who is here.
import React from 'react';
import { Share, StyleSheet, View } from 'react-native';
import { Icon, InviteQr, groupStatus, groups, useHaptics } from '@hatch/kit';
import { onGroupEvent, type GroupInfo, type GroupMember, type GroupRole, type Invite, type OpenInvite } from '../../../../packages/kit/src/records';
import { S } from '../../strings';
import { useSheetInk } from '../ink';
import { definePage } from '../page';
import { Buttons, Do, Group, Head, Line, Say } from '../parts';
import type { More } from './Said';

/** Its groups, live; empty while it has none, or while the part that keeps them is not running. */
export function usePeople(appId: string): GroupInfo[] {
  const [all, setAll] = React.useState<GroupInfo[]>([]);
  React.useEffect(() => {
    let gone = false;
    const read = () => void groups(appId).list().then((l) => !gone && setAll([...l].sort((a, b) => Number(a.removed) - Number(b.removed))), () => {});
    read();
    const off = onGroupEvent(read);
    return () => {
      gone = true;
      off();
    };
  }, [appId]);
  return all;
}

/** `group`: only this one, and ready to add somebody (the kit's "Add someone" in an app). */
export type PeopleOf = More & { group?: string };

function Body({ appId, group }: PeopleOf) {
  const every = usePeople(appId);
  const all = group ? every.filter((g) => g.id === group) : every;
  return (
    <>
      <Head title={all.length === 1 ? all[0].name : S.placePeople} />
      {all.length ? all.map((g) => <Together key={g.id} appId={appId} g={g} named={all.length > 1} adding={!!group} />) : <Say kind="second" soft>{S.peopleNone}</Say>}
    </>
  );
}

const nameOf = (m: GroupMember) => m.name || S.peopleSomeone;
/** When they joined, for people whose name does not say who they are: none given, or the same as another's. */
const joined = (m: GroupMember, all: GroupMember[]) =>
  !m.me && !m.creator && m.since && (!m.name || all.some((x) => x.id !== m.id && x.name === m.name))
    ? S.peopleJoined(new Date(m.since).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }))
    : null;

function Together({ appId, g, named, adding }: { appId: string; g: GroupInfo; named: boolean; adding: boolean }) {
  const h = useHaptics();
  const api = React.useMemo(() => groups(appId), [appId]);
  const mine = g.creator === g.me;
  const maker = g.members.find((m) => m.creator);
  const [open, setOpen] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState(false);
  const busy = React.useRef(false);
  /** One thing at a time; what went wrong is said here and changed nothing. */
  const run = async (f: () => Promise<unknown>) => {
    if (busy.current) return;
    busy.current = true;
    h.tap();
    setFailed(false);
    try {
      await f();
    } catch {
      h.error();
      setFailed(true);
    }
    busy.current = false;
  };
  if (g.removed) return <Ended g={g} named={named} forget={() => run(() => api.leave(g.id))} />;
  return (
    <Group title={named ? g.name : undefined}>
      <Say kind="second" soft accessibilityLiveRegion="polite">{groupStatus(g)}</Say>
      {g.members.map((m) => {
        const can = (mine && !m.creator) || (m.me && !mine);
        const does = m.creator ? (mine ? S.peopleMaker : S.peopleTheMaker) : m.role === 'look' ? S.peopleLook : S.peopleUse;
        return (
          <View key={m.id}>
            <Line
              title={m.me ? S.peopleYou : nameOf(m)}
              second={[does, m.online && !m.me ? S.peopleHere : null, joined(m, g.members)].filter(Boolean).join(' · ')}
              onPress={can ? () => setOpen(open === m.id ? null : m.id) : undefined}
              end={can ? <Turn open={open === m.id} /> : null}
            />
            {open !== m.id ? null : m.me ? (
              <Sure words={S.peopleLeaveTitle(g.name)} how={g.members.length > 1 ? S.peopleLeaveBody : S.peopleLeaveAlone} yes={S.peopleLeave} no={S.sheetForgetNo} onYes={() => run(() => api.leave(g.id))} onNo={() => setOpen(null)} />
            ) : (
              <Person m={m} g={g} role={(role) => run(() => api.setRole(g.id, m.id, role))} remove={() => run(() => api.remove(g.id, m.id))} />
            )}
          </View>
        );
      })}
      {failed ? <Say kind="second" accessibilityLiveRegion="polite">{S.placeFailed}</Say> : null}
      {g.canChange ? <Add start={adding} g={g} mine={mine} maker={maker} run={run} api={api} /> : null}
    </Group>
  );
}

const Turn = ({ open }: { open: boolean }) => {
  const { soft } = useSheetInk();
  return <Icon name={open ? 'chevron-up' : 'chevron-down'} size={20} color={soft as never} />;
};

/** The two things a person can do with it. */
function Roles({ value, onPick }: { value: GroupRole; onPick(r: GroupRole): void }) {
  const { ink } = useSheetInk();
  return (['use', 'look'] as const).map((r) => (
    <Line key={r} role="radio" checked={value === r} title={r === 'use' ? S.peopleCanUse : S.peopleCanLook} onPress={() => value !== r && onPick(r)} end={value === r ? <Icon name="check" size={20} color={ink as never} /> : null} />
  ));
}

function Person({ m, g, role, remove }: { m: GroupMember; g: GroupInfo; role(r: GroupRole): void; remove(): void }) {
  const [sure, setSure] = React.useState(false);
  const by = g.members.find((x) => x.id === m.invitedBy);
  if (sure) return <Sure words={S.peopleRemoveTitle(nameOf(m))} how={S.peopleRemoveBody} yes={S.placeRemove} no={S.sheetForgetNo} onYes={remove} onNo={() => setSure(false)} />;
  return (
    <View style={styles.in}>
      <Roles value={m.role === 'look' ? 'look' : 'use'} onPick={role} />
      <Say kind="second" soft>{[m.role === 'look' ? S.peopleNowLooks : S.peopleUses, by ? S.peopleInvitedBy(by.me ? null : nameOf(by)) : null].filter(Boolean).join(' ')}</Say>
      <Buttons><Do word={S.placeRemove} remove small onPress={() => setSure(true)} /></Buttons>
    </View>
  );
}

/** Asked in its own place, and what goes is said before. */
function Sure({ words, how, yes, no, onYes, onNo }: { words: string; how: string; yes: string; no: string; onYes(): void; onNo(): void }) {
  return (
    <View style={styles.in}>
      <Say accessibilityLiveRegion="polite">{words}</Say>
      <Say kind="second" soft>{how}</Say>
      <Buttons>
        <Do word={yes} remove small onPress={onYes} />
        <Do word={no} quiet small onPress={onNo} />
      </Buttons>
    </View>
  );
}

function Add({ start, g, mine, maker, run, api }: { start: boolean; g: GroupInfo; mine: boolean; maker?: GroupMember; run(f: () => Promise<unknown>): Promise<void>; api: ReturnType<typeof groups> }) {
  const [on, setOn] = React.useState(start);
  const [role, setRole] = React.useState<GroupRole>('use');
  const [made, setMade] = React.useState<Partial<Record<GroupRole, Invite>>>({});
  const [code, setCode] = React.useState(false);
  const [links, setLinks] = React.useState<OpenInvite[]>([]);
  React.useEffect(() => {
    let gone = false;
    api.invites(g.id).then((l) => !gone && setLinks(l.filter((x) => mine || x.mine)), () => {});
    return () => void (gone = true);
  }, [api, g, mine, made]);
  /** One link for each choice, however often it is sent from here. */
  const link = async () => {
    const have = made[role] ?? (await api.invite(g.id, { role }));
    setMade((m) => ({ ...m, [role]: have }));
    return have;
  };
  const qr = code ? made[role]?.qr : undefined;
  const boss = mine ? S.peopleBossYou : maker?.name || S.peopleBossSomeone;
  return (
    <>
      {on ? (
        <View style={styles.add}>
          <Roles value={role} onPick={setRole} />
          <Say kind="second" soft>{`${role === 'look' ? S.peopleLooks : S.peopleUses} ${S.peopleApp(boss)}`}</Say>
          {qr ? <View style={styles.code}><InviteQr qr={qr} size={200} /></View> : null}
          <Buttons>
            <Do word={S.peopleSend} onPress={() => void run(async () => Share.share({ message: S.peopleMessage(g.name, (await link()).link) }))} />
            {qr ? null : <Do word={S.peopleCode} quiet onPress={() => void run(async () => (await link(), setCode(true)))} />}
          </Buttons>
        </View>
      ) : (
        <Buttons><Do word={S.peopleAdd} onPress={() => setOn(true)} /></Buttons>
      )}
      {links.length ? (
        <Group title={S.peopleLinks}>
          {links.map((l) => (
            <Line
              key={l.id}
              title={l.role === 'look' ? S.peopleCanLook : S.peopleCanUse}
              second={S.peopleUntil(new Date(l.expires).toLocaleDateString([], { day: 'numeric', month: 'long' }))}
              end={<View><Do word={S.peopleStop} quiet small onPress={() => void run(async () => { await api.uninvite(g.id, l.id); setMade({}); setCode(false); })} /></View>}
            />
          ))}
        </Group>
      ) : null}
    </>
  );
}

/** A group that is over for this person: what was in it stays to read until they let it go. */
function Ended({ g, named, forget }: { g: GroupInfo; named: boolean; forget(): void }) {
  const [sure, setSure] = React.useState(false);
  return (
    <Group title={named ? g.name : undefined}>
      <Say kind="second" soft>{S.peopleEnded}</Say>
      {sure ? <Sure words={S.peopleForgetTitle(g.name)} how={S.peopleForgetBody} yes={S.placeRemove} no={S.peopleKeep} onYes={forget} onNo={() => setSure(false)} /> : <Buttons><Do word={S.peopleForget} quiet onPress={() => setSure(true)} /></Buttons>}
    </Group>
  );
}

const styles = StyleSheet.create({
  in: { paddingLeft: 14, paddingBottom: 6 },
  add: { paddingTop: 10 },
  code: { alignSelf: 'center', padding: 10, marginTop: 10, borderRadius: 16, backgroundColor: '#fff' },
});

export const PeoplePage = definePage<PeopleOf>({ name: 'place.people', Body });
