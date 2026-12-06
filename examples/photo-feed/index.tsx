// Photo Feed: the group's photos with captions and likes (example for hatch.group files).
// Photos are stored once, on the phone that added them, and fetched from
// whoever has them when someone scrolls to them.
import React from 'react';
import { Image, View } from 'react-native';
import { AppBar, Card, FAB, GroupStart, IconButton, InviteButton, Screen, Text, TextField, useGroup, useGroupList, useTheme } from '@hatch/kit';
import hatch, { type Group, type GroupFile } from 'hatch';
import { feed, likeId, type Like, type Photo } from './logic';

function Pic({ group, file }: { group: Group; file: GroupFile }) {
  const [uri, setUri] = React.useState<string | null>(null);
  const [away, setAway] = React.useState(false);
  React.useEffect(() => {
    let live = true;
    group.files.uri(file).then((u) => live && setUri(u), () => live && setAway(true));
    return () => {
      live = false;
    };
  }, [group, file]);
  if (uri) return <Image source={{ uri }} style={{ width: '100%', aspectRatio: 1, borderRadius: 12 }} />;
  return (
    <View style={{ width: '100%', aspectRatio: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0001' }}>
      <Text color="onSurfaceVariant">{away ? 'Waiting for someone who has this to be online…' : 'Getting it…'}</Text>
    </View>
  );
}

export default function PhotoFeed() {
  const t = useTheme();
  const g = useGroup();
  const photos = useGroupList<Photo>(g.group, 'photos');
  const likes = useGroupList<Like>(g.group, 'likes');
  const [caption, setCaption] = React.useState('');

  if (!g.ready) return <Screen><AppBar title="Photo Feed" /></Screen>;
  if (!g.group || !g.info) {
    return (
      <Screen scroll>
        <AppBar title="Photo Feed" />
        <GroupStart title="Share photos with a group" body="Only the people you add can see them." placeholder="Summer 2026" onStart={g.create} />
      </Screen>
    );
  }
  const group = g.group;
  const me = g.info.me;
  const name = (id: string) => g.info?.members.find((m) => m.id === id)?.name ?? 'Someone';

  const post = async () => {
    const [p] = await hatch.photos.pick({ max: 1 });
    if (!p) return;
    const bytes = await hatch.photos.read(p.uri);
    const file = await group.files.add(bytes, { name: p.name ?? 'photo.jpg', type: p.mimeType ?? 'image/jpeg' });
    await photos.add({ file, caption: caption.trim() });
    setCaption('');
  };
  const toggleLike = (photo: string, liked: boolean) => (liked ? likes.remove(likeId(photo, me)) : likes.add({ photo }, { id: likeId(photo, me) }));

  return (
    <View style={{ flex: 1 }}>
      <Screen scroll>
        <AppBar title={g.info.name} />
        <View style={{ padding: t.space.lg, gap: t.space.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text color="onSurfaceVariant">{g.status}</Text>
            <InviteButton group={group} variant="text" />
          </View>
          <TextField label="Caption for your next photo" value={caption} onChangeText={setCaption} />
          {feed(photos.items, likes.items, me).map((p) => (
            <Card key={p.id}>
              <Pic group={group} file={p.file} />
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <IconButton icon={p.likedByMe ? 'heart' : 'heart-outline'} onPress={() => void toggleLike(p.id, p.likedByMe)} accessibilityLabel="Like" />
                <Text>{p.likes || ''}</Text>
                <Text color="onSurfaceVariant" style={{ marginLeft: 'auto' }}>{name(p.by)}</Text>
              </View>
              {p.caption ? <Text>{p.caption}</Text> : null}
            </Card>
          ))}
        </View>
      </Screen>
      <FAB icon="image-plus" label="Add a photo" onPress={() => void post()} />
    </View>
  );
}
