// Joins a throwaway group and fetches a throwaway app over the real network. Prints times only, no addresses.
import { pathToFileURL } from 'node:url'; import { createRequire } from 'node:module'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const [,, w, name, group, app, n = '5'] = process.argv; const root = path.resolve(w);
const { spawnProcess } = await import(pathToFileURL(path.join(root, 'packages/bare/test/client.js')));
const DHT = createRequire(path.join(root, 'packages/bare/test/x.js'))('hyperdht'); const dht = new DHT(); await dht.fullyBootstrapped(); await dht.lookup(Buffer.alloc(32, 7)).finished().catch(() => {});
console.log(name, 'network:', dht.firewalled ? 'closed' : 'open', dht.port ? 'steady address' : 'address changes per connection'); await dht.destroy();
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nt-')); const go = async (what, f) => { const out = []; for (let i = 0; i < +n; i++) { const p = spawnProcess('bare', ['groups', '--dir', tmp()]); await p.waitEvent((e) => e.type === 'ready'); const t = Date.now(); try { await f(p); out.push(((Date.now() - t) / 1000).toFixed(1)); } catch (e) { out.push(`${e.code}@${((Date.now() - t) / 1000).toFixed(0)}`); } p.kill(); } console.log(name, what, out.join('  ')); };
await go('join', (p) => p.call('join', group, { appId: 'shopping-list', timeout: 45000 }));
await go('app link', (p) => p.call('shareFetch', app, { timeout: 45000 }));
process.exit(0);
