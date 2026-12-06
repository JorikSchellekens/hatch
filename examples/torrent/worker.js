// Torrent: the app's worker (sdk/miniapp-CLAUDE.md "Workers"). Runs in its own
// process with real sockets. WebTorrent ships with Hatch, so require() finds it.
// Messages from the screen: {add: magnet}, {remove: infoHash}, {peer: {infoHash, addr}},
// bytes with meta {seed: name} to share a file,
// and optionally first {options} for the WebTorrent client (tests turn the DHT off).
// To the screen: {torrents: [...]} every second, {stream: {infoHash, file, url}}, {error}.
// Videos stream while they download: the screen plays http://127.0.0.1:<port>/... .
const WebTorrent = require('webtorrent');

module.exports = function start(hatch) {
  let client = null;
  let port = 0;
  let ready = null;
  const get = (options = {}) => {
    if (client) return client;
    // uTP needs a native part Hatch does not have on Android: TCP and the DHT (UDP) are enough.
    client = new WebTorrent({ utp: false, natUpnp: false, natPmp: false, ...options });
    client.on('error', (e) => hatch.send({ error: String(e.message || e) }));
    // A local web server streams files while they download (byte ranges).
    ready = new Promise((resolve) => {
      const server = client.createServer();
      server.listen(0, '127.0.0.1', () => {
        port = server.address().port;
        resolve();
      });
    });
    return client;
  };

  const urlFor = (t, f) => `http://127.0.0.1:${port}/webtorrent/${t.infoHash}/${encodeURIComponent(f.path)}`;
  const playable = (f) => /\.(mp4|m4v|webm|mkv|mov|mp3|m4a|ogg)$/i.test(f.name);

  const report = () => {
    hatch.send({
      torrents: (client ? client.torrents : []).map((t) => ({
        infoHash: t.infoHash,
        name: t.name || 'Getting details…',
        ready: t.ready,
        progress: t.progress,
        peers: t.numPeers,
        down: t.downloadSpeed,
        up: t.uploadSpeed,
        size: t.length || 0,
        done: t.done,
        files: t.ready ? t.files.map((f) => ({ name: f.name, size: f.length, url: port ? urlFor(t, f) : null, playable: playable(f) })) : [],
      })),
    });
  };
  const tick = setInterval(report, 1000);

  const watch = (t) => {
    t.on('ready', async () => {
      await ready;
      // Pieces for the start of the first video come first, so it plays early.
      const v = t.files.find(playable);
      if (v) {
        v.select();
        hatch.send({ stream: { infoHash: t.infoHash, file: v.name, url: urlFor(t, v) } });
      }
      report();
    });
    t.on('done', report);
    t.on('error', (e) => hatch.send({ error: String(e.message || e) }));
  };

  hatch.on('message', (m) => {
    if (m && m.options) {
      get(m.options);
      return;
    }
    const client = get();
    if (m && typeof m.add === 'string') {
      if (client.torrents.some((t) => m.add.includes(t.infoHash))) return;
      watch(client.add(m.add, { path: hatch.dataDir }));
    } else if (m && m.remove) {
      const t = client.torrents.find((x) => x.infoHash === m.remove);
      if (t) t.destroy({ destroyStore: true }, report);
    } else if (m && m.peer) {
      // A peer you know about (same Wi-Fi, a friend's address). The magnet is
      // read in the background, so wait for the torrent to know its hash.
      const tryAdd = (left) => {
        const t = client.torrents.find((x) => x.infoHash === m.peer.infoHash);
        if (t) t.addPeer(m.peer.addr);
        else if (left > 0) setTimeout(() => tryAdd(left - 1), 100);
      };
      tryAdd(100);
    }
  });

  // Bulk data comes as bytes, not JSON (messages are at most 1 MB).
  hatch.on('bytes', (bytes, meta) => {
    if (!meta || !meta.seed) return;
    const buf = Buffer.from(bytes);
    buf.name = meta.seed;
    get().seed(buf, { name: meta.seed, announce: meta.announce }, (t) => {
      hatch.send({ seeding: { infoHash: t.infoHash, magnet: t.magnetURI, torrentPort: client.torrentPort } });
      report();
    });
  });

  hatch.on('stop', () => new Promise((resolve) => {
    clearInterval(tick);
    if (client) client.destroy(() => resolve());
    else resolve();
  }));
  report();
};
