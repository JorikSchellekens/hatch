// File Drop: files for the group (example for hatch.group files).
import React from 'react';
import { View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { AppBar, Button, GroupStart, InviteButton, List, ListItem, Screen, Text, TextField, useGroup, useGroupList, useTheme } from '@hatch/kit';
import { shelf, size, type Drop } from './logic';

export default function FileDrop() {
  const t = useTheme();
  const g = useGroup();
  const drops = useGroupList<Drop>(g.group, 'files');
  const [note, setNote] = React.useState('');
  const [problem, setProblem] = React.useState<string | null>(null);

  if (!g.ready) return <Screen><AppBar title="File Drop" /></Screen>;
  if (!g.group || !g.info) {
    return (
      <Screen scroll>
        <AppBar title="File Drop" />
        <GroupStart title="Share files with a group" body="Tickets, plans, anything up to 64 MB." placeholder="Wedding" onStart={g.create} />
      </Screen>
    );
  }
  const group = g.group;
  const name = (id: string) => g.info?.members.find((m) => m.id === id)?.name ?? 'Someone';
  const { items, total } = shelf(drops.items);

  const add = async () => {
    setProblem(null);
    const r = await DocumentPicker.getDocumentAsync({ base64: true, copyToCacheDirectory: true });
    const a = r.assets?.[0];
    if (!a?.base64) return;
    try {
      const file = await group.files.add({ base64: a.base64 }, { name: a.name, type: a.mimeType ?? 'application/octet-stream' });
      await drops.add({ file, note: note.trim() });
      setNote('');
    } catch (e: any) {
      setProblem(e?.code === 'ERR_GROUP_TOO_BIG' ? 'That file is too big. Files are up to 64 MB.' : "That didn't work. Try again in a moment.");
    }
  };
  const open = async (d: Drop) => {
    setProblem(null);
    try {
      await Sharing.shareAsync(await group.files.uri(d.file), { mimeType: d.file.type });
    } catch {
      setProblem('Waiting for someone who has this to be online…');
    }
  };

  return (
    <Screen scroll>
      <AppBar title={g.info.name} />
      <View style={{ padding: t.space.lg, gap: t.space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text color="onSurfaceVariant">{g.status}</Text>
          <InviteButton group={group} variant="text" />
        </View>
        <TextField label="Note (optional)" value={note} onChangeText={setNote} />
        <Button title="Add a file" icon="file-upload" onPress={() => void add()} />
        {problem ? <Text color="error">{problem}</Text> : null}
        <Text color="onSurfaceVariant">{items.length} files, {size(total)}</Text>
        <List>
          {items.map((d) => (
            <ListItem key={d.id} title={d.file.name} supporting={[d.note, `${name(d.by)} · ${size(d.file.size)}`].filter(Boolean).join('\n')} icon="file" onPress={() => void open(d)} />
          ))}
        </List>
      </View>
    </Screen>
  );
}
