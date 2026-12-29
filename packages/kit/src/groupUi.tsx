// Ready-made screens for apps with groups (SPEC 6.6): a list of this app's
// groups with a way to start one, and "Add someone" (a link or a code, who is
// here and what each can do: design/SHARING.md). An app can have many groups; GroupSwitch keeps which one is open and
// opens the one an invite or a notification named (useOpenTarget).
import React from 'react';
import { ScrollView, Share, useWindowDimensions, View } from 'react-native';
import { Dialog as PaperDialog, Portal, TextInput } from 'react-native-paper';
import { AppBar, Button, ListItem, ReadOnlyContext, Screen, Text } from './components';
import { Dialog, EmptyState, Section, SegmentedButtons, useOverlayWhile } from './extra';
import { useBackInModal } from './modal';
import { useTheme } from './theme';
import { useAppId } from './app';
import { InviteQr, useGroup, useGroups, useOpenTarget } from './dataHooks';
import { groups as groupsOf, groupStatus, screenSaysReadOnly, type GroupInfo, type GroupMember, type GroupRole, type Invite, type OpenInvite } from './records';
import { useBack } from './back';

const T = {
  add: 'Add someone', // group.invite.button
  addTo: (g: string) => `Add someone to ${g}`, // group.invite.title
  useShort: 'Can use it', // group.role.use
  lookShort: 'Can only look', // group.role.look
  use: 'can use it', // group.role.use
  look: 'can only look', // group.role.look
  maker: 'started this', // group.role.maker
  theMaker: 'started this, makes the app', // group.role.theMaker
  uses: 'They can see and change what is in it, and add people.', // group.role.use.body
  looks: 'They can see what is in it, and change nothing.', // group.role.look.body
  nowLooks: 'They can see what is in it, and change nothing. What they added stays.', // group.role.nowLook
  app: (maker: string | null) => `Only ${maker === T.someone ? 'the person who made it' : (maker ?? 'you')} can change the app itself for everyone.`, // group.role.app
  people: "Who's here", // group.people
  you: 'You', // group.people.you
  someone: 'Someone', // group.people.someone
  here: 'here now', // group.people.here
  links: 'Links that still work', // group.links
  until: (d: string) => `For anyone who has it, until ${d}`, // group.links.until
  stop: 'Stop', // group.links.stop
  remove: 'Remove', // group.remove
  removeTitle: (n: string) => `Remove ${n}?`, // group.remove.title
  removeBody: 'Nothing new reaches them, and links to this group stop working. What they already have stays on their phone.', // group.remove.body
  invitedBy: (n: string | null) => (n ? `Invited by ${n}.` : 'Invited by you.'), // group.invitedBy, group.invitedBy.you
  joined: (at: number) => `joined ${new Date(at).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`, // group.people.joined
  leave: 'Leave', // group.leave
  leaveTitle: (g: string) => `Leave ${g}?`, // group.leave.title
  leaveBody: 'What is in it goes from this phone. The others keep it.', // group.leave.body
  leaveAlone: 'You are the only one here, so what is in it is gone for good.', // group.leave.alone
  back: 'Back', // group.people.back
  onlyLook: 'You can look, not change anything here.', // group.onlyLook
  ended: "You're no longer in this group. What you had stays on this phone.", // group.ended
  forget: 'Remove from this phone', // group.ended.remove
  forgetTitle: (g: string) => `Remove ${g} from this phone?`, // group.ended.title
  forgetBody: 'Everything you had from this group goes from this phone.', // group.ended.body
  keep: 'Keep it', // group.ended.keep
  failed: "That didn't work. Try again in a moment.", // group.join.failed.body
  close: 'Close', // safe.menu.close
  send: 'Send a link', // group.invite.share
  code: 'Show the code', // group.invite.code
  message: (g: string, link: string) => `Join ${g} on Hatch: ${link}`, // group.invite.message
  name: 'Group name', // PLACEHOLDER
  start: 'Start', // PLACEHOLDER
  new: 'Start another', // PLACEHOLDER
  members: (n: number) => (n === 1 ? 'Just you' : `${n} people`), // PLACEHOLDER
};

const doing = (m: GroupMember, creator: boolean) => (m.creator ? (creator ? T.maker : T.theMaker) : m.role === 'look' ? T.look : T.use);

/** When they joined, for people whose name does not say who they are: none given, or the same as another's. */
const told = (m: GroupMember, all: GroupMember[]) => {
  const name = m.name || T.someone;
  return !m.me && !m.creator && m.since && (name === T.someone || all.some((x) => x.id !== m.id && x.name === name)) ? T.joined(m.since) : null;
};

/**
 * "Add someone" and who is here, in one: what a new person will be able to do, a link or a code to
 * give them, everyone in the group and what each can do. Who made the group changes or removes a
 * person by tapping them, and stops links. Every app with a group gets it from this button.
 */
export function InviteButton({ groupId, variant = 'tonal', title }: { groupId: string | null; variant?: 'filled' | 'tonal' | 'text'; title?: string }) {
  const [open, setOpen] = React.useState(false);
  const { info } = useGroup(groupId);
  const look = info?.role === 'look';
  return (
    <>
      <Button title={look ? T.people : (title ?? T.add)} icon={look ? 'account-group-outline' : 'account-plus'} variant={variant} onPress={() => setOpen(true)} disabled={!groupId} />
      {open && info ? <People info={info} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

type Asked = { link: string; qr: Invite['qr'] };

function People({ info, onClose }: { info: GroupInfo; onClose: () => void }) {
  const t = useTheme();
  const { height } = useWindowDimensions();
  const api = groupsOf(useAppId());
  useOverlayWhile(true);
  useBackInModal(true, onClose);
  const [role, setRole] = React.useState<GroupRole>('use');
  const [made, setMade] = React.useState<Partial<Record<GroupRole, Asked>>>({});
  const [showCode, setShowCode] = React.useState(false);
  const [links, setLinks] = React.useState<OpenInvite[]>([]);
  const [who, setWho] = React.useState<string | null>(null);
  const [removing, setRemoving] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState(false);
  const mine = info.creator === info.me;
  const maker = info.members.find((m) => m.creator);
  const person = info.members.find((m) => m.id === who) ?? null;
  const name = person ? person.name || T.someone : '';
  const inviter = info.members.find((m) => m.id === person?.invitedBy);
  React.useEffect(() => {
    let live = true;
    api.invites(info.id).then((l) => live && setLinks(l.filter((x) => mine || x.mine)), () => {});
    return () => {
      live = false;
    };
  }, [info, made]);

  const run = async (f: () => Promise<unknown>) => {
    setBusy(true);
    setError(false);
    try {
      await f();
    } catch {
      setError(true);
    }
    setBusy(false);
  };
  /** One link for each choice, however often it is sent from here. */
  const link = async () => {
    const have = made[role] ?? (await api.invite(info.id, { role }));
    setMade((m) => ({ ...m, [role]: have }));
    return have;
  };
  const roles = (value: GroupRole, set: (r: GroupRole) => void) => (
    <SegmentedButtons value={value} onValueChange={set} options={[{ value: 'use', label: T.useShort }, { value: 'look', label: T.lookShort }]} />
  );
  const code = showCode ? made[role] : undefined;

  const main = (
    <>
      {info.canChange ? (
        <>
          {roles(role, setRole)}
          <Text color="onSurfaceVariant">{(role === 'look' ? T.looks : T.uses) + ' ' + T.app(mine ? null : (maker?.name ?? null))}</Text>
          {code ? (
            <View style={{ alignSelf: 'center', padding: t.space.sm, backgroundColor: '#fff', borderRadius: t.radius.md }}>
              <InviteQr qr={code.qr} size={200} />
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: t.space.sm }}>
            <Button title={T.send} disabled={busy} onPress={() => void run(async () => Share.share({ message: T.message(info.name, (await link()).link) }))} />
            {code ? null : <Button title={T.code} variant="tonal" disabled={busy} onPress={() => void run(async () => { await link(); setShowCode(true); })} />}
          </View>
        </>
      ) : null}
      <Section title={T.people}>
        <Text color="onSurfaceVariant">{groupStatus(info)}</Text>
        {info.members.map((m) => (
          <ListItem
            key={m.id}
            title={m.me ? T.you : m.name || T.someone}
            supporting={[doing(m, mine), m.online && !m.me ? T.here : null, told(m, info.members)].filter(Boolean).join(' · ')}
            onPress={(mine && !m.creator) || (m.me && !mine) ? () => { setWho(m.id); setRemoving(false); } : undefined}
          />
        ))}
      </Section>
      {links.length && info.canChange ? (
        <Section title={T.links}>
          {links.map((l) => (
            <ListItem
              key={l.id}
              title={l.role === 'look' ? T.lookShort : T.useShort}
              supporting={T.until(new Date(l.expires).toLocaleDateString([], { day: 'numeric', month: 'long' }))}
              trailing={<Button title={T.stop} variant="text" disabled={busy} onPress={() => void run(async () => { await api.uninvite(info.id, l.id); setMade({}); setShowCode(false); })} />}
            />
          ))}
        </Section>
      ) : null}
    </>
  );
  const one = person ? (
    person.me ? (
      <Text color="onSurfaceVariant">{info.members.length > 1 ? T.leaveBody : T.leaveAlone}</Text>
    ) : removing ? (
      <Text color="onSurfaceVariant">{T.removeBody}</Text>
    ) : (
      <>
        {roles(person.role === 'look' ? 'look' : 'use', (r) => void run(() => api.setRole(info.id, person.id, r)))}
        <Text color="onSurfaceVariant">{person.role === 'look' ? T.nowLooks : T.uses}</Text>
        {told(person, info.members) ? <Text variant="label" color="onSurfaceVariant">{`${name}, ${told(person, info.members)}`}</Text> : null}
        {inviter ? <Text variant="label" color="onSurfaceVariant">{T.invitedBy(inviter.me ? null : inviter.name || T.someone)}</Text> : null}
        <Button title={T.remove} variant="text" onPress={() => setRemoving(true)} style={{ alignSelf: 'flex-start' }} />
      </>
    )
  ) : null;

  return (
    <Portal>
      <PaperDialog visible onDismiss={onClose} style={{ borderRadius: t.radius.lg, backgroundColor: t.colors.surfaceContainerHigh }}>
        <PaperDialog.Title style={t.type.headline as object}>{person ? (person.me ? T.leaveTitle(info.name) : removing ? T.removeTitle(name) : name) : info.canChange ? T.addTo(info.name) : info.name}</PaperDialog.Title>
        <PaperDialog.ScrollArea style={{ maxHeight: height * 0.6, borderColor: 'transparent' }}>
          <ScrollView contentContainerStyle={{ gap: t.space.md, paddingBottom: t.space.sm }}>
            {one ?? main}
            {error ? <Text color="error">{T.failed}</Text> : null}
          </ScrollView>
        </PaperDialog.ScrollArea>
        <PaperDialog.Actions>
          <Button title={person ? T.back : T.close} variant="text" onPress={person ? () => (removing ? setRemoving(false) : setWho(null)) : onClose} />
          {person?.me ? <Button title={T.leave} disabled={busy} onPress={() => void run(async () => { await api.leave(info.id); onClose(); })} /> : null}
          {person && removing ? <Button title={T.remove} disabled={busy} onPress={() => void run(async () => { await api.remove(info.id, person.id); onClose(); })} /> : null}
        </PaperDialog.Actions>
      </PaperDialog>
    </Portal>
  );
}

/** A name field and Start: makes a group of this app. */
export function GroupStart({ title, body, placeholder, onStarted }: { title?: string; body?: string; placeholder?: string; onStarted?: (g: GroupInfo) => void }) {
  const t = useTheme();
  const appId = useAppId();
  const [name, setName] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  return (
    <View style={{ padding: t.space.lg, gap: t.space.md }}>
      {title ? <EmptyState icon="account-group" title={title} body={body} /> : null}
      <TextInput mode="outlined" label={T.name} placeholder={placeholder} value={name} onChangeText={setName} />
      <Button
        title={T.start}
        disabled={!name.trim() || busy}
        onPress={async () => {
          setBusy(true);
          try {
            const g = await groupsOf(appId).create({ name: name.trim() });
            setName('');
            onStarted?.(g);
          } finally {
            setBusy(false);
          }
        }}
      />
    </View>
  );
}

/**
 * This app's groups, as a whole screen (`name` on its app bar): a list to pick
 * from and Start another. With one open, `children(group, back)` draws the
 * screen. Opens the group Hatch opened the app for (an invite just joined, a
 * notification tap). A group the person can only look at, or was taken out of,
 * shows as it is, with a line that says so instead of the screen's footer.
 */
export function GroupSwitch({
  name,
  title,
  body,
  placeholder,
  children,
}: {
  name: string;
  title: string;
  body?: string;
  placeholder?: string;
  children: (group: GroupInfo, back: () => void) => React.ReactNode;
}) {
  const g = useGroups();
  const target = useOpenTarget();
  const [picked, setPicked] = React.useState<string | null>(null);
  React.useEffect(() => {
    if (target?.group) setPicked(target.group);
  }, [target]);
  const open = g.groups.find((x) => x.id === picked) ?? (g.groups.length === 1 && picked === null ? g.groups[0] : null);
  // Android Back from a group goes to the list of groups, like the app bar's back arrow.
  useBack(open ? () => setPicked('') : null);
  if (open)
    return (
      <ReadOnlyContext.Provider value={open.removed || (open.role === 'look' && open.writable) ? <ReadOnlyLine group={open} onForget={() => g.leave(open.id)} /> : null}>
        {children(open, () => setPicked(''))}
      </ReadOnlyContext.Provider>
    );
  return (
    <>
      <AppBar title={name} />
      <Screen scroll>
      {!g.ready ? null : !g.groups.length ? (
        <GroupStart title={title} body={body} placeholder={placeholder} onStarted={(x) => setPicked(x.id)} />
      ) : (
        <GroupList groups={g.groups} placeholder={placeholder} onPick={setPicked} />
      )}
      </Screen>
    </>
  );
}

/**
 * Where a footer would be (Screen), while nothing here can be changed: for someone who can only look, and in a
 * group that ended for this person, which stays as it was until they remove it.
 */
function ReadOnlyLine({ group, onForget }: { group: GroupInfo; onForget: () => Promise<unknown> }) {
  const t = useTheme();
  const [asking, setAsking] = React.useState(false);
  React.useEffect(screenSaysReadOnly, []);
  return (
    <View style={{ alignItems: 'center', paddingBottom: t.space.sm }}>
      <Text variant="label" color="onSurfaceVariant" textBreakStrategy="balanced" style={{ textAlign: 'center' }}>
        {group.removed ? T.ended : T.onlyLook}
      </Text>
      {group.removed ? <Button title={T.forget} variant="text" onPress={() => setAsking(true)} /> : null}
      <Dialog
        visible={asking}
        title={T.forgetTitle(group.name)}
        body={T.forgetBody}
        confirm={{ label: T.remove, onPress: () => void onForget().catch(() => setAsking(false)) }}
        cancel={{ label: T.keep, onPress: () => setAsking(false) }}
        onDismiss={() => setAsking(false)}
      />
    </View>
  );
}

function GroupList({ groups, placeholder, onPick }: { groups: GroupInfo[]; placeholder?: string; onPick: (id: string) => void }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.sm }}>
      {groups.map((x) => (
        <ListItem key={x.id} title={x.name} supporting={x.removed ? groupStatus(x) : `${T.members(x.members.length)} · ${groupStatus(x)}`} icon="account-group-outline" onPress={() => onPick(x.id)} />
      ))}
      <Text variant="label" color="onSurfaceVariant" style={{ paddingHorizontal: t.space.lg, marginTop: t.space.md }}>
        {T.new}
      </Text>
      <GroupStart placeholder={placeholder} onStarted={(x) => onPick(x.id)} />
    </View>
  );
}
