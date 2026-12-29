// What to say about how a group is doing (SPEC 6.10): only what this phone knows.
import b4a from 'b4a';

const hex = (b) => b4a.toString(b, 'hex');

/** Whether this phone reaches anything at all. */
const connected = (engine) => engine.net.awake && (engine.swarm.connections.size > 0 || [...engine.mailboxes.values()].some((m) => m.open) || engine.swarm.dht.online);

/**
 * {state, waiting}. waiting: the members who, as far as this phone knows, do not have its last change.
 *   offline    no connection
 *   receiving  the mailbox has changes this phone is still fetching
 *   waiting    a change is only on this phone: it needs one of `waiting` to be online
 *   sent       it is at the mailbox; `waiting` have not fetched it yet
 *   current    everyone has everything this phone knows of
 *   unknown    nothing is outstanding here, but nobody is there to ask
 * null when this phone is alone in the group.
 */
export async function syncOf(engine, e, members) {
  const others = members.filter((m) => !m.me).map((m) => m.id);
  if (!others.length || e.rec.removed) return null;
  if (e.scope.said) e.rec.said = e.scope.said;
  const got = (e.rec.got = { ...e.rec.got });
  for (const p of e.scope.base.local.peers) {
    const d = hex(p.remotePublicKey);
    if (others.includes(d)) got[d] = Math.max(got[d] ?? 0, p.remoteContiguousLength ?? 0);
  }
  const waiting = others.filter((d) => (got[d] ?? 0) < (e.rec.said ?? 0));
  if (!connected(engine)) return { state: 'offline', waiting };
  const there = e.mailbox?.state(e.space);
  if (there)
    for (const [key, length] of Object.entries(there.cores)) if ((await e.scope.get('w/' + key)) && (await e.scope.read(key)) < length) return { state: 'receiving', waiting };
  if (waiting.length) return { state: there && (there.cores[hex(e.scope.writerKey)] ?? 0) >= (e.rec.said ?? 0) ? 'sent' : 'waiting', waiting };
  return { state: there || e.online.size ? 'current' : 'unknown', waiting };
}

const ago = (at) => (at ? `${Math.round((Date.now() - at) / 60000)} min ago` : 'never');

/** Lines to send with a bug report: how this phone is connected. No names, keys, addresses or content. */
export async function report(engine) {
  const { dht } = engine.swarm;
  const relays = new Set([...engine.mailboxes.values()].map((m) => m.conn?.rawStream?.remoteHost).filter(Boolean));
  const conns = [...engine.swarm.connections];
  const relayed = conns.filter((c) => relays.has(c.rawStream?.remoteHost)).length;
  const boxes = [...engine.mailboxes.values()];
  const lines = [
    `Network: ${!engine.net.awake ? 'resting' : connected(engine) ? 'connected' : 'no connection'}`,
    `Address type: ${!dht.host ? 'not known yet' : !dht.firewalled ? 'open' : dht.randomized ? 'changes for every connection' : 'steady'}`,
    `Phones connected: ${conns.length - relayed} directly, ${relayed} through the server`,
    `Server: ${engine.noServer ? 'turned off' : !boxes.length ? 'none' : boxes.some((m) => m.open) ? 'connected' : `not reachable (last ${ago(Math.max(...boxes.map((m) => m.lastOpen)))})`}`,
    `Direct tries that needed the server: ${dht.stats.relaying.attempts}, worked ${dht.stats.relaying.successes}`,
    `Links waiting to be answered: ${engine.joining.size}`,
    `Last error: ${engine.lastError ? `${engine.lastError.code}, ${ago(engine.lastError.at)}` : 'none'}`,
  ];
  let n = 0;
  for (const e of engine.scopes.values()) {
    if (e.rec.kind !== 'group' || e.rec.left) continue;
    const { members, sync, online, lastSync } = await engine.info(e.scope.id);
    lines.push(`Group ${++n}: ${members.length} people, ${online - 1} others here, last sync ${ago(lastSync)}, ${sync?.state ?? 'alone'}${sync?.waiting.length ? ` (${sync.waiting.length} behind)` : ''}`);
  }
  return { text: lines.join('\n') };
}
