// "Add someone" (SPEC 6.10): the app's group (made now if there is none yet,
// named after the app), the app itself sent into it if this phone made the
// group, then an invite link with its QR code. Opened from the conversation
// sheet of an app that uses groups.
import React from 'react';
import { Modal, Pressable, Share, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { requireOptionalNativeModule } from 'expo';
import { Button, InviteQr, Text, useTheme } from '@hatch/kit';
import { appGroups, type GroupInvite } from '../../../packages/kit/src/groups';
import { S } from '../strings';

type HostBare = { groupPublish(appId: string): Promise<boolean> };

/** True if the app uses groups: app.json "groups": true, or it already has one on this phone. */
export async function usesGroups(appId: string, manifest: { groups?: boolean } | null): Promise<boolean> {
  if (manifest?.groups) return true;
  const g = appGroups(appId);
  if (!g.available) return false;
  try {
    return (await g.list()).some((x) => !x.removed);
  } catch {
    return false;
  }
}

export default function InviteSheet({ appId, appName, onClose }: { appId: string; appName: string; onClose: () => void }) {
  const t = useTheme();
  const [state, setState] = React.useState<{ invite: GroupInvite; group: string } | { error: string } | null>(null);
  const [copied, setCopied] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    (async () => {
      const groups = appGroups(appId);
      if (!groups.available) throw new Error(S.groupUnavailable);
      let info = (await groups.list()).find((g) => !g.removed) ?? null;
      if (!info) info = await (await groups.create(appName)).info();
      // The app travels with the group: friends get it from this phone.
      if (info.creator === info.me) await (requireOptionalNativeModule('HatchBare') as HostBare | null)?.groupPublish(appId);
      const invite = await groups.open(info.id).invite();
      if (live) setState({ invite, group: info.name });
    })().catch((e) => live && setState({ error: e?.message === S.groupUnavailable ? S.groupUnavailable : S.groupInviteFailed }));
    return () => {
      live = false;
    };
  }, [appId, appName]);

  const ok = state && 'invite' in state ? state : null;
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <Pressable onPress={onClose} style={{ flex: 1, backgroundColor: '#0008', justifyContent: 'center', padding: t.space.lg }}>
        <Pressable onPress={() => {}} style={{ backgroundColor: t.colors.surfaceContainerHigh, borderRadius: t.radius.lg, padding: t.space.lg, gap: t.space.md, alignItems: 'center' }}>
          <Text variant="title" style={{ alignSelf: 'stretch' }}>
            {S.groupInviteTitle(ok?.group ?? appName)}
          </Text>
          {!state ? <Text color="onSurfaceVariant">{S.groupInviteMaking}</Text> : null}
          {state && 'error' in state ? <Text color="onSurfaceVariant">{state.error}</Text> : null}
          {ok ? (
            <>
              <Text color="onSurfaceVariant" style={{ alignSelf: 'stretch' }}>
                {S.groupInviteBody}
              </Text>
              <View style={{ padding: t.space.sm, backgroundColor: '#fff', borderRadius: t.radius.md }}>
                <InviteQr qr={ok.invite.qr} size={220} />
              </View>
              <View style={{ flexDirection: 'row', gap: t.space.sm, alignSelf: 'stretch', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                <Button
                  title={copied ? S.groupInviteCopied : S.groupInviteCopy}
                  variant="text"
                  onPress={() => {
                    Clipboard.setStringAsync(ok.invite.link).then(() => setCopied(true), () => {});
                  }}
                />
                <Button title={S.groupInviteShare} onPress={() => void Share.share({ message: S.groupInviteMessage(ok.group, ok.invite.link) }).catch(() => {})} />
              </View>
            </>
          ) : (
            <Button title={S.close} variant="text" onPress={onClose} style={{ alignSelf: 'flex-end' }} />
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
