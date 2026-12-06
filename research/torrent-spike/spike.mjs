// WebTorrent under Bare (with bare-node-runtime) or Node: metadata time, peers,
// speed, and streaming a byte range of the video over a local HTTP server.
// Written like a worker would be (Node APIs); bundled by esbuild, run by run-bare.mjs.
// usage: bare run-bare.mjs [seconds]
const isBare = typeof Bare !== 'undefined';
import WebTorrent from 'webtorrent';
import http from 'http';
import os from 'os';
const secs = Number((isBare ? Bare.argv : process.argv)[2] || 40);
const MAGNET = 'magnet:?xt=urn:btih:08ada5a7a6183aae1e09d831df6748d566095a10&dn=Sintel&tr=udp%3A%2F%2Fexplodie.org%3A6969&tr=udp%3A%2F%2Ftracker.opentrackr.org%3A1337&tr=udp%3A%2F%2Ftracker.leechers-paradise.org%3A6969&tr=wss%3A%2F%2Ftracker.openwebtorrent.com&ws=https%3A%2F%2Fwebtorrent.io%2Ftorrents%2F';
const t0 = Date.now();
const log = (ev, o = {}) => console.log(JSON.stringify({ t: Date.now() - t0, ev, ...o }));
log('start', { runtime: isBare ? 'bare ' + Bare.version : 'node ' + process.version, webseeds: !process.env.NO_WEBSEED });
const client = new WebTorrent({ utp: false });
client.on('error', (e) => log('error', { message: String(e.message || e) }));
const magnet = process.env.NO_WEBSEED ? MAGNET.replace(/&ws=[^&]*/, '') : MAGNET;
const dir = os.tmpdir() + '/hatch-torrent-' + Math.random().toString(16).slice(2);
client.add(magnet, { path: dir }, (torrent) => {
  log('metadata', { name: torrent.name, files: torrent.files.length, mb: Math.round(torrent.length / 1e6) });
  const file = torrent.files.find((f) => f.name.endsWith('.mp4')) || torrent.files[0];
  const server = client.createServer();
  server.listen(0, '127.0.0.1', async () => {
    const port = server.address().port;
    const idx = torrent.files.indexOf(file);
    const url = `http://127.0.0.1:${port}/webtorrent/${torrent.infoHash}/${encodeURIComponent(file.path)}`;
    log('server', { url });
    const ts = Date.now();
    const req = http.request({ host: '127.0.0.1', port, path: new URL(url).pathname, method: 'GET', headers: { range: 'bytes=0-1048575' } }, (res) => {
      let n = 0;
      let first = 0;
      res.on('data', (c) => { if (!n) first = Date.now() - ts; n += c.length; });
      res.on('end', () => log('stream-range', { status: res.statusCode, bytes: n, firstByteMs: first, totalMs: Date.now() - ts }));
    });
    req.on('error', (e) => log('stream-error', { message: String(e.message) }));
    req.end();
  });
});
const tick = setInterval(() => {
  const tor = client.torrents[0];
  if (tor) log('tick', { peers: tor.numPeers, wires: tor.wires.length, downMBps: Math.round(tor.downloadSpeed / 1e4) / 100, progress: Math.round(tor.progress * 1000) / 10, gotMB: Math.round(tor.downloaded / 1e5) / 10 });
}, 5000);
setTimeout(() => {
  clearInterval(tick);
  const tor = client.torrents[0];
  const webseedWires = tor ? tor.wires.filter((w) => w.type === 'webSeed').length : 0;
  log('end', { gotMB: tor ? Math.round(tor.downloaded / 1e5) / 10 : 0, webseedWires, tcpWires: tor ? tor.wires.filter((w) => w.type === 'tcpIncoming' || w.type === 'tcpOutgoing').length : 0 });
  client.destroy(() => (isBare ? Bare.exit(0) : process.exit(0)));
}, secs * 1000);
