// The server in a process of its own, so that a test can kill it at any moment. Everybody here has one
// address, so the test says who is a stranger: those share one, each of the others has their own.
import { MailboxServer } from '../src/server.js';

const { opts, strangers } = JSON.parse(process.argv[2]);
const known = new Set(strangers);
class Server extends MailboxServer {
  _address(stream) {
    const device = stream.remotePublicKey.toString('hex');
    return known.has(device) ? 'strangers' : device;
  }
}
const lines = [];
const server = new Server({ ...opts, seed: Buffer.from(opts.seed, 'hex'), log: (...a) => lines.push(a.join(' ')) });
process.on('message', async (m) => {
  if (m === 'close') {
    await server.close();
    process.exit(0);
  }
  process.send({ metrics: server.metrics(), rss: process.memoryUsage().rss, lines });
});
process.on('disconnect', () => process.exit(1));
await server.ready();
process.send({ key: server.key, port: server.dht.address().port });
