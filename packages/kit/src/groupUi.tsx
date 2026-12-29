// Ready-made screens for apps with groups (SPEC 6.6): a list of this app's
// groups with a way to start one, and "Add someone" (an invite link and its QR
// code). An app can have many groups; GroupSwitch keeps which one is open and
// opens the one an invite or a notification named (useOpenTarget).
import React from 'react';
import { Share, View } from 'react-native';
import { Dialog as PaperDialog, Portal, TextInput } from 'react-native-paper';
import { AppBar, Button, ListItem, Screen, Text } from './components';
import { EmptyState, useOverlayWhile } from './extra';
import { useBackInModal } from './modal';
import { useTheme } from './theme';
import { useAppId } from './app';
import { InviteQr, useGroups, useOpenTarget } from './dataHooks';
import { groups as groupsOf, groupStatus, type GroupInfo } from './records';
import { useBack } from './back';

const T = {
  add: 'Add someone', // group.invite.button
  addTo: (g: string) => `Add someone to ${g}`, // group.invite.title
  body: 'Send them this link. They need Hatch. The link works for 7 days.', // group.invite.body
  making: 'Getting a link ready…', // PLACEHOLDER
  failed: "That didn't work. Try again in a moment.", // group.join.failed.body
  close: 'Close', // safe.menu.close
  send: 'Send the link', // group.invite.share
  message: (g: string, link: string) => `Join ${g} on Hatch: ${link}`, // group.invite.message
  name: 'Group name', // PLACEHOLDER
  start: 'Start', // PLACEHOLDER
  new: 'Start another', // PLACEHOLDER
  members: (n: number) => (n === 1 ? 'Just you' : `${n} people`), // PLACEHOLDER
};

/** "Add someone": makes an invite link for the group and shows it as a QR code, with Send the link. */
export function InviteButton({ groupId, variant = 'tonal', title = T.add }: { groupId: string | null; variant?: 'filled' | 'tonal' | 'text'; title?: string }) {
  const t = useTheme();
  const appId = useAppId();
  const [open, setOpen] = React.useState(false);
  useOverlayWhile(open);
  const [inv, setInv] = React.useState<{ link: string; qr: { path: string; size: number }; name: string } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const start = async () => {
    if (!groupId) return;
    setOpen(true);
    setInv(null);
    setError(null);
    try {
      const g = groupsOf(appId);
      const [i, info] = await Promise.all([g.invite(groupId), g.info(groupId)]);
      setInv({ link: i.link, qr: i.qr, name: info.name });
    } catch {
      setError(T.failed);
    }
  };
  useBackInModal(open, () => setOpen(false));
  return (
    <>
      <Button title={title} icon="account-plus" variant={variant} onPress={start} disabled={!groupId} />
      <Portal>
        <PaperDialog visible={open} onDismiss={() => setOpen(false)} style={{ borderRadius: t.radius.lg, backgroundColor: t.colors.surfaceContainerHigh }}>
          <PaperDialog.Title>{inv ? T.addTo(inv.name) : T.add}</PaperDialog.Title>
          <PaperDialog.Content style={{ alignItems: 'center', gap: t.space.md }}>
            {inv ? (
              <>
                <Text color="onSurfaceVariant">{T.body}</Text>
                <View style={{ padding: t.space.sm, backgroundColor: '#fff', borderRadius: t.radius.md }}>
                  <InviteQr qr={inv.qr} size={200} />
                </View>
              </>
            ) : (
              <Text color="onSurfaceVariant">{error ?? T.making}</Text>
            )}
          </PaperDialog.Content>
          <PaperDialog.Actions>
            <Button title={T.close} variant="text" onPress={() => setOpen(false)} />
            {inv ? <Button title={T.send} onPress={() => void Share.share({ message: T.message(inv.name, inv.link) }).catch(() => {})} /> : null}
          </PaperDialog.Actions>
        </PaperDialog>
      </Portal>
    </>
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
 * notification tap).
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
  if (open) return <>{children(open, () => setPicked(''))}</>;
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

function GroupList({ groups, placeholder, onPick }: { groups: GroupInfo[]; placeholder?: string; onPick: (id: string) => void }) {
  const t = useTheme();
  return (
    <View style={{ gap: t.space.sm }}>
      {groups.map((x) => (
        <ListItem key={x.id} title={x.name} supporting={`${T.members(x.members.length)} · ${groupStatus(x)}`} icon="account-group-outline" onPress={() => onPick(x.id)} />
      ))}
      <Text variant="label" color="onSurfaceVariant" style={{ paddingHorizontal: t.space.lg, marginTop: t.space.md }}>
        {T.new}
      </Text>
      <GroupStart placeholder={placeholder} onStarted={(x) => onPick(x.id)} />
    </View>
  );
}
