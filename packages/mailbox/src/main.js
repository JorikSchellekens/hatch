// Runs one mailbox, set up by environment (README.md).
import { MailboxServer, LIMITS } from './server.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const env = process.env;
const num = (k, d) => {
  if (env[k] === undefined || env[k] === '') return d;
  const n = Number(env[k]);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${k} is a number`);
  return n;
};
const MB = 1024 * 1024;
const dir = env.MAILBOX_DIR || '/data';
fs.mkdirSync(dir, { recursive: true });

/** The server's identity. Losing it means every phone needs the new address, so it is made once and kept. */
function seed() {
  if (env.MAILBOX_SEED) return Buffer.from(env.MAILBOX_SEED, 'hex');
  const f = path.join(dir, 'seed');
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  return Buffer.from(fs.readFileSync(f, 'utf-8').trim(), 'hex');
}

const s = seed();
if (s.length !== 32) throw new Error('The seed is 64 hex characters');
const bootstrap = env.MAILBOX_BOOTSTRAP?.split(',').map((hp) => ({ host: hp.split(':')[0], port: Number(hp.split(':')[1]) }));
const server = new MailboxServer({
  dir,
  seed: s,
  dht: { port: num('MAILBOX_PORT', 49737), local: env.MAILBOX_LOCAL === '1', ...(bootstrap ? { bootstrap } : {}) },
  limits: {
    total: num('MAILBOX_TOTAL_MB', LIMITS.total / MB) * MB,
    device: num('MAILBOX_DEVICE_MB', LIMITS.device / MB) * MB,
    space: num('MAILBOX_SPACE_MB', LIMITS.space / MB) * MB,
    core: num('MAILBOX_CORE_MB', LIMITS.core / MB) * MB,
    free: num('MAILBOX_FREE_MB', LIMITS.free / MB) * MB,
    taken: num('MAILBOX_TAKEN_MB_A_DAY', LIMITS.taken / MB) * MB,
    sent: num('MAILBOX_SENT_MB_A_DAY', LIMITS.sent / MB) * MB,
    idle: num('MAILBOX_IDLE_DAYS', LIMITS.idle / 86_400_000) * 86_400_000,
  },
  log: (...a) => console.error(...a),
});
// A disk that fails somewhere deep in a store is one more thing to count, not the end.
process.on('unhandledRejection', (err) => server.problem('storage', err));
const { key } = await server.ready();
console.log(`mailbox ${key}`);

const web = http.createServer((req, res) => {
  if (req.url === '/health') {
    const ok = server.dht.online !== false && !server.dht.destroyed;
    res.writeHead(ok ? 200 : 503).end(ok ? 'ok\n' : 'offline\n');
  } else if (req.url === '/metrics') {
    res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4' });
    res.end(Object.entries(server.metrics()).map(([k, v]) => `hatch_mailbox_${k} ${v}\n`).join(''));
  } else res.writeHead(404).end();
});
web.listen(num('MAILBOX_HTTP_PORT', 8080), env.MAILBOX_HTTP_HOST || '127.0.0.1');

let stopping = false;
for (const sig of ['SIGINT', 'SIGTERM'])
  process.on(sig, async () => {
    if (stopping) return;
    stopping = true;
    web.close();
    await server.close().catch((err) => console.error(err));
    process.exit(0);
  });
