// Photo Feed: each group's photos with captions and likes (example for group files).
// Photos are stored once, on the phone that added them, and fetched from
// whoever has them when someone scrolls to them.
import React from 'react';
import { Image, View } from 'react-native';
import { AppBar, Button, Card, FAB, GroupSwitch, IconButton, InviteButton, Screen, Text, TextField, useData, useGroup, useList, useTheme } from '@hatch/kit';
import hatch, { type Db, type GroupInfo, type HatchFile } from 'hatch';
import { feed, likeId, type Like, type Photo } from './logic';

function Pic({ db, file }: { db: Db; file: HatchFile }) {
  const [uri, setUri] = React.useState<string | null>(null);
  const [away, setAway] = React.useState(false);
  React.useEffect(() => {
    let live = true;
    db.files.uri(file).then((u) => live && setUri(u), () => live && setAway(true));
    return () => {
      live = false;
    };
  }, [db, file]);
  if (uri) return <Image source={{ uri }} style={{ width: '100%', aspectRatio: 1, borderRadius: 12 }} />;
  return (
    <View style={{ width: '100%', aspectRatio: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0001' }}>
      <Text color="onSurfaceVariant">{away ? 'Waiting for someone who has this to be online…' : 'Getting it…'}</Text>
    </View>
  );
}

export default function PhotoFeed() {
  return (
    <GroupSwitch name="Photo Feed" title="Share photos with a group" body="Only the people you add can see them." placeholder="Summer 2026">
      {(g, back) => <Feed group={g} back={back} />}
    </GroupSwitch>
  );
}

function Feed({ group, back }: { group: GroupInfo; back: () => void }) {
  const t = useTheme();
  const db = useData(group.id);
  const g = useGroup(group.id);
  // A page of photos at a time; likes for them (one record per person per photo).
  const photos = useList<Photo>('photos', { group: group.id, limit: 20 });
  const likes = useList<Like>('likes', { group: group.id, limit: 500 });
  const [caption, setCaption] = React.useState('');
  const me = g.info?.me ?? group.me;
  const name = (id: string) => g.info?.members.find((m) => m.id === id)?.name ?? 'Someone';

  const post = async () => {
    const [p] = await hatch.photos.pick({ max: 1 });
    if (!p) return;
    const bytes = await hatch.photos.read(p.uri);
    const file = await db.files.add(bytes, { name: p.name ?? 'photo.jpg', type: p.mimeType ?? 'image/jpeg' });
    await db.add('photos', { file, caption: caption.trim() });
    setCaption('');
  };
  const toggleLike = (photo: string, liked: boolean) => (liked ? db.del('likes', likeId(photo, me)) : db.put('likes', likeId(photo, me), { photo }));

  return (
    <View style={{ flex: 1 }}>
      <Screen scroll>
        <AppBar title={g.info?.name ?? group.name} onBack={back} />
        <View style={{ padding: t.space.lg, gap: t.space.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Text color="onSurfaceVariant">{g.status}</Text>
            <InviteButton groupId={group.id} variant="text" />
          </View>
          {(g.info ?? group).canChange ? <TextField label="Caption for your next photo" value={caption} onChangeText={setCaption} /> : null}
          {feed(photos.items, likes.items, me).map((p) => (
            <Card key={p.id}>
              <Pic db={db} file={p.file} />
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <IconButton icon={p.likedByMe ? 'heart' : 'heart-outline'} onPress={() => void toggleLike(p.id, p.likedByMe)} accessibilityLabel="Like" />
                <Text>{p.likes || ''}</Text>
                <Text color="onSurfaceVariant" style={{ marginLeft: 'auto' }}>{name(p.by)}</Text>
              </View>
              {p.caption ? <Text>{p.caption}</Text> : null}
            </Card>
          ))}
          {photos.hasMore ? <Button title="More photos" variant="text" onPress={() => void photos.loadMore()} /> : null}
        </View>
      </Screen>
      <FAB icon="image-plus" label="Add a photo" onPress={() => void post()} />
    </View>
  );
}
