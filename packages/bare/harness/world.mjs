// The harness's network: a public "internet" bridge with DHT nodes and the always-on server, and
// phones that each sit behind their own NAT. Runs as root inside the container only (run.sh).
//   easy   the NAT keeps a phone's port for everyone it talks to: hole punching works
//   random a new port for every destination, as many mobile networks do: hole punching cannot work
import { execSync } from 'node:child_process';

const sh = (c) => execSync(c, { stdio: ['ignore', 'pipe', 'pipe'] }).toString();
export const DELAY_MS = 20; // each way, on a phone's own link
export const DHT_HOSTS = ['88.1.0.11', '88.1.0.12', '88.1.0.13', '88.1.0.14', '88.1.0.15', '88.1.0.16'];
export const SERVER_HOST = '88.1.0.20';
/** phone -> its networks: [NAT namespace, public address, private network] */
const PHONES = {
  a: [['natA', '88.1.1.1', '192.168.11'], ['natA2', '88.1.4.1', '192.168.14']],
  b: [['natB', '88.1.2.1', '192.168.12']],
  c: [['natC', '88.1.3.1', '192.168.13']],
};

let links = 0;
function link(nsA, nsB) {
  const [x, y] = [`v${links}x`, `v${links++}y`];
  sh(`ip link add ${x} type veth peer name ${y}`);
  sh(`ip link set ${x} netns ${nsA}`);
  sh(`ip link set ${y} netns ${nsB}`);
  sh(`ip -n ${nsA} link set ${x} up`);
  sh(`ip -n ${nsB} link set ${y} up`);
  return [x, y];
}

/** `loss`: percent of packets that never arrive, each way, on every phone. */
export function build(loss = 0) {
  const ns = (n) => {
    sh(`ip netns add ${n}`);
    sh(`ip -n ${n} link set lo up`);
  };
  ns('inet');
  sh('ip -n inet link add wan0 type bridge');
  sh('ip -n inet link set wan0 up');
  for (const h of DHT_HOSTS) sh(`ip -n inet addr add ${h}/8 dev wan0`);
  const join = (n, ip) => {
    const [x, y] = link('inet', n);
    sh(`ip -n inet link set ${x} master wan0`);
    sh(`ip -n ${n} addr add ${ip}/8 dev ${y}`);
    return y;
  };
  ns('host');
  ns('server');
  // The server as Docker runs it: a container behind its host, which passes one UDP port on.
  const wan = join('host', SERVER_HOST);
  const [inside, eth] = link('host', 'server');
  sh(`ip -n host addr add 172.18.0.1/16 dev ${inside}`);
  sh(`ip -n server addr add 172.18.0.2/16 dev ${eth}`);
  sh('ip -n server route add default via 172.18.0.1');
  sh('ip netns exec host sysctl -qw net.ipv4.ip_forward=1');
  sh(`ip netns exec host iptables -t nat -A POSTROUTING -s 172.18.0.0/16 -o ${wan} -j MASQUERADE`);
  sh(`ip netns exec host iptables -t nat -A PREROUTING -i ${wan} -p udp --dport 49737 -j DNAT --to-destination 172.18.0.2`);
  for (const [p, nets] of Object.entries(PHONES)) {
    ns(p);
    nets.forEach(([nat, pub, priv], i) => {
      ns(nat);
      const out = join(nat, pub);
      const [x, y] = link(nat, p);
      sh(`ip -n ${nat} addr add ${priv}.1/24 dev ${x}`);
      sh(`ip netns exec ${nat} sysctl -qw net.ipv4.ip_forward=1`);
      sh(`ip netns exec ${nat} iptables -P FORWARD DROP`);
      // A packet nobody asked for leaves no trace, as on a real router.
      sh(`ip netns exec ${nat} iptables -P INPUT DROP`);
      sh(`ip netns exec ${nat} iptables -A FORWARD -i ${x} -j ACCEPT`);
      sh(`ip netns exec ${nat} iptables -A FORWARD -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT`);
      sh(`ip netns exec ${nat} iptables -t nat -A POSTROUTING -o ${out} -j MASQUERADE`);
      sh(`tc -n ${p} qdisc add dev ${y} root netem delay ${DELAY_MS}ms loss ${loss}%`);
      sh(`tc -n ${nat} qdisc add dev ${x} root netem delay ${DELAY_MS}ms loss ${loss}%`);
      nets[i].dev = y;
    });
    use(p, 0);
  }
}

/** The phone moves to its other network: Wi-Fi goes, mobile data comes. */
export function use(p, i) {
  PHONES[p].forEach(([, , priv], j) => {
    const dev = PHONES[p][j].dev;
    if (j !== i) sh(`ip -n ${p} addr flush dev ${dev}`);
    else {
      sh(`ip -n ${p} addr replace ${priv}.10/24 dev ${dev}`);
      sh(`ip -n ${p} route replace default via ${priv}.1`);
    }
  });
}

/** What the NATs do with ports from now on. */
export function nat(kind) {
  for (const nets of Object.values(PHONES))
    for (const [n] of nets) {
      const out = sh(`ip -n ${n} -o -4 addr show to 88.0.0.0/8`).split(/\s+/)[1];
      sh(`ip netns exec ${n} iptables -t nat -F POSTROUTING`);
      sh(`ip netns exec ${n} iptables -t nat -A POSTROUTING -o ${out} -j MASQUERADE ${kind === 'random' ? '--random-fully' : ''}`);
    }
}
