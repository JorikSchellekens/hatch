// Torrent: add a magnet link, see peers and progress, and watch a video while
// it downloads (example for hatch.worker, SPEC 6.10). The downloading happens
// in worker.js, in its own process with real sockets; this screen only shows
// what the worker reports and plays the worker's local stream.
import React from 'react';
import { View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import { AppBar, Button, Card, IconButton, Progress, Screen, Text, TextField, useTheme } from '@hatch/kit';
import hatch from 'hatch';

type TorrentFile = { name: string; size: number; url: string | null; playable: boolean };
type Torrent = { infoHash: string; name: string; ready: boolean; progress: number; peers: number; down: number; up: number; size: number; done: boolean; files: TorrentFile[] };
type FromWorker = { torrents?: Torrent[]; stream?: { infoHash: string; file: string; url: string }; error?: string };

const SINTEL = 'magnet:?xt=urn:btih:08ada5a7a6183aae1e09d831df6748d566095a10&dn=Sintel&tr=udp%3A%2F%2Fexplodie.org%3A6969&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337&tr=wss%3A%2F%2Ftracker.openwebtorrent.com&ws=https%3A%2F%2Fwebtorrent.io%2Ftorrents%2F';

const mb = (n: number) => (n / 1e6).toFixed(n < 1e7 ? 1 : 0);

function Player({ url }: { url: string }) {
  const player = useVideoPlayer(url, (p) => p.play());
  return <VideoView player={player} style={{ width: '100%', aspectRatio: 16 / 9, borderRadius: 12 }} nativeControls />;
}

export default function TorrentApp() {
  const t = useTheme();
  const [magnet, setMagnet] = React.useState('');
  const [torrents, setTorrents] = React.useState<Torrent[]>([]);
  const [playing, setPlaying] = React.useState<string | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  const [running, setRunning] = React.useState(false);

  React.useEffect(() => {
    const offs = [
      hatch.worker.on('message', (raw) => {
        const m = raw as FromWorker;
        if (m.torrents) setTorrents(m.torrents);
        if (m.stream) setPlaying((cur) => cur ?? m.stream!.url);
        if (m.error) setProblem(m.error);
      }),
      hatch.worker.on('exit', () => {
        setRunning(false);
        setProblem('The downloading part stopped. Reopen the app to start it again.');
      }),
    ];
    hatch.worker.start().then(
      () => setRunning(true),
      (e) => setProblem(e?.code === 'ERR_HATCH_NOT_ALLOWED' ? 'Torrent needs the network to download. Allow it in Permissions.' : "That didn't start. Update Hatch, then try again.")
    );
    return () => offs.forEach((o) => o());
  }, []);

  const add = (link: string) => {
    if (!/^magnet:\?/i.test(link.trim())) {
      setProblem("That isn't a magnet link.");
      return;
    }
    setProblem(null);
    hatch.worker.send({ add: link.trim() });
    setMagnet('');
  };

  return (
    <Screen scroll>
      <AppBar title="Torrent" />
      <View style={{ padding: t.space.lg, gap: t.space.md }}>
        {playing ? <Player key={playing} url={playing} /> : null}
        <TextField label="Magnet link" value={magnet} onChangeText={setMagnet} placeholder="magnet:?xt=urn:btih:…" />
        <View style={{ flexDirection: 'row', gap: t.space.sm }}>
          <Button title="Add" onPress={() => add(magnet)} disabled={!running || !magnet.trim()} />
          <Button title="Try Sintel (open film)" variant="text" onPress={() => add(SINTEL)} disabled={!running} />
        </View>
        {problem ? <Text color="error">{problem}</Text> : null}
        {torrents.map((tr) => (
          <Card key={tr.infoHash}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text variant="title" style={{ flex: 1 }} numberOfLines={1}>
                {tr.name}
              </Text>
              <IconButton icon="close" onPress={() => hatch.worker.send({ remove: tr.infoHash })} accessibilityLabel="Remove" />
            </View>
            <Progress value={tr.progress} />
            <Text color="onSurfaceVariant">
              {tr.done ? 'Downloaded' : `${Math.round(tr.progress * 100)}%`} · {tr.peers} peers · {mb(tr.down)} MB/s down · {mb(tr.size)} MB
            </Text>
            {tr.files
              .filter((f) => f.playable && f.url)
              .map((f) => (
                <Button key={f.name} title={`Play ${f.name}`} variant="tonal" icon="play" onPress={() => setPlaying(f.url)} />
              ))}
          </Card>
        ))}
      </View>
    </Screen>
  );
}
