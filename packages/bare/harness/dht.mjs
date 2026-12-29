// The harness's private DHT: one node per address, in one process.
import DHT from 'hyperdht';

const hosts = process.argv.slice(2);
const nodes = [];
for (const host of hosts) {
  const node = nodes.length
    ? new DHT({ ephemeral: false, firewalled: false, bootstrap: [{ host: hosts[0], port: 49737 }], port: 49737, host })
    : DHT.bootstrapper(49737, host, { host });
  await node.fullyBootstrapped();
  nodes.push(node);
}
console.log('ready');
