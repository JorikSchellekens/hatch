// Ready-made screens for apps with groups (SPEC 6.6): a list of this app's
// groups with a way to start one, and "Add someone" (its page is Hatch's own,
// on the sheet: design/SHARING.md). An app can have many groups; GroupSwitch keeps which one is open and
// opens the one an invite or a notification named (useOpenTarget).
import React from 'react';
import { View } from 'react-native';
import { TextInput } from 'react-native-paper';
import { AppBar, Button, ListItem, ReadOnlyContext, Screen, Text } from './components';
import { Dialog, EmptyState } from './extra';
import { useTheme } from './theme';
import { useAppId } from './app';
import { useGroup, useGroups, useOpenTarget } from './dataHooks';
import { groups as groupsOf, groupStatus, screenSaysReadOnly, type GroupInfo } from './records';
import { useBack } from './back';

const T = {
  add: 'Add someone', // group.invite.button
  people: "Who's here", // group.people
  remove: 'Remove', // group.remove
  onlyLook: 'You can look, not change anything here.', // group.onlyLook
  ended: "You're no longer in this group. What you had stays on this phone.", // group.ended
  forget: 'Remove from this phone', // group.ended.remove
  forgetTitle: (g: string) => `Remove ${g} from this phone?`, // group.ended.title
  forgetBody: 'Everything you had from this group goes from this phone.', // group.ended.body
  keep: 'Keep it', // group.ended.keep
  name: 'Group name', // PLACEHOLDER
  start: 'Start', // PLACEHOLDER
  new: 'Start another', // PLACEHOLDER
  members: (n: number) => (n === 1 ? 'Just you' : `${n} people`), // PLACEHOLDER
};

/** Host side: who shows the people of a group (the app's place on the sheet, app/src/sheet/place/People.tsx). */
type ShowPeople = (appId: string, groupId: string) => void;
let show: ShowPeople | null = null;
export const setPeopleHost = (next: ShowPeople) => void (show = next);

/**
 * "Add someone", or who is here for somebody who can only look: opens the group's people on Hatch's own sheet,
 * the same page as from the app's place. Links, codes, what each can do and leaving are there, so no app draws them.
 */
export function InviteButton({ groupId, variant = 'tonal', title }: { groupId: string | null; variant?: 'filled' | 'tonal' | 'text'; title?: string }) {
  const appId = useAppId();
  const { info } = useGroup(groupId);
  const look = info?.role === 'look';
  return <Button title={look ? T.people : (title ?? T.add)} icon={look ? 'account-group-outline' : 'account-plus'} variant={variant} onPress={() => groupId && show?.(appId, groupId)} disabled={!groupId} />;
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
