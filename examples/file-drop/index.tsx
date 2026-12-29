// File Drop: files for each group (example for group files).
import React from 'react';
import { View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { AppBar, Button, GroupSwitch, InviteButton, List, ListItem, Screen, Text, TextField, useData, useGroup, useList, useTheme } from '@hatch/kit';
import type { GroupInfo } from 'hatch';
import { shelf, size, type Drop } from './logic';

export default function FileDrop() {
  return (
    <GroupSwitch name="File Drop" title="Share files with a group" body="Tickets, plans, anything up to 64 MB." placeholder="Wedding">
      {(g, back) => <Shelf group={g} back={back} />}
    </GroupSwitch>
  );
}

function Shelf({ group, back }: { group: GroupInfo; back: () => void }) {
  const t = useTheme();
  const db = useData(group.id);
  const g = useGroup(group.id);
  const drops = useList<Drop>('files', { group: group.id, limit: 100 });
  const [note, setNote] = React.useState('');
  const [problem, setProblem] = React.useState<string | null>(null);
  const name = (id: string) => g.info?.members.find((m) => m.id === id)?.name ?? 'Someone';
  const { items, total } = shelf(drops.items);

  const add = async () => {
    setProblem(null);
    const r = await DocumentPicker.getDocumentAsync({ base64: true, copyToCacheDirectory: true });
    const a = r.assets?.[0];
    if (!a?.base64) return;
    try {
      const file = await db.files.add({ base64: a.base64 }, { name: a.name, type: a.mimeType ?? 'application/octet-stream' });
      await db.add('files', { file, note: note.trim() });
      setNote('');
    } catch (e: any) {
      setProblem(e?.code === 'ERR_DATA_TOO_BIG' ? 'That file is too big. Files are up to 64 MB.' : "That didn't work. Try again in a moment.");
    }
  };
  const open = async (d: Drop) => {
    setProblem(null);
    try {
      await Sharing.shareAsync(await db.files.uri(d.file), { mimeType: d.file.type });
    } catch {
      setProblem('Waiting for someone who has this to be online…');
    }
  };

  return (
    <Screen scroll>
      <AppBar title={g.info?.name ?? group.name} onBack={back} />
      <View style={{ padding: t.space.lg, gap: t.space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text color="onSurfaceVariant">{g.status}</Text>
          <InviteButton groupId={group.id} variant="text" />
        </View>
        {(g.info ?? group).canChange ? (
          <>
            <TextField label="Note (optional)" value={note} onChangeText={setNote} />
            <Button title="Add a file" icon="file-upload" onPress={() => void add()} />
          </>
        ) : null}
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
