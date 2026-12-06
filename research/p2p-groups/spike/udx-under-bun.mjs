// Minimal check: can udx-native (HyperDHT's UDP transport) bind a socket in this runtime?
import UDX from 'udx-native';
const u = new UDX();
const s = u.createSocket();
s.bind(0);
console.log(JSON.stringify({ runtime: typeof Bun !== 'undefined' ? 'bun ' + Bun.version : 'node ' + process.version, bound: s.address() }));
await s.close();
